import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverInstalledApps, findBestMatchingApp } from '../electron/automation/appDiscovery';
import {
  SafeAutomationManager,
  type OsActionExecutor,
} from '../electron/automation/automationManager';
import { buildGoogleSearchUrl, validateSafeWebUrl } from '../electron/automation/browserActions';
import {
  isBlockedOpenFileExtension,
  isPathInsideApprovedDirs,
  isSensitiveFilePath,
  resolveSafeFileToOpen,
  resolveTargetFolder,
  searchApprovedFiles,
} from '../electron/automation/fileActions';

describe('Phase 5: Safe Windows Desktop Automation', () => {
  let tmpRoot: string;
  let dataDir: string;
  let approvedDocs: string;
  let approvedDownloads: string;
  let unapprovedDir: string;
  let mockExecutor: OsActionExecutor;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-auto-test-'));
    dataDir = path.join(tmpRoot, 'data');
    approvedDocs = path.join(tmpRoot, 'Documents');
    approvedDownloads = path.join(tmpRoot, 'Downloads');
    unapprovedDir = path.join(tmpRoot, 'PrivateOutside');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(approvedDocs, { recursive: true });
    fs.mkdirSync(approvedDownloads, { recursive: true });
    fs.mkdirSync(unapprovedDir, { recursive: true });

    mockExecutor = {
      openPath: vi.fn(async () => ''),
      openExternal: vi.fn(async () => undefined),
      launchExecutable: vi.fn(async () => undefined),
    };
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('validates safe http/https URLs and blocks dangerous protocols', () => {
    expect(validateSafeWebUrl('https://github.com/pixiv/three-vrm')).toEqual({
      ok: true,
      normalizedUrl: 'https://github.com/pixiv/three-vrm',
    });
    expect(validateSafeWebUrl('wikipedia.org')).toEqual({
      ok: true,
      normalizedUrl: 'https://wikipedia.org/',
    });

    for (const bad of [
      'javascript:alert(1)',
      'file:///C:/Windows/System32/cmd.exe',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'ms-msdt:/id',
      '',
    ]) {
      expect(validateSafeWebUrl(bad).ok).toBe(false);
    }

    const search = buildGoogleSearchUrl('TypeScript Vitest tips');
    expect(search.ok).toBe(true);
    expect(search.normalizedUrl).toBe('https://www.google.com/search?q=TypeScript%20Vitest%20tips');
  });

  it('discovers Windows apps dynamically and matches aliases & custom apps', () => {
    const fakeCustomExe = path.join(tmpRoot, 'MyCoolTool.exe');
    fs.writeFileSync(fakeCustomExe, 'stub');

    const apps = discoverInstalledApps(
      [{ id: 'custom_1', name: 'MyCoolTool', targetPath: fakeCustomExe }],
      process.env,
    );

    // On Windows, System32 Calculator & Notepad should always be discovered dynamically
    if (process.platform === 'win32') {
      expect(findBestMatchingApp('calculator', apps)?.name).toBe('Calculator');
      expect(findBestMatchingApp('calc', apps)?.name).toBe('Calculator');
      expect(findBestMatchingApp('notepad', apps)?.name).toBe('Notepad');
    }

    expect(findBestMatchingApp('mycooltool', apps)?.targetPath).toBe(fakeCustomExe);
    expect(findBestMatchingApp('NonExistentFantasyAppXYZ123', apps)).toBeNull();
  });

  it('enforces approved directory containment, blocks executables, and flags sensitive files', () => {
    const safeNote = path.join(approvedDocs, 'study-notes.txt');
    const envFile = path.join(approvedDocs, '.env');
    const scriptFile = path.join(approvedDocs, 'danger.ps1');
    const outsideFile = path.join(unapprovedDir, 'secret.txt');

    fs.writeFileSync(safeNote, 'hello');
    fs.writeFileSync(envFile, 'SECRET=1');
    fs.writeFileSync(scriptFile, 'Write-Host hi');
    fs.writeFileSync(outsideFile, 'outside');

    const approved = [approvedDocs, approvedDownloads];

    expect(isPathInsideApprovedDirs(safeNote, approved)).toBe(true);
    expect(isPathInsideApprovedDirs(outsideFile, approved)).toBe(false);
    expect(isPathInsideApprovedDirs(path.join(approvedDocs, '..', 'PrivateOutside', 'secret.txt'), approved)).toBe(false);

    expect(isBlockedOpenFileExtension(scriptFile)).toBe(true);
    expect(isBlockedOpenFileExtension(safeNote)).toBe(false);
    expect(isSensitiveFilePath(envFile)).toBe(true);
    expect(isSensitiveFilePath(safeNote)).toBe(false);

    const okRes = resolveSafeFileToOpen(safeNote, approved);
    expect(okRes.ok).toBe(true);
    expect(okRes.sensitive).toBe(false);

    const sensitiveRes = resolveSafeFileToOpen(envFile, approved);
    expect(sensitiveRes.ok).toBe(true);
    expect(sensitiveRes.sensitive).toBe(true);

    expect(resolveSafeFileToOpen(scriptFile, approved).ok).toBe(false);
    expect(resolveSafeFileToOpen(outsideFile, approved).ok).toBe(false);

    const knownFolders = {
      home: tmpRoot,
      desktop: path.join(tmpRoot, 'Desktop'),
      documents: approvedDocs,
      downloads: approvedDownloads,
      pictures: path.join(tmpRoot, 'Pictures'),
      music: path.join(tmpRoot, 'Music'),
      videos: path.join(tmpRoot, 'Videos'),
    };
    expect(resolveTargetFolder('Documents', knownFolders, approved).ok).toBe(true);
    expect(resolveTargetFolder(unapprovedDir, knownFolders, approved).ok).toBe(false);
  });

  it('searches only approved directories and supports cancellation via AbortSignal', () => {
    fs.writeFileSync(path.join(approvedDocs, 'project-plan.md'), 'plan');
    fs.writeFileSync(path.join(unapprovedDir, 'project-plan-secret.md'), 'secret');

    const knownFolders = {
      home: tmpRoot,
      desktop: path.join(tmpRoot, 'Desktop'),
      documents: approvedDocs,
      downloads: approvedDownloads,
      pictures: path.join(tmpRoot, 'Pictures'),
      music: path.join(tmpRoot, 'Music'),
      videos: path.join(tmpRoot, 'Videos'),
    };

    const res = searchApprovedFiles('project-plan', [approvedDocs], knownFolders);
    expect(res.ok).toBe(true);
    expect(res.results.map((r) => r.name)).toEqual(['project-plan.md']);

    const aborted = new AbortController();
    aborted.abort();
    const cancelledRes = searchApprovedFiles(
      'project-plan',
      [approvedDocs],
      knownFolders,
      undefined,
      aborted.signal,
    );
    expect(cancelledRes.ok).toBe(false);
  });

  it('enforces permissions, confirmation gates, cancellation, emergency stop, and action logs', async () => {
    const safeNote = path.join(approvedDocs, 'readme.txt');
    const envFile = path.join(approvedDocs, 'config.env');
    fs.writeFileSync(safeNote, 'notes');
    fs.writeFileSync(envFile, 'KEY=1');

    const knownFolders = {
      home: tmpRoot,
      desktop: path.join(tmpRoot, 'Desktop'),
      documents: approvedDocs,
      downloads: approvedDownloads,
      pictures: path.join(tmpRoot, 'Pictures'),
      music: path.join(tmpRoot, 'Music'),
      videos: path.join(tmpRoot, 'Videos'),
    };

    const manager = new SafeAutomationManager({
      dataDir,
      knownFolders,
      executor: mockExecutor,
    });

    // 1. Disallowed action rejected immediately
    const badAction = await manager.requestAction({
      action: 'run_shell',
      arguments: { cmd: 'del /f *' },
    });
    expect(badAction.ok).toBe(false);
    expect(badAction.status).toBe('denied');

    // 2. Invalid application name fails cleanly
    const missingApp = await manager.requestAction({
      action: 'open_application',
      arguments: { application: 'NoSuchApp999' },
    });
    expect(missingApp.ok).toBe(false);
    expect(missingApp.status).toBe('failed');
    expect(missingApp.detail).toContain('Could not find');

    // 3. open_file requires confirmation by default -> confirm -> executes
    const pendingFile = await manager.requestAction({
      action: 'open_file',
      arguments: { path: safeNote },
    });
    expect(pendingFile.status).toBe('pending_confirmation');
    expect(pendingFile.pendingConfirmation).toBeDefined();
    expect(mockExecutor.openPath).not.toHaveBeenCalled();

    const confirmed = await manager.confirmPendingAction(pendingFile.pendingConfirmation!.id);
    expect(confirmed.ok).toBe(true);
    expect(confirmed.status).toBe('executed');
    expect(mockExecutor.openPath).toHaveBeenCalledWith(safeNote);

    // 4. Sensitive file forces confirmation EVEN when open_file confirmation toggle is off -> cancel
    manager.savePermissions({ requireConfirmationFor: { open_file: false } });
    const pendingSensitive = await manager.requestAction({
      action: 'open_file',
      arguments: { path: envFile },
    });
    expect(pendingSensitive.status).toBe('pending_confirmation');
    const cancelled = manager.cancelPendingAction(pendingSensitive.pendingConfirmation!.id);
    expect(cancelled.cancelled).toBe(true);
    expect(mockExecutor.openPath).toHaveBeenCalledTimes(1);

    // 5. Emergency Stop clears pending confirmations
    manager.savePermissions({ requireConfirmationFor: { open_url: true } });
    const pendingUrl = await manager.requestAction({
      action: 'open_url',
      arguments: { url: 'https://example.com' },
    });
    expect(pendingUrl.status).toBe('pending_confirmation');
    const stopped = manager.stopAllActions();
    expect(stopped.cancelledCount).toBe(1);
    expect(manager.getOverview().pendingConfirmations).toHaveLength(0);

    // 6. Disabling capability or master switch denies execution
    manager.savePermissions({ capabilities: { search_web: false } });
    const deniedCap = await manager.requestAction({
      action: 'search_web',
      arguments: { query: 'electron' },
    });
    expect(deniedCap.status).toBe('denied');

    manager.savePermissions({ enabled: false });
    const deniedAll = await manager.requestAction({
      action: 'open_folder',
      arguments: { folder: 'Documents' },
    });
    expect(deniedAll.status).toBe('denied');

    // 7. Action log recorded and clears cleanly
    expect(manager.loadActionLog().length).toBeGreaterThanOrEqual(6);
    manager.clearActionLog();
    expect(manager.loadActionLog()).toHaveLength(0);
  });

  it('orchestrates multi-step action plans sequentially with YouTube search, confirmation pause/resume, and stop-on-error', async () => {
    const safeNote = path.join(approvedDocs, 'lyrics.txt');
    fs.writeFileSync(safeNote, 'Perfect lyrics');

    const knownFolders = {
      home: tmpRoot,
      desktop: path.join(tmpRoot, 'Desktop'),
      documents: approvedDocs,
      downloads: approvedDownloads,
      pictures: path.join(tmpRoot, 'Pictures'),
      music: path.join(tmpRoot, 'Music'),
      videos: path.join(tmpRoot, 'Videos'),
    };

    const manager = new SafeAutomationManager({
      dataDir,
      knownFolders,
      executor: mockExecutor,
    });

    // 1. Multi-step media plan: open YouTube + search YouTube
    const mediaPlan = await manager.executeActionPlan({
      intent: 'play_media',
      steps: [
        { action: 'open_url', arguments: { url: 'https://www.youtube.com' } },
        { action: 'search_web', arguments: { query: 'Perfect by Ed Sheeran', engine: 'youtube' } },
      ],
    });
    expect(mediaPlan.ok).toBe(true);
    expect(mediaPlan.status).toBe('completed');
    expect(mediaPlan.steps).toHaveLength(2);
    expect(mockExecutor.openExternal).toHaveBeenNthCalledWith(1, 'https://www.youtube.com/');
    expect(mockExecutor.openExternal).toHaveBeenNthCalledWith(
      2,
      'https://www.youtube.com/results?search_query=Perfect%20by%20Ed%20Sheeran',
    );

    // 2. Multi-step plan stops immediately when step 1 fails (never runs step 2)
    const stoppedPlan = await manager.executeActionPlan({
      intent: 'multi_step',
      steps: [
        { action: 'open_application', arguments: { application: 'NoSuchAppXYZ' } },
        { action: 'open_url', arguments: { url: 'https://example.com' } },
      ],
    });
    expect(stoppedPlan.ok).toBe(false);
    expect(stoppedPlan.status).toBe('stopped_on_error');
    expect(stoppedPlan.steps).toHaveLength(1);
    expect(stoppedPlan.remainingStepsCount).toBe(1);

    // 3. Multi-step plan pauses on confirmation-required step (open_file), then resumes step 2 upon approval
    const pausedPlan = await manager.executeActionPlan({
      intent: 'multi_step',
      steps: [
        { action: 'open_file', arguments: { path: safeNote } },
        { action: 'open_folder', arguments: { folder: 'Documents' } },
      ],
    });
    expect(pausedPlan.status).toBe('awaiting_confirmation');
    expect(pausedPlan.pendingConfirmation).toBeDefined();
    expect(pausedPlan.remainingStepsCount).toBe(1);

    const resumedPlan = await manager.confirmPendingPlanStep(pausedPlan.pendingConfirmation!.id);
    expect(resumedPlan.ok).toBe(true);
    expect(resumedPlan.status).toBe('completed');
    expect(resumedPlan.steps).toHaveLength(2);
    expect(mockExecutor.openPath).toHaveBeenCalledWith(safeNote);
    expect(mockExecutor.openPath).toHaveBeenCalledWith(approvedDocs);
  });
});
