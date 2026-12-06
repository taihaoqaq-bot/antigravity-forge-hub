/**
 * Pure-Node zero-Python unified diagnostics command (`scripts/ag-run.cmd doctor`).
 * Inspects Node version gate, runtime.cache, built-in fast MCP & hooks, managed no-TUN shortcuts,
 * proxy port reachability, and CodeGraph/Graphify toolchain readiness.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNodeVersionSupported, MIN_NODE_VERSION, readJsonSafe, resolveForgeDataLayout } from './forge-paths.mjs';
import { inspectManagedWindowsShortcuts } from './launcher.mjs';
import { checkProxyPortOpen } from './proxy.mjs';
import { readBootProxyChoice, readRecentLauncherTraces } from '../scripts/launch-windows.mjs';

export async function runForgeDoctor({
  home = homedir(),
  env = process.env,
  pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
} = {}) {
  const layout = resolveForgeDataLayout({ home, env });
  const settings = readJsonSafe(join(layout.pluginDataDir, 'settings.json'), {}) || {};
  const manifest = readJsonSafe(join(pluginRoot, 'plugin.json'), {}) || {};
  const localApp = env?.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const cacheFile = join(localApp, 'ag-forge', 'runtime.cache');
  const cachedRuntime = existsSync(cacheFile) ? readFileSync(cacheFile, 'utf8').trim() : '';

  const toolsRoot = String(env?.AG_TOOLS_ROOT || 'C:\\Tools').trim().replace(/[\\/]+$/, '') || 'C:\\Tools';
  const codegraphReady = existsSync(join(toolsRoot, 'codegraph', 'current', 'node.exe'))
    && existsSync(join(toolsRoot, 'codegraph', 'current', 'lib', 'dist', 'bin', 'codegraph.js'));
  const graphifyReady = existsSync(join(toolsRoot, 'uv-tools', 'graphifyy', 'Scripts', 'graphify.exe'));

  const fastMcpReady = existsSync(join(pluginRoot, 'fast', 'mcp-server.mjs'));
  const fastSessionReady = existsSync(join(pluginRoot, 'fast', 'session-start.mjs'));
  const hostGuardReady = existsSync(join(pluginRoot, 'lib', 'host-guard.mjs'));
  const sessionHookReady = existsSync(join(pluginRoot, 'lib', 'session-hook.mjs'));

  let proxyProbe = null;
  if (settings.proxyEnabled && settings.proxyUrl) {
    proxyProbe = await checkProxyPortOpen(settings.proxyUrl, 600);
  }

  const managedShortcuts = process.platform === 'win32'
    ? inspectManagedWindowsShortcuts({ home, env, dataDir: layout.pluginDataDir })
    : { supported: false, managedCount: 0, totalStandardCount: 0, preservedAppArgs: [] };

  const bootDirectChoice = readBootProxyChoice(layout.pluginDataDir, { proxyUrl: settings.proxyUrl || '' });
  const recentTraces = readRecentLauncherTraces(layout.pluginDataDir, 3);
  const lastLaunchTrace = recentTraces.length ? recentTraces[recentTraces.length - 1] : null;

  const nodeVer = process.versions?.node || '';
  const nodeOk = isNodeVersionSupported(nodeVer);

  return {
    ok: nodeOk && fastMcpReady && fastSessionReady && hostGuardReady && sessionHookReady,
    pluginVersion: manifest.version || 'unknown',
    node: {
      version: nodeVer,
      minRequired: MIN_NODE_VERSION.join('.'),
      supported: nodeOk,
      execPath: process.execPath,
      runtimeCacheExists: existsSync(cacheFile),
      runtimeCache: cachedRuntime || null
    },
    coreModules: {
      fastMcpReady,
      fastSessionReady,
      hostGuardReady,
      sessionHookReady
    },
    proxy: {
      enabled: Boolean(settings.proxyEnabled),
      url: settings.proxyUrl || '',
      forceHttp1: Boolean(settings.proxyForceHttp1),
      manageShortcuts: settings.proxyManageShortcuts !== false,
      portReachable: proxyProbe ? Boolean(proxyProbe.ok) : null,
      latencyMs: proxyProbe?.latencyMs ?? null,
      bootDirectOverride: bootDirectChoice
        ? { active: true, decidedAt: bootDirectChoice.decidedAt, proxyUrl: bootDirectChoice.proxyUrl }
        : { active: false },
      lastLaunchTrace
    },
    managedShortcuts: {
      managedCount: managedShortcuts.managedCount || 0,
      totalStandardCount: managedShortcuts.totalStandardCount || 0,
      preservedAppArgs: managedShortcuts.preservedAppArgs || []
    },
    optionalToolchain: {
      toolsRoot,
      codegraphReady,
      graphifyReady
    }
  };
}

function isDirectEntry() {
  try {
    return resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1] || '').toLowerCase();
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  const asJson = process.argv.includes('--json');
  runForgeDoctor()
    .then(report => {
      if (asJson) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }
      console.log(`AG Forge Doctor (v${report.pluginVersion})`);
      console.log(`- Node Runtime : v${report.node.version} (>= ${report.node.minRequired}: ${report.node.supported ? 'OK' : 'UNSUPPORTED'})`);
      console.log(`- Runtime Cache: ${report.node.runtimeCacheExists ? report.node.runtimeCache : 'not cached yet'}`);
      console.log(`- Core Modules : fastMCP=${report.coreModules.fastMcpReady} sessionHook=${report.coreModules.sessionHookReady} hostGuard=${report.coreModules.hostGuardReady}`);
      const bootNote = report.proxy.bootDirectOverride?.active ? ' bootOverride=direct' : '';
      const traceNote = report.proxy.lastLaunchTrace
        ? ` lastLaunch=${report.proxy.lastLaunchTrace.decision}(up=${report.proxy.lastLaunchTrace.uptimeSec}s)`
        : '';
      console.log(`- No-TUN Proxy : enabled=${report.proxy.enabled} portOK=${report.proxy.portReachable ?? 'n/a'} managedShortcuts=${report.managedShortcuts.managedCount}/${report.managedShortcuts.totalStandardCount}${bootNote}${traceNote}`);
      console.log(`- Optional KG  : CodeGraph=${report.optionalToolchain.codegraphReady} Graphify=${report.optionalToolchain.graphifyReady} (root=${report.optionalToolchain.toolsRoot})`);
      process.exitCode = report.ok ? 0 : 1;
    })
    .catch(err => {
      console.error(err?.message || String(err));
      process.exitCode = 1;
    });
}
