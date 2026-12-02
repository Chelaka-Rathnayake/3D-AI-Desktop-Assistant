import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { discoverInstalledApps, findBestMatchingApp } from './appDiscovery';
import {
  buildGoogleSearchUrl,
  buildYouTubeSearchUrl,
  validateSafeWebUrl,
} from './browserActions';
import {
  getDefaultKnownFolders,
  type KnownFoldersMap,
  resolveSafeFileToOpen,
  resolveTargetFolder,
  searchApprovedFiles,
} from './fileActions';
import {
  ALL_AUTOMATION_ACTIONS,
  type ActionLogEntry,
  type ActionLogStatus,
  type ActionPlanExecutionResult,
  type ActionPlanStepRecord,
  type AutomationActionType,
  type AutomationExecutionResult,
  type AutomationOverview,
  type AutomationPermissions,
  type AutomationPermissionsPatch,
  type AutomationToolRequest,
  type CustomAppEntry,
  type DiscoveredApp,
  type PendingConfirmation,
} from './types';

interface PendingPlanState {
  planId: string;
  intent: string;
  completedSteps: ActionPlanStepRecord[];
  pausedStepIndex: number;
  pausedRequest: AutomationToolRequest;
  remainingSteps: AutomationToolRequest[];
}

export interface OsActionExecutor {
  openPath: (targetPath: string) => Promise<string>;
  openExternal: (url: string) => Promise<void>;
  launchExecutable: (exePath: string) => Promise<void>;
}

const PERMISSIONS_FILE = 'automation-permissions.json';
const ACTION_LOG_FILE = 'automation-action-log.json';
const MAX_LOG_ENTRIES = 100;

export function isValidAutomationAction(value: unknown): value is AutomationActionType {
  return typeof value === 'string' && (ALL_AUTOMATION_ACTIONS as readonly string[]).includes(value);
}

export function createDefaultPermissions(knownFolders: KnownFoldersMap): AutomationPermissions {
  const defaultDirs = [
    knownFolders.desktop,
    knownFolders.documents,
    knownFolders.downloads,
  ].filter(Boolean);

  return {
    enabled: true,
    capabilities: {
      open_application: true,
      open_folder: true,
      open_file: true,
      search_files: true,
      open_url: true,
      search_web: true,
    },
    requireConfirmationFor: {
      open_application: false,
      open_folder: false,
      open_file: true,
      search_files: false,
      open_url: false,
      search_web: false,
    },
    approvedDirectories: defaultDirs,
    customApps: [],
  };
}

/**
 * Central security & execution controller for all Windows desktop automation.
 * Strictly allowlists 6 safe action types — never executes arbitrary shell commands.
 */
export class SafeAutomationManager {
  private readonly dataDir: string;
  private readonly knownFolders: KnownFoldersMap;
  private readonly executor: OsActionExecutor;
  private readonly env: NodeJS.ProcessEnv;

  private pendingConfirmations = new Map<string, PendingConfirmation>();
  private pendingPlans = new Map<string, PendingPlanState>();
  private activeAbortController: AbortController | null = null;
  private discoveredAppsCache: DiscoveredApp[] | null = null;

  constructor(options: {
    dataDir: string;
    knownFolders?: KnownFoldersMap;
    executor: OsActionExecutor;
    env?: NodeJS.ProcessEnv;
  }) {
    this.dataDir = options.dataDir;
    this.knownFolders = options.knownFolders ?? getDefaultKnownFolders();
    this.executor = options.executor;
    this.env = options.env ?? process.env;
  }

  private getPermissionsPath(): string {
    return path.join(this.dataDir, PERMISSIONS_FILE);
  }

  private getLogPath(): string {
    return path.join(this.dataDir, ACTION_LOG_FILE);
  }

