/**
 * Downloads the official MIT-licensed ggml-org/llama.cpp Windows x64 CPU release
 * and extracts only llama-server.exe + its required DLLs into build-resources/runtime/.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LLAMA_TAG = 'b12887';
const ASSET_NAME = `llama-${LLAMA_TAG}-bin-win-cpu-x64.zip`;
const DOWNLOAD_URL = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/${ASSET_NAME}`;

const projectRoot = path.resolve(import.meta.dirname, '..');
const targetDir = path.join(projectRoot, 'build-resources', 'runtime');
const serverExePath = path.join(targetDir, 'llama-server.exe');

async function main() {
  if (fs.existsSync(serverExePath) && !process.argv.includes('--force')) {
    console.log(`[fetch-llama-runtime] Already present: ${serverExePath}`);
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-llama-fetch-'));
  const zipPath = path.join(tmpDir, ASSET_NAME);
  const extractDir = path.join(tmpDir, 'extracted');

  try {
    console.log(`[fetch-llama-runtime] Downloading ${DOWNLOAD_URL} ...`);
    const response = await fetch(DOWNLOAD_URL, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Aira-Builder/0.4' },
    });

    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status} downloading ${ASSET_NAME}`);
    }

    const arrayBuf = await response.arrayBuffer();
    fs.writeFileSync(zipPath, Buffer.from(arrayBuf));
    console.log(
      `[fetch-llama-runtime] Downloaded ${(arrayBuf.byteLength / 1048576).toFixed(1)} MB. Extracting...`,
    );

    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${extractDir}' -Force`,
      ],
      { stdio: 'inherit', windowsHide: true },
    );

    fs.mkdirSync(targetDir, { recursive: true });

    // Recursively collect only llama-server.exe, *.dll, and LICENSE files to keep installer lean
    const copied = [];
    function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        const lower = entry.name.toLowerCase();
        if (
          lower === 'llama-server.exe' ||
          lower.endsWith('.dll') ||
          lower.startsWith('license')
        ) {
          fs.copyFileSync(full, path.join(targetDir, entry.name));
          copied.push(entry.name);
        }
      }
    }
    walk(extractDir);

    if (!fs.existsSync(serverExePath)) {
      throw new Error('llama-server.exe was not found inside the downloaded archive.');
    }

    fs.writeFileSync(
      path.join(targetDir, 'RUNTIME_SOURCE.txt'),
      `Runtime: ggml-org/llama.cpp ${LLAMA_TAG}\nAsset: ${ASSET_NAME}\nLicense: MIT (https://github.com/ggml-org/llama.cpp/blob/master/LICENSE)\n`,
      'utf-8',
    );

    console.log(
      `[fetch-llama-runtime] Ready in ${targetDir} (${copied.length} files: ${copied.join(', ')})`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[fetch-llama-runtime] Failed:', err);
  process.exit(1);
});
