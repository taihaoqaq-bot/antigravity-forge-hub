import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAppDataDir, listRecentConversations, resolveConversationId, parseSessionData, exportTranscript } from '../../lib/session-parser.mjs';
import { startNativeIntegration } from '../../lib/native-host.mjs';
import { serveRuntime } from '../../lib/runtime-control.mjs';
import { installationPaths } from '../../lib/lifecycle.mjs';
import { createSettingsStore, DEFAULT_SETTINGS } from '../../lib/settings.mjs';
import { createExchangeRateStore } from '../../lib/pricing.mjs';
import {
  configureLaunchers,
  createColdStartRelaunchCoordinator,
  isRemoteSshEnvironment,
  manualLaunchCommand,
  maybePromptPostUpdateRelaunch,
  recordDebugPortReady,
  recordProxyReady,
  resetProxyAutoRelaunchCircuit,
  scheduleRelaunchWithDebugPort,
  verifyRelaunchStarted
} from '../../lib/launcher.mjs';
import { checkProxyPortOpen, inspectProxyRuntime } from '../../lib/proxy.mjs';
import { startSidecarWebUi } from '../../lib/sidecar-ui.mjs';
import { checkForUpdates } from '../../lib/updates.mjs';
import { startUpdate, updateStatus } from '../../lib/update-manager.mjs';
import { assertNodeVersion } from '../../lib/forge-paths.mjs';
import {
  getForgeStatus,
  isLegacyPowertoolsEnabled,
  migrateLegacySettings,
  resolveForgeDataLayout,
  runForgeAction,
  saveForgeWorkflowSettings,
  syncForgeWorkflowSettings
} from '../../lib/forge-toolchain.mjs';

export { getAppDataDir, listRecentConversations, resolveConversationId, parseSessionData, exportTranscript };

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PLUGIN_ROOT = resolve(__dirname, '..', '..');

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  const norm = p => {
    let resolved = p;
    try { resolved = realpathSync(p); } catch {}
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(__filename) === norm(process.argv[1]);
})();

