/**
 * Pure-Node zero-Python unified diagnostics command (`scripts/ag-run.cmd doctor`).
 * Inspects Node version gate, runtime.cache, built-in fast MCP & hooks, managed no-TUN shortcuts,
 * proxy port reachability, and CodeGraph/Graphify toolchain readiness.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNodeVersionSupported, MIN_NODE_VERSION, readJsonSafe, resolveForgeDataLayout } from './forge-paths.mjs';
import { inspectManagedWindowsShortcuts } from './launcher.mjs';
import { checkProxyPortOpen } from './proxy.mjs';
import { readBootProxyChoice, readRecentLauncherTraces } from '../scripts/launch-windows.mjs';

export function inspectAgyNodeRuntime({ home = homedir(), env = process.env, platform = process.platform } = {}) {
  if (platform !== 'win32') {
    return { supported: false, present: false, healthy: null, nonAsciiProfile: false, exeExists: false, cmdExists: false, activeRunner: null, version: null, electronRunAsNodeBug: false };
  }
  const appData = String(env?.APPDATA || join(home, 'AppData', 'Roaming')).trim();
  const userProfile = String(env?.USERPROFILE || home || '').trim();
  const nonAsciiProfile = /[^\x00-\x7f]/.test(userProfile) || /[^\x00-\x7f]/.test(appData);
  const binDir = join(appData, 'Antigravity', 'bin');
  const exePath = join(binDir, 'agy-node.exe');
  const cmdPath = join(binDir, 'agy-node.cmd');
  const exeExists = existsSync(exePath);
  const cmdExists = existsSync(cmdPath);

  if (!exeExists && !cmdExists) {
    return { supported: true, present: false, healthy: null, nonAsciiProfile, exeExists: false, cmdExists: false, activeRunner: null, version: null, electronRunAsNodeBug: false };
  }

  if (exeExists) {
    const res = spawnSync(exePath, ['-v'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
    const match = out.match(/v?(\d+\.\d+\.\d+)/);
    const version = match ? `v${match[1]}` : null;
    const healthy = !res.error && res.status === 0 && Boolean(version) && isNodeVersionSupported(version);
    return { supported: true, present: true, healthy, nonAsciiProfile, exeExists: true, cmdExists, activeRunner: 'agy-node.exe', version, electronRunAsNodeBug: false };
  }

  if (/["\r\n]/.test(cmdPath)) {
    return { supported: true, present: true, healthy: false, nonAsciiProfile, exeExists: false, cmdExists: true, activeRunner: 'agy-node.cmd', version: null, electronRunAsNodeBug: false };
  }
  const res = spawnSync(env?.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${cmdPath}" -v"`], {
    encoding: 'utf8',
    windowsHide: true,
    windowsVerbatimArguments: true,
    timeout: 5000
  });
  const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  const electronRunAsNodeBug = out.includes('ELECTRON_RUN_AS_NODE');
  const match = out.match(/v?(\d+\.\d+\.\d+)/);
  const version = match ? `v${match[1]}` : null;
  const healthy = !res.error && res.status === 0 && Boolean(version) && isNodeVersionSupported(version) && !electronRunAsNodeBug && !nonAsciiProfile;
  return { supported: true, present: true, healthy, nonAsciiProfile, exeExists: false, cmdExists: true, activeRunner: 'agy-node.cmd', version, electronRunAsNodeBug };
}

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
  const agyNode = inspectAgyNodeRuntime({ home, env });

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
    agyNode,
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
      if (report.agyNode?.present) {
        console.log(`- agy-node     : healthy=${report.agyNode.healthy} runner=${report.agyNode.activeRunner} ver=${report.agyNode.version || 'unknown'} nonAscii=${report.agyNode.nonAsciiProfile}`);
      }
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