  loadPermissions(): AutomationPermissions {
    const defaults = createDefaultPermissions(this.knownFolders);
    const filePath = this.getPermissionsPath();
    if (!fs.existsSync(filePath)) {
      return defaults;
    }

    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<AutomationPermissions>;
      const capabilities = { ...defaults.capabilities };
      const requireConfirmationFor = { ...defaults.requireConfirmationFor };

      for (const action of ALL_AUTOMATION_ACTIONS) {
        if (typeof parsed.capabilities?.[action] === 'boolean') {
          capabilities[action] = parsed.capabilities[action]!;
        }
        if (typeof parsed.requireConfirmationFor?.[action] === 'boolean') {
          requireConfirmationFor[action] = parsed.requireConfirmationFor[action]!;
        }
      }

      const approvedDirectories = Array.isArray(parsed.approvedDirectories)
        ? parsed.approvedDirectories.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
        : defaults.approvedDirectories;

      const customApps = Array.isArray(parsed.customApps)
        ? parsed.customApps.filter(
            (a): a is CustomAppEntry =>
              Boolean(a) &&
              typeof a.id === 'string' &&
              typeof a.name === 'string' &&
              typeof a.targetPath === 'string',
          )
        : [];

      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : defaults.enabled,
        capabilities,
        requireConfirmationFor,
        approvedDirectories,
        customApps,
      };
    } catch {
      return defaults;
    }
  }

  savePermissions(patch: AutomationPermissionsPatch): AutomationPermissions {
    const current = this.loadPermissions();
    const next: AutomationPermissions = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
      capabilities: {
        ...current.capabilities,
        ...(patch.capabilities ?? {}),
      },
      requireConfirmationFor: {
        ...current.requireConfirmationFor,
        ...(patch.requireConfirmationFor ?? {}),
      },
      approvedDirectories: Array.isArray(patch.approvedDirectories)
        ? Array.from(new Set(patch.approvedDirectories.map((d) => path.resolve(d.trim())).filter(Boolean)))
        : current.approvedDirectories,
      customApps: Array.isArray(patch.customApps) ? patch.customApps : current.customApps,
    };

    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.getPermissionsPath(), JSON.stringify(next, null, 2), 'utf-8');
    this.discoveredAppsCache = null;
    return next;
  }

  addCustomApp(name: string, targetPath: string): AutomationPermissions {
    const cleanName = name.trim();
    const cleanPath = path.resolve(targetPath.trim());
    if (!cleanName || !fs.existsSync(cleanPath)) {
      throw new Error('Selected application file does not exist.');
    }

    const current = this.loadPermissions();
    const id = `custom_${crypto.randomBytes(5).toString('hex')}`;
    const filtered = current.customApps.filter(
      (a) => a.name.toLowerCase() !== cleanName.toLowerCase(),
    );
    return this.savePermissions({
      customApps: [...filtered, { id, name: cleanName, targetPath: cleanPath }],
    });
  }

  removeCustomApp(appId: string): AutomationPermissions {
    const current = this.loadPermissions();
    return this.savePermissions({
      customApps: current.customApps.filter((a) => a.id !== appId),
    });
  }

  addApprovedDirectory(dirPath: string): AutomationPermissions {
    const resolved = path.resolve(dirPath.trim());
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error('Selected path is not a valid folder.');
    }
    const current = this.loadPermissions();
    return this.savePermissions({
      approvedDirectories: [...current.approvedDirectories, resolved],
    });
  }

  removeApprovedDirectory(dirPath: string): AutomationPermissions {
    const resolved = path.resolve(dirPath.trim()).toLowerCase();
    const current = this.loadPermissions();
    return this.savePermissions({
      approvedDirectories: current.approvedDirectories.filter(
        (d) => path.resolve(d).toLowerCase() !== resolved,
      ),
    });
  }

  getDiscoveredApps(forceRefresh: boolean = false): DiscoveredApp[] {
    if (!this.discoveredAppsCache || forceRefresh) {
      const perms = this.loadPermissions();
      this.discoveredAppsCache = discoverInstalledApps(perms.customApps, this.env);
    }
    return this.discoveredAppsCache;
  }

  loadActionLog(): ActionLogEntry[] {
    const logPath = this.getLogPath();
    if (!fs.existsSync(logPath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(logPath, 'utf-8'));
      return Array.isArray(parsed) ? (parsed as ActionLogEntry[]) : [];
    } catch {
      return [];
    }
  }

  clearActionLog(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.getLogPath(), '[]', 'utf-8');
  }

  private appendLog(
    action: AutomationActionType,
    summary: string,
    args: Record<string, unknown>,
    status: ActionLogStatus,
    detail: string,
  ): ActionLogEntry {
    const entry: ActionLogEntry = {
      id: `act_${crypto.randomBytes(5).toString('hex')}`,
      timestamp: new Date().toISOString(),
      action,
      summary,
      arguments: args,
      status,
      detail,
    };

    const existing = this.loadActionLog();
    const updated = [entry, ...existing].slice(0, MAX_LOG_ENTRIES);
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.getLogPath(), JSON.stringify(updated, null, 2), 'utf-8');
    return entry;
  }

  getOverview(refreshApps: boolean = false): AutomationOverview {
    return {
      permissions: this.loadPermissions(),
      discoveredApps: this.getDiscoveredApps(refreshApps),
      actionLog: this.loadActionLog(),
      pendingConfirmations: Array.from(this.pendingConfirmations.values()),
    };
  }

  /**
   * Emergency stop: aborts any in-flight search/action and cancels all pending confirmations.
   */
  stopAllActions(): { cancelledCount: number } {
    let cancelledCount = 0;

    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
      cancelledCount += 1;
    }

    for (const pending of this.pendingConfirmations.values()) {
      this.appendLog(
        pending.action,
        pending.summary,
        pending.arguments,
        'cancelled',
        'Cancelled via Emergency Stop.',
      );
      cancelledCount += 1;
    }
    this.pendingConfirmations.clear();
    this.pendingPlans.clear();
    return { cancelledCount };
  }

  private describeRequest(req: AutomationToolRequest): string {
    switch (req.action) {
      case 'open_application':
        return `Open application "${String(req.arguments.application ?? '')}"`;
      case 'open_folder':
        return `Open folder "${String(req.arguments.folder ?? '')}"`;
      case 'open_file':
        return `Open file "${String(req.arguments.path ?? '')}"`;
      case 'search_files':
        return `Search files for "${String(req.arguments.query ?? '')}"`;
      case 'open_url':
        return `Open website "${String(req.arguments.url ?? '')}"`;
      case 'search_web': {
        const engine = String(req.arguments.engine ?? 'google').toLowerCase();
        const label = engine === 'youtube' ? 'YouTube' : 'Google';
        return `Search ${label} for "${String(req.arguments.query ?? '')}"`;
      }
    }
  }

  async requestAction(
    rawRequest: { action: unknown; arguments?: unknown },
    bypassConfirmation: boolean = false,
  ): Promise<AutomationExecutionResult> {
    if (!isValidAutomationAction(rawRequest?.action)) {
      return {
        ok: false,
        status: 'denied',
        action: 'open_application',
        summary: 'Unsupported action',
        detail: `Action '${String(rawRequest?.action)}' is not in Aira's safe allowlist.`,
      };
    }

    const req: AutomationToolRequest = {
      action: rawRequest.action,
      arguments:
        rawRequest.arguments && typeof rawRequest.arguments === 'object'
          ? (rawRequest.arguments as Record<string, unknown>)
          : {},
    };

    const perms = this.loadPermissions();
    const summary = this.describeRequest(req);

    // 1. Check global and per-capability permissions
    if (!perms.enabled) {
      const detail = 'Desktop automation is currently disabled in Automation Permissions.';
      this.appendLog(req.action, summary, req.arguments, 'denied', detail);
      return { ok: false, status: 'denied', action: req.action, summary, detail };
    }

    if (!perms.capabilities[req.action]) {
      const detail = `Permission for '${req.action}' is turned off in Automation Permissions.`;
      this.appendLog(req.action, summary, req.arguments, 'denied', detail);
      return { ok: false, status: 'denied', action: req.action, summary, detail };
    }

    // 2. Check if confirmation is required (either by user setting or sensitive target)
    let needsConfirm = perms.requireConfirmationFor[req.action];
    let confirmReason = `User permission policy requires confirmation for ${req.action}.`;

    if (req.action === 'open_file') {
      const check = resolveSafeFileToOpen(String(req.arguments.path ?? ''), perms.approvedDirectories);
      if (!check.ok) {
        const detail = check.error ?? 'Invalid file path.';
        this.appendLog(req.action, summary, req.arguments, 'failed', detail);
        return { ok: false, status: 'failed', action: req.action, summary, detail };
      }
      if (check.sensitive) {
        needsConfirm = true;
        confirmReason = 'Target file appears to be a configuration, database, or sensitive file.';
      }
    }

    if (needsConfirm && !bypassConfirmation) {
      const pending: PendingConfirmation = {
        id: `cfm_${crypto.randomBytes(5).toString('hex')}`,
        createdAt: new Date().toISOString(),
        action: req.action,
        arguments: req.arguments,
        summary,
        reason: confirmReason,
      };
      this.pendingConfirmations.set(pending.id, pending);
      this.appendLog(req.action, summary, req.arguments, 'pending_confirmation', confirmReason);
      return {
        ok: true,
        status: 'pending_confirmation',
        action: req.action,
        summary,
        detail: `Confirmation required: ${confirmReason}`,
        pendingConfirmation: pending,
      };
    }

    // 3. Execute strictly validated safe handler
    return this.executeValidated(req, perms, summary);
  }

  async confirmPendingAction(pendingId: string): Promise<AutomationExecutionResult> {
    const pending = this.pendingConfirmations.get(pendingId);
    if (!pending) {
      return {
        ok: false,
        status: 'failed',
        action: 'open_application',
        summary: 'Pending action not found',
        detail: 'That confirmation request has expired or was already handled.',
      };
    }
    this.pendingConfirmations.delete(pendingId);
    return this.requestAction(
      { action: pending.action, arguments: pending.arguments },
      true,
    );
  }

  cancelPendingAction(pendingId: string): { cancelled: boolean } {
    const pending = this.pendingConfirmations.get(pendingId);
    if (!pending) return { cancelled: false };
    this.pendingConfirmations.delete(pendingId);
    this.pendingPlans.delete(pendingId);
    this.appendLog(
      pending.action,
      pending.summary,
      pending.arguments,
      'cancelled',
      'Action cancelled by user before execution.',
    );
    return { cancelled: true };
  }

  /**
   * Executes a multi-step allowlisted action plan sequentially.
   * Stops immediately on failure or denial; pauses cleanly when any step requires confirmation.
   */
  async executeActionPlan(plan: {
    intent: string;
    steps: Array<{ action: unknown; arguments?: unknown }>;
  }): Promise<ActionPlanExecutionResult> {
    const planId = `plan_${crypto.randomBytes(5).toString('hex')}`;
    const intent = String(plan?.intent || 'multi_step');
    const rawSteps = Array.isArray(plan?.steps) ? plan.steps.slice(0, 5) : [];

    if (rawSteps.length === 0) {
      return {
        planId,
        intent,
        ok: true,
        status: 'completed',
        summary: 'No desktop steps to run.',
        steps: [],
        remainingStepsCount: 0,
      };
    }

    const sanitizedSteps: AutomationToolRequest[] = [];
    for (const rawStep of rawSteps) {
      if (!isValidAutomationAction(rawStep?.action)) {
        return {
          planId,
          intent,
          ok: false,
          status: 'denied',
          summary: `Blocked unsupported action '${String(rawStep?.action)}' in plan.`,
          steps: [],
          remainingStepsCount: 0,
        };
      }
      sanitizedSteps.push({
        action: rawStep.action,
        arguments:
          rawStep.arguments && typeof rawStep.arguments === 'object'
            ? (rawStep.arguments as Record<string, unknown>)
            : {},
      });
    }

    return this.runPlanSequence(planId, intent, [], sanitizedSteps, 0);
  }

  async confirmPendingPlanStep(pendingId: string): Promise<ActionPlanExecutionResult> {
    const planState = this.pendingPlans.get(pendingId);
    if (!planState) {
      // Fallback for single-step pending confirmation
      const res = await this.confirmPendingAction(pendingId);
      const req: AutomationToolRequest = { action: res.action, arguments: {} };
      return {
        planId: `plan_${crypto.randomBytes(4).toString('hex')}`,
        intent: res.action,
        ok: res.ok,
        status:
          res.status === 'executed'
            ? 'completed'
            : res.status === 'denied'
              ? 'denied'
              : res.status === 'cancelled'
                ? 'cancelled'
                : 'stopped_on_error',
        summary: res.detail,
        steps: [{ index: 0, request: req, result: res }],
        remainingStepsCount: 0,
      };
    }

    this.pendingPlans.delete(pendingId);
    const stepRes = await this.confirmPendingAction(pendingId);
    const updatedCompleted: ActionPlanStepRecord[] = [
      ...planState.completedSteps,
      {
        index: planState.pausedStepIndex,
        request: planState.pausedRequest,
        result: stepRes,
      },
    ];

    if (stepRes.status !== 'executed') {
      return {
        planId: planState.planId,
        intent: planState.intent,
        ok: false,
        status:
          stepRes.status === 'denied'
            ? 'denied'
            : stepRes.status === 'cancelled'
              ? 'cancelled'
              : 'stopped_on_error',
        summary: `Stopped at step ${planState.pausedStepIndex + 1}: ${stepRes.detail}`,
        steps: updatedCompleted,
        remainingStepsCount: planState.remainingSteps.length,
      };
    }

    return this.runPlanSequence(
      planState.planId,
      planState.intent,
      updatedCompleted,
      planState.remainingSteps,
      planState.pausedStepIndex + 1,
    );
  }

  cancelPendingPlanStep(pendingId: string): ActionPlanExecutionResult {
    const planState = this.pendingPlans.get(pendingId);
    this.cancelPendingAction(pendingId);

    if (!planState) {
      return {
        planId: `plan_${crypto.randomBytes(4).toString('hex')}`,
        intent: 'cancelled',
        ok: false,
        status: 'cancelled',
        summary: 'Action cancelled by user.',
        steps: [],
        remainingStepsCount: 0,
      };
    }

    const cancelledRecord: ActionPlanStepRecord = {
      index: planState.pausedStepIndex,
      request: planState.pausedRequest,
      result: {
        ok: false,
        status: 'cancelled',
        action: planState.pausedRequest.action,
        summary: this.describeRequest(planState.pausedRequest),
        detail: 'Action cancelled by user before execution.',
      },
    };

    return {
      planId: planState.planId,
      intent: planState.intent,
      ok: false,
      status: 'cancelled',
      summary: `Cancelled at step ${planState.pausedStepIndex + 1}. Remaining ${planState.remainingSteps.length} step(s) skipped.`,
      steps: [...planState.completedSteps, cancelledRecord],
      remainingStepsCount: planState.remainingSteps.length,
    };
  }

  private async runPlanSequence(
    planId: string,
    intent: string,
    completedSteps: ActionPlanStepRecord[],
    queue: AutomationToolRequest[],
    startIndex: number,
  ): Promise<ActionPlanExecutionResult> {
    const records: ActionPlanStepRecord[] = [...completedSteps];

    for (let i = 0; i < queue.length; i += 1) {
      const stepIndex = startIndex + i;
      const stepReq = queue[i];
      const remaining = queue.slice(i + 1);
      const res = await this.requestAction(stepReq);

      if (res.status === 'pending_confirmation' && res.pendingConfirmation) {
        this.pendingPlans.set(res.pendingConfirmation.id, {
          planId,
          intent,
          completedSteps: records,
          pausedStepIndex: stepIndex,
          pausedRequest: stepReq,
          remainingSteps: remaining,
        });
        return {
          planId,
          intent,
          ok: true,
          status: 'awaiting_confirmation',
          summary: `Step ${stepIndex + 1} requires approval: ${res.summary}`,
          steps: [...records, { index: stepIndex, request: stepReq, result: res }],
          pendingConfirmation: res.pendingConfirmation,
          remainingStepsCount: remaining.length,
        };
      }

      records.push({ index: stepIndex, request: stepReq, result: res });

      if (res.status !== 'executed') {
        return {
          planId,
          intent,
          ok: false,
          status:
            res.status === 'denied'
              ? 'denied'
              : res.status === 'cancelled'
                ? 'cancelled'
                : 'stopped_on_error',
          summary: `Stopped at step ${stepIndex + 1}: ${res.detail}`,
          steps: records,
          remainingStepsCount: remaining.length,
        };
      }
    }

    const summary =
      records.length === 1
        ? records[0].result.detail
        : `Completed all ${records.length} step(s): ${records.map((r) => r.result.detail).join(' → ')}`;

    return {
      planId,
      intent,
      ok: true,
      status: 'completed',
      summary,
      steps: records,
      remainingStepsCount: 0,
    };
  }

  private async executeValidated(
    req: AutomationToolRequest,
    perms: AutomationPermissions,
    summary: string,
  ): Promise<AutomationExecutionResult> {
    try {
      switch (req.action) {
        case 'open_application': {
          const query = String(req.arguments.application ?? '').trim();
          if (!query) {
            const detail = 'No application name was provided.';
            this.appendLog(req.action, summary, req.arguments, 'failed', detail);
            return { ok: false, status: 'failed', action: req.action, summary, detail };
          }

          const apps = this.getDiscoveredApps();
          const matched = findBestMatchingApp(query, apps);
          if (!matched) {
            const detail = `Could not find an installed application matching "${query}". You can add custom apps in the Actions tab.`;
            this.appendLog(req.action, summary, req.arguments, 'failed', detail);
            return { ok: false, status: 'failed', action: req.action, summary, detail };
          }

          if (matched.targetPath.toLowerCase().endsWith('.lnk')) {
            const openErr = await this.executor.openPath(matched.targetPath);
            if (openErr) {
              throw new Error(openErr);
            }
          } else {
            await this.executor.launchExecutable(matched.targetPath);
          }

          const detail = `Launched ${matched.name}.`;
          this.appendLog(req.action, summary, req.arguments, 'executed', detail);
          return {
            ok: true,
            status: 'executed',
            action: req.action,
            summary,
            detail,
            launchedName: matched.name,
            openedTarget: matched.targetPath,
          };
        }

        case 'open_folder': {
          const folderQuery = String(req.arguments.folder ?? '').trim();
          const resolved = resolveTargetFolder(
            folderQuery,
            this.knownFolders,
            perms.approvedDirectories,
          );
          if (!resolved.ok || !resolved.folderPath) {
            const detail = resolved.error ?? 'Folder could not be resolved.';
            this.appendLog(req.action, summary, req.arguments, 'failed', detail);
            return { ok: false, status: 'failed', action: req.action, summary, detail };
          }

          const openErr = await this.executor.openPath(resolved.folderPath);
          if (openErr) {
            throw new Error(openErr);
          }

          const detail = `Opened folder: ${resolved.folderPath}`;
          this.appendLog(req.action, summary, req.arguments, 'executed', detail);
          return {
            ok: true,
            status: 'executed',
            action: req.action,
            summary,
            detail,
            openedTarget: resolved.folderPath,
          };
        }

        case 'open_file': {
          const fileQuery = String(req.arguments.path ?? '').trim();
          const resolved = resolveSafeFileToOpen(fileQuery, perms.approvedDirectories);
          if (!resolved.ok || !resolved.filePath) {
            const detail = resolved.error ?? 'File could not be opened.';
            this.appendLog(req.action, summary, req.arguments, 'failed', detail);
            return { ok: false, status: 'failed', action: req.action, summary, detail };
          }

          const openErr = await this.executor.openPath(resolved.filePath);
          if (openErr) {
            throw new Error(openErr);
          }

          const detail = `Opened file: ${path.basename(resolved.filePath)}`;
          this.appendLog(req.action, summary, req.arguments, 'executed', detail);
          return {
            ok: true,
            status: 'executed',
            action: req.action,
            summary,
            detail,
            openedTarget: resolved.filePath,
          };
        }

        case 'search_files': {
          const query = String(req.arguments.query ?? '').trim();
          const directoryHint =
            typeof req.arguments.directory === 'string' ? req.arguments.directory : undefined;

          const controller = new AbortController();
          this.activeAbortController = controller;
          try {
            const found = searchApprovedFiles(
              query,
              perms.approvedDirectories,
              this.knownFolders,
              directoryHint,
              controller.signal,
            );
            if (!found.ok) {
              const status: ActionLogStatus = controller.signal.aborted ? 'cancelled' : 'failed';
              const detail = found.error ?? 'File search failed.';
              this.appendLog(req.action, summary, req.arguments, status, detail);
              return { ok: false, status, action: req.action, summary, detail };
            }

            const detail = `Found ${found.results.length} matching item(s) for "${query}".`;
            this.appendLog(req.action, summary, req.arguments, 'executed', detail);
            return {
              ok: true,
              status: 'executed',
              action: req.action,
              summary,
              detail,
              searchResults: found.results,
            };
          } finally {
            if (this.activeAbortController === controller) {
              this.activeAbortController = null;
            }
          }
        }

        case 'open_url': {
          const urlInput = String(req.arguments.url ?? '').trim();
          const validated = validateSafeWebUrl(urlInput);
          if (!validated.ok || !validated.normalizedUrl) {
            const detail = validated.error ?? 'Invalid URL.';
            this.appendLog(req.action, summary, req.arguments, 'failed', detail);
            return { ok: false, status: 'failed', action: req.action, summary, detail };
          }

          await this.executor.openExternal(validated.normalizedUrl);
          const detail = `Opened website: ${validated.normalizedUrl}`;
          this.appendLog(req.action, summary, req.arguments, 'executed', detail);
          return {
            ok: true,
            status: 'executed',
            action: req.action,
            summary,
            detail,
            openedTarget: validated.normalizedUrl,
          };
        }

        case 'search_web': {
          const query = String(req.arguments.query ?? '').trim();
          const engine = String(req.arguments.engine ?? 'google').toLowerCase();
          const built =
            engine === 'youtube' ? buildYouTubeSearchUrl(query) : buildGoogleSearchUrl(query);
          if (!built.ok || !built.normalizedUrl) {
            const detail = built.error ?? 'Invalid search query.';
            this.appendLog(req.action, summary, req.arguments, 'failed', detail);
            return { ok: false, status: 'failed', action: req.action, summary, detail };
          }

          await this.executor.openExternal(built.normalizedUrl);
          const detail =
            engine === 'youtube'
              ? `Opened YouTube search results for "${query}".`
              : `Searched Google for "${query}".`;
          this.appendLog(req.action, summary, req.arguments, 'executed', detail);
          return {
            ok: true,
            status: 'executed',
            action: req.action,
            summary,
            detail,
            openedTarget: built.normalizedUrl,
          };
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unexpected automation error.';
      this.appendLog(req.action, summary, req.arguments, 'failed', detail);
      return { ok: false, status: 'failed', action: req.action, summary, detail };
    }
  }
}