if (isDirectRun) {
  assertNodeVersion();
  const paths = installationPaths();
  const layout = resolveForgeDataLayout({ home: paths.home, env: process.env });
  migrateLegacySettings(layout.pluginDataDir, paths.home, { sidecarDataDir: layout.sidecarDataDir, env: process.env });

  const settings = createSettingsStore(layout.pluginDataDir);
  try {
    syncForgeWorkflowSettings(settings.get(), { home: paths.home, sidecarDataDir: layout.sidecarDataDir, env: process.env });
  } catch {}

  const version = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8')).version || '2.3.5';
  updateStatus(paths.home, version);

  const remoteSsh = isRemoteSshEnvironment();
  let fxStore = null;
  let stopRuntime = null;
  let closeRuntimeServer = null;
  let bridgeStarted = false;
  let legacyPollTimer = null;
  let lastKnownWorkspace = '';
  const proxyRetryTimers = [];

  const startRuntimeBridge = async () => {
    if (bridgeStarted) return;
    bridgeStarted = true;

    fxStore = createExchangeRateStore(layout.pluginDataDir, { home: paths.home, env: process.env });
    const initCurrency = settings.get().currency;
    if (initCurrency && initCurrency !== 'USD') {
      void fxStore.refresh({ currency: initCurrency }).catch(() => {});
    }

    let missingPortPolls = 0;
    let shortcutsHealed = false;
    let everConnectedDebugPort = false;
    let deferredProxyAfterDebugPort = false;
    let bootProxyLastReason = '';

    const relaunchCoordinator = createColdStartRelaunchCoordinator({
      dataDir: layout.pluginDataDir,
      home: paths.home,
      checkPort: checkProxyPortOpen
    });

    const needsBootProxyRelaunch = runtime =>
      Boolean(runtime?.configured && (runtime.reason === 'not-applied' || (!runtime.managedByPowertools && runtime.reason === 'config-changed')));

    const attemptBootProxy = async (attempt = 0) => {
      if (remoteSsh || relaunchCoordinator.isScheduled()) return;
      const cur = settings.get();
      const runtime = inspectProxyRuntime(cur, process.env);
      if (cur.enabled === false || !needsBootProxyRelaunch(runtime)) return;
      const res = await relaunchCoordinator.attemptProxy({
        enabled: cur.enabled !== false,
        proxyEnabled: cur.proxyEnabled,
        proxyUrl: cur.proxyUrl,
        runtimeProxyReason: runtime.reason,
        runtimeProxyManaged: runtime.managedByPowertools
      }).catch(() => null);
      if (res?.reason && res.reason !== 'probe-in-flight') bootProxyLastReason = res.reason;
      if (res?.reason === 'proxy-unreachable' && attempt < 2 && !relaunchCoordinator.isScheduled()) {
        const t = setTimeout(() => { void attemptBootProxy(attempt + 1); }, attempt === 0 ? 4000 : 10000);
        t.unref?.();
        proxyRetryTimers.push(t);
      }
    };

    const scheduleHealLaunchers = () => {
      if (shortcutsHealed) return;
      shortcutsHealed = true;
      const run = () => {
        if (relaunchCoordinator.isScheduled()) return;
        if (relaunchCoordinator.isProxyProbeInFlight()) {
          const waitTimer = setTimeout(run, 250);
          waitTimer.unref?.();
          return;
        }
        try { configureLaunchers({ home: paths.home, dataDir: layout.pluginDataDir, pluginDir: PLUGIN_ROOT }); } catch {}
      };
      const t = setTimeout(run, 0);
      t.unref?.();
    };

    if (!remoteSsh) {
      const bootSettings = settings.get();
      const bootProxy = inspectProxyRuntime(bootSettings, process.env);
      if (bootProxy.reason === 'active') {
        try { recordProxyReady({ dataDir: layout.pluginDataDir }); } catch {}
        scheduleHealLaunchers();
      } else if (bootSettings.enabled !== false && needsBootProxyRelaunch(bootProxy)) {
        void attemptBootProxy(0);
      } else if (bootSettings.enabled !== false) {
        scheduleHealLaunchers();
      }
    }

    stopRuntime = startNativeIntegration({
      parseSessionData,
      dataDir: layout.pluginDataDir,
      fxStore,
      home: paths.home,
      pluginDir: PLUGIN_ROOT,
      onDebugPortReady() {
        const wasConnected = everConnectedDebugPort;
        everConnectedDebugPort = true;
        missingPortPolls = 0;
        const cur = !remoteSsh ? settings.get() : null;
        const runtime = cur ? inspectProxyRuntime(cur, process.env) : null;
        const needsProxy = Boolean(runtime && needsBootProxyRelaunch(runtime));
        if (!wasConnected) {
          try { recordDebugPortReady({ dataDir: layout.pluginDataDir, preserveBlocked: needsProxy }); } catch {}
        }
        if (
          !remoteSsh &&
          !deferredProxyAfterDebugPort &&
          !relaunchCoordinator.isScheduled() &&
          bootProxyLastReason !== 'relaunch-blocked' &&
          bootProxyLastReason !== 'circuit-open' &&
          cur?.enabled !== false &&
          needsProxy
        ) {
          deferredProxyAfterDebugPort = true;
          const t = setTimeout(() => { void attemptBootProxy(0); }, 0);
          t.unref?.();
          proxyRetryTimers.push(t);
        }
      },
      onMissingDebugPort() {
        if (remoteSsh || everConnectedDebugPort) return;
        missingPortPolls++;
        scheduleHealLaunchers();
        const current = settings.get();
        if (current.enabled !== false && missingPortPolls >= 2) {
          if (process.platform === 'darwin' && current.macAutoRelaunch !== false) {
            const autoRes = relaunchCoordinator.attemptMac({
              enabled: current.enabled !== false,
              macAutoRelaunch: current.macAutoRelaunch !== false
            });
            if (autoRes.relaunched || autoRes.reason === 'already-attempted-session' || autoRes.reason === 'cooldown' || autoRes.reason === 'deferred-for-proxy-probe') return;
          }
          maybePromptPostUpdateRelaunch({
            dataDir: layout.pluginDataDir,
            installDir: paths.installed,
            language: current.language || DEFAULT_SETTINGS.language,
            home: paths.home
          });
        }
      }
    });

    closeRuntimeServer = await serveRuntime({
      directory: join(layout.pluginDataDir, 'runtime'),
      version,
      stop: stopRuntime,
      health: stopRuntime.health
    });
  };

  let legacyActive = isLegacyPowertoolsEnabled(paths.home);
  if (!legacyActive) {
    await startRuntimeBridge();
  } else {
    console.log('[ag-forge-panel] Legacy agy-powertools is enabled; yielding CDP injection and polling for handoff.');
    legacyPollTimer = setInterval(() => {
      if (bridgeStarted) {
        clearInterval(legacyPollTimer);
        legacyPollTimer = null;
        return;
      }
      if (!isLegacyPowertoolsEnabled(paths.home)) {
        legacyActive = false;
        clearInterval(legacyPollTimer);
        legacyPollTimer = null;
        console.log('[ag-forge-panel] Legacy agy-powertools disabled/removed; activating AG Forge native bridge.');
        void startRuntimeBridge().catch(err => {
          console.error('[ag-forge-panel] Failed to activate runtime bridge:', err?.message || err);
        });
      }
    }, 3000);
    legacyPollTimer.unref?.();
  }

  const rawWebPort = String(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT ?? '').trim();
  const parsedWebPort = rawWebPort === '' ? 0 : Number.parseInt(rawWebPort, 10);
  const webPort = Number.isInteger(parsedWebPort) && parsedWebPort >= 0 && parsedWebPort < 65536 ? parsedWebPort : 0;

  const closeWebUi = await startSidecarWebUi({
    port: webPort,
    version,
    getStatus: async ({ workspace = '' } = {}) => {
      const current = settings.get();
      const legacyNow = isLegacyPowertoolsEnabled(paths.home);
      if (workspace) lastKnownWorkspace = workspace;
      const health = stopRuntime ? await stopRuntime.health() : { healthy: false, compatibilityError: '', clientVersion: '', connected: false };
      const forge = getForgeStatus(workspace || lastKnownWorkspace, {
        home: paths.home,
        dataDir: layout.pluginDataDir,
        sidecarDataDir: layout.sidecarDataDir,
        env: process.env,
        pluginRoot: PLUGIN_ROOT
      });
      return {
        healthy: Boolean(health.healthy),
        compatibilityError: health.compatibilityError || '',
        clientVersion: health.clientVersion || '',
        connected: Boolean(health.connected),
        legacyPowertoolsActive: legacyNow,
        enabled: current.enabled !== false,
        language: current.language || DEFAULT_SETTINGS.language,
        platform: process.platform,
        macAutoRelaunch: current.macAutoRelaunch !== false,
        mode: remoteSsh ? 'ssh-remote' : 'local',
        manualCommand: remoteSsh ? '' : manualLaunchCommand({ home: paths.home }),
        proxy: remoteSsh ? null : inspectProxyRuntime(current, process.env),
        update: updateStatus(paths.home, version),
        forge
      };
    },
    onRelaunch: async () => {
      if (remoteSsh) return { scheduled: false, reason: 'ssh-remote' };
      try { resetProxyAutoRelaunchCircuit(layout.pluginDataDir); } catch {}
      const scheduled = scheduleRelaunchWithDebugPort({ dataDir: layout.pluginDataDir, home: paths.home, pluginDir: PLUGIN_ROOT });
      return verifyRelaunchStarted(scheduled, { dataDir: layout.pluginDataDir });
    },
    onSetSettings: patch => {
      const prev = settings.get();
      const nextPatch = patch && typeof patch === 'object' && !Array.isArray(patch) ? { ...patch } : patch;
      if (
        Object.hasOwn(DEFAULT_SETTINGS, 'betaSidebarTitleTranslateSince') &&
        nextPatch &&
        nextPatch.betaSidebarTitleTranslate === true &&
        !prev.betaSidebarTitleTranslate &&
        !(Number(nextPatch.betaSidebarTitleTranslateSince) > 0)
      ) {
        nextPatch.betaSidebarTitleTranslateSince = Date.now();
      }
      const next = settings.set(nextPatch);
      try { syncForgeWorkflowSettings(next, { home: paths.home, sidecarDataDir: layout.sidecarDataDir, env: process.env }); } catch {}
      if (stopRuntime) {
        if (prev.betaThinkingTranslate && !next.betaThinkingTranslate) stopRuntime.purgeTranslateCache?.();
        stopRuntime.syncTitleRenamer?.();
      }
      if (fxStore && next.currency && next.currency !== 'USD') void fxStore.refresh({ currency: next.currency }).catch(() => {});
      return next;
    },
    onCheckUpdate: () => {
      const current = settings.get();
      return checkForUpdates({ currentVersion: version, channel: current.updateChannel, language: current.language, home: paths.home });
    },
    onInstallUpdate: ({ version: expectedVersion } = {}) =>
      startUpdate({ currentVersion: version, expectedVersion, channel: settings.get().updateChannel, home: paths.home }),
    onUpdateStatus: () => updateStatus(paths.home, version),
    onForgeStatus: ({ workspace = '' } = {}) => {
      if (workspace) lastKnownWorkspace = workspace;
      return getForgeStatus(workspace || lastKnownWorkspace, {
        home: paths.home,
        dataDir: layout.pluginDataDir,
        sidecarDataDir: layout.sidecarDataDir,
        env: process.env,
        pluginRoot: PLUGIN_ROOT
      });
    },
    onForgeSaveSettings: patch =>
      saveForgeWorkflowSettings({
        settingsStore: settings,
        patch,
        home: paths.home,
        dataDir: layout.pluginDataDir,
        sidecarDataDir: layout.sidecarDataDir,
        env: process.env
      }),
    onForgeAction: ({ action, workspace = '' } = {}) => {
      if (workspace) lastKnownWorkspace = workspace;
      return runForgeAction({
        action,
        workspace: workspace || lastKnownWorkspace,
        pluginRoot: PLUGIN_ROOT,
        env: process.env,
        home: paths.home
      });
    }
  }).catch(() => async () => {});

  const shutdown = async () => {
    if (legacyPollTimer) {
      clearInterval(legacyPollTimer);
      legacyPollTimer = null;
    }
    for (const timer of proxyRetryTimers) {
      clearTimeout(timer);
    }
    try { await stopRuntime?.(); } catch {}
    try { await closeWebUi?.(); } catch {}
    try { await closeRuntimeServer?.(); } catch {}
    process.exit(0);
  };
  for (const event of ['SIGINT', 'SIGTERM']) {
    process.on(event, () => { void shutdown(); });
  }
}
