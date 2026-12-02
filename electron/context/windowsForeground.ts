import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import type { ForegroundAppSample } from './types';

/**
 * Privacy-first Windows foreground process & fullscreen detector.
 *
 * Uses ONE persistent hidden PowerShell host loading a tiny compiled C# Win32 helper
 * that sleeps on stdin (~0% idle CPU) and responds in ~2ms per poll with ONLY:
 *   - processName (executable name, e.g. "Code", "Antigravity", "msedge", "Notepad")
 *   - isFullscreen (boolean comparing foreground window bounds to monitor bounds)
 *
 * Uses OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) + QueryFullProcessImageName
 * so elevated/protected apps resolve reliably, and walks Z-order (GW_HWNDNEXT)
 * strictly when Aira's own Electron window is focused so Aira still knows which
 * desktop app the user is working in behind Chat.
 *
 * Strictly NEVER calls GetWindowText or reads window titles, keystrokes, screenshots,
 * clipboard contents, or browser URLs/contents.
 */
const PS_FOREGROUND_HELPER_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class AiraWin32Context {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    public struct MONITORINFO {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public int dwFlags;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    private static string SafeProcessName(uint pid) {
        if (pid == 0) return "";
        IntPtr hProc = IntPtr.Zero;
        try {
            // PROCESS_QUERY_LIMITED_INFORMATION (0x1000) works even on elevated/protected processes
            hProc = OpenProcess(0x1000, false, pid);
            if (hProc != IntPtr.Zero) {
                StringBuilder sb = new StringBuilder(512);
                int size = sb.Capacity;
                if (QueryFullProcessImageName(hProc, 0, sb, ref size) && size > 0) {
                    return Path.GetFileNameWithoutExtension(sb.ToString()) ?? "";
                }
            }
        } catch {
            // fallback below
        } finally {
            if (hProc != IntPtr.Zero) CloseHandle(hProc);
        }

        try {
            using (Process p = Process.GetProcessById((int)pid)) {
                return p != null ? (p.ProcessName ?? "") : "";
            }
        } catch {
            return "";
        }
    }

    private static string ResolveWindowProcessName(IntPtr hwnd) {
        if (hwnd == IntPtr.Zero) return "";
        uint pidVal = 0;
        GetWindowThreadProcessId(hwnd, out pidVal);
        string procName = SafeProcessName(pidVal);

        // Resolve real UWP/Store app process hosted inside Windows ApplicationFrameHost (process name only)
        if (string.Equals(procName, "ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) {
            uint hostPid = pidVal;
            string childProc = "";
            EnumChildWindows(hwnd, delegate (IntPtr childHwnd, IntPtr lParam) {
                uint cPid = 0;
                GetWindowThreadProcessId(childHwnd, out cPid);
                if (cPid != 0 && cPid != hostPid) {
                    string name = SafeProcessName(cPid);
                    if (!string.IsNullOrEmpty(name)) {
                        childProc = name;
                        return false;
                    }
                }
                return true;
            }, IntPtr.Zero);
            if (!string.IsNullOrEmpty(childProc)) {
                procName = childProc;
            }
        }
        return procName;
    }

    private static bool IsShellOrSelf(string name) {
        if (string.IsNullOrEmpty(name)) return true;
        return
            string.Equals(name, "electron", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "aira", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "explorer", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "ShellExperienceHost", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "SearchHost", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "StartMenuExperienceHost", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "TextInputHost", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "LockApp", StringComparison.OrdinalIgnoreCase);
    }

    private static bool CheckFullscreen(IntPtr hwnd, string procName) {
        if (hwnd == IntPtr.Zero || IsShellOrSelf(procName)) return false;
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) return false;
        IntPtr mon = MonitorFromWindow(hwnd, 2);
        if (mon == IntPtr.Zero) return false;
        MONITORINFO mi = new MONITORINFO();
        mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
        if (!GetMonitorInfo(mon, ref mi)) return false;
        int w = rect.Right - rect.Left;
        int h = rect.Bottom - rect.Top;
        int mw = mi.rcMonitor.Right - mi.rcMonitor.Left;
        int mh = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
        return w >= (mw - 4) && h >= (mh - 4);
    }

    public static string PollJson() {
        string procName = "";
        bool isFull = false;

        try {
            IntPtr hwnd = GetForegroundWindow();
            if (hwnd != IntPtr.Zero) {
                procName = ResolveWindowProcessName(hwnd);
                bool focusedIsSelf =
                    string.Equals(procName, "electron", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(procName, "aira", StringComparison.OrdinalIgnoreCase);

                if (focusedIsSelf) {
                    // When Aira's own overlay or Chat window is focused, check the top visible user app right behind it
                    IntPtr next = GetWindow(hwnd, 2); // GW_HWNDNEXT
                    int guard = 0;
                    while (next != IntPtr.Zero && guard < 40) {
                        guard++;
                        if (IsWindowVisible(next)) {
                            RECT r;
                            if (GetWindowRect(next, out r) && (r.Right - r.Left) >= 160 && (r.Bottom - r.Top) >= 120) {
                                string candidate = ResolveWindowProcessName(next);
                                if (!IsShellOrSelf(candidate)) {
                                    procName = candidate;
                                    isFull = CheckFullscreen(next, candidate);
                                    break;
                                }
                            }
                        }
                        next = GetWindow(next, 2);
                    }
                } else {
                    isFull = CheckFullscreen(hwnd, procName);
                }
            }
        } catch {
            procName = "";
            isFull = false;
        }

        string q = ((char)34).ToString();
        string bs = ((char)92).ToString();
        string safe = procName.Replace(bs, "").Replace(q, "");
        return "{" + q + "processName" + q + ":" + q + safe + q + "," + q + "isFullscreen" + q + ":" + (isFull ? "true" : "false") + "}";
    }
}
"@

[Console]::Out.WriteLine('READY')
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line -or $line -eq 'exit') { break }
    [Console]::Out.WriteLine([AiraWin32Context]::PollJson())
    [Console]::Out.Flush()
}
`;

export interface ForegroundDetector {
  start: () => Promise<boolean>;
  poll: () => Promise<ForegroundAppSample | null>;
  stop: () => void;
}

function resolveWindowsPowerShellExe(): string {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

export class WindowsForegroundDetector implements ForegroundDetector {
  private proc: ChildProcess | null = null;
  private ready = false;
  private lineBuffer = '';
  private pendingResolve: ((line: string | null) => void) | null = null;
  private startPromise: Promise<boolean> | null = null;

  async start(): Promise<boolean> {
    if (process.platform !== 'win32') return false;
    if (this.proc && !this.proc.killed && this.ready) return true;
    if (this.startPromise) return this.startPromise;

    this.startPromise = new Promise<boolean>((resolve) => {
      const encoded = Buffer.from(PS_FOREGROUND_HELPER_SCRIPT, 'utf16le').toString('base64');
      const child = spawn(
        resolveWindowsPowerShellExe(),
        ['-NoProfile', '-NoLogo', '-NonInteractive', '-EncodedCommand', encoded],
        {
          windowsHide: true,
          shell: false,
          stdio: ['pipe', 'pipe', 'ignore'],
        },
      );

      this.proc = child;
      this.ready = false;
      this.lineBuffer = '';

      let settledStart = false;
      const finishStart = (ok: boolean) => {
        if (!settledStart) {
          settledStart = true;
          this.startPromise = null;
          resolve(ok);
        }
      };

      // Allow up to 25s for cold C# Add-Type compilation during simultaneous app startup on modest CPUs
      const startTimer = setTimeout(() => {
        this.stop();
        finishStart(false);
      }, 25_000);

      child.stdout?.on('data', (chunk: Buffer) => {
        this.lineBuffer += chunk.toString('utf-8');
        let idx = this.lineBuffer.indexOf('\n');
        while (idx !== -1) {
          const line = this.lineBuffer.slice(0, idx).trim();
          this.lineBuffer = this.lineBuffer.slice(idx + 1);

          if (!this.ready && line === 'READY') {
            this.ready = true;
            clearTimeout(startTimer);
            finishStart(true);
          } else if (this.pendingResolve && line) {
            const cb = this.pendingResolve;
            this.pendingResolve = null;
            cb(line);
          }

          idx = this.lineBuffer.indexOf('\n');
        }
      });

      child.on('error', () => {
        clearTimeout(startTimer);
        this.ready = false;
        this.proc = null;
        if (this.pendingResolve) {
          const cb = this.pendingResolve;
          this.pendingResolve = null;
          cb(null);
        }
        finishStart(false);
      });

      child.on('exit', () => {
        clearTimeout(startTimer);
        this.ready = false;
        if (this.proc === child) {
          this.proc = null;
        }
        if (this.pendingResolve) {
          const cb = this.pendingResolve;
          this.pendingResolve = null;
          cb(null);
        }
        finishStart(false);
      });
    });

    return this.startPromise;
  }

  async poll(): Promise<ForegroundAppSample | null> {
    if (process.platform !== 'win32') return null;
    if (!this.ready || !this.proc || this.proc.killed || !this.proc.stdin?.writable) {
      const ok = await this.start();
      if (!ok || !this.proc?.stdin?.writable) return null;
    }

    if (this.pendingResolve) {
      return null;
    }

    return new Promise<ForegroundAppSample | null>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingResolve) {
          this.pendingResolve = null;
          resolve(null);
        }
      }, 2500);

      this.pendingResolve = (line: string | null) => {
        clearTimeout(timer);
        if (!line) {
          resolve(null);
          return;
        }
        try {
          const parsed = JSON.parse(line) as { processName?: unknown; isFullscreen?: unknown };
          resolve({
            processName: typeof parsed.processName === 'string' ? parsed.processName : '',
            isFullscreen: Boolean(parsed.isFullscreen),
          });
        } catch {
          resolve(null);
        }
      };

      try {
        this.proc!.stdin!.write('poll\n');
      } catch {
        clearTimeout(timer);
        this.pendingResolve = null;
        resolve(null);
      }
    });
  }

  stop(): void {
    this.ready = false;
    this.startPromise = null;
    if (this.pendingResolve) {
      const cb = this.pendingResolve;
      this.pendingResolve = null;
      cb(null);
    }
    const child = this.proc;
    this.proc = null;
    if (!child || child.killed) return;

    try {
      child.stdin?.write('exit\n');
      child.stdin?.end();
    } catch {
      // ignore
    }

    try {
      if (process.platform === 'win32' && child.pid) {
        execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      // already exited
    }
  }
}
