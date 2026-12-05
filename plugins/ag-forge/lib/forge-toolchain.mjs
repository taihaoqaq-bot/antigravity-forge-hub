import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWriteJson } from './atomic-fs.mjs';
import {
  createSettingsStore,
  DEFAULT_SETTINGS,
  FORGE_COMPACT_THRESHOLDS,
  FORGE_WORKFLOW_MODES,
  normalizeSettings
} from './settings.mjs';

const DEFAULT_PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CG_FLAGS = Object.freeze(['--liftoff-only', '--disable-warning=ExperimentalWarning', '--max-semi-space-size=16']);
const VALID_COMPACT_THRESHOLDS = new Set(FORGE_COMPACT_THRESHOLDS);
const VALID_WORKFLOW_MODES = new Set(FORGE_WORKFLOW_MODES);

export const DEFAULT_WORKFLOW_SETTINGS = Object.freeze({
  sessionProbeEnabled: true,
  compactThreshold: 65,
  workflowMode: 'balanced',
  strictSingleAgent1x: false
});

let actionInFlight = false;

export function readJsonSafe(filePath, fallback = null) {
  try {
    if (!filePath || !existsSync(filePath)) return fallback;
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getToolsPaths(env = process.env) {
  const toolsRoot = String(env?.AG_TOOLS_ROOT || 'C:\\Tools').trim().replace(/[\\/]+$/, '');
  return {
    toolsRoot,
    cgNode: join(toolsRoot, 'codegraph', 'current', 'node.exe'),
    cgCliJs: join(toolsRoot, 'codegraph', 'current', 'lib', 'dist', 'bin', 'codegraph.js'),
    cgPkgJson: join(toolsRoot, 'codegraph', 'current', 'lib', 'package.json'),
    graphifyExe: join(toolsRoot, 'uv-tools', 'graphifyy', 'Scripts', 'graphify.exe')
  };
}

function isInsideOrSameDir(parentDir, candidateDir) {
  if (!parentDir || !candidateDir) return false;
  const p = resolve(parentDir);
  const c = resolve(candidateDir);
  const rel = relative(process.platform === 'win32' ? p.toLowerCase() : p, process.platform === 'win32' ? c.toLowerCase() : c);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function resolveForgeDataLayout({ home = homedir(), env = process.env, dataDir = '', sidecarDataDir = '' } = {}) {
  const resolvedHome = resolve(home);
  const defaultPluginData = join(resolvedHome, '.gemini', 'antigravity', 'plugin_data', 'ag-forge');
  const sidecarBase = join(resolvedHome, '.gemini', 'antigravity', 'sidecar_data');
  const defaultSidecarData = join(sidecarBase, 'ag-forge', 'forge-panel', 'data');
  const execDataEnv = String(env?.ANTIGRAVITY_EXECUTABLE_DATA_DIR || '').trim();
  const explicitPluginEnv = String(env?.AG_FORGE_DATA_DIR || '').trim();

  if (dataDir || sidecarDataDir) {
    return {
      pluginDataDir: resolve(dataDir || explicitPluginEnv || defaultPluginData),
      sidecarDataDir: resolve(sidecarDataDir || (execDataEnv || defaultSidecarData))
    };
  }

  if (execDataEnv && !isInsideOrSameDir(sidecarBase, execDataEnv)) {
    const isolatedRoot = resolve(execDataEnv);
    return {
      pluginDataDir: explicitPluginEnv ? resolve(explicitPluginEnv) : isolatedRoot,
      sidecarDataDir: join(isolatedRoot, 'forge-panel-data')
    };
  }

  return {
    pluginDataDir: explicitPluginEnv ? resolve(explicitPluginEnv) : defaultPluginData,
    sidecarDataDir: execDataEnv ? resolve(execDataEnv) : defaultSidecarData
  };
}

export function isLegacyPowertoolsEnabled(home = homedir()) {
  const resolvedHome = resolve(home);
  const configDir = join(resolvedHome, '.gemini', 'config');
  const ptManifest = join(configDir, 'plugins', 'agy-powertools', 'plugin.json');
  if (!existsSync(ptManifest)) return false;
  const config = readJsonSafe(join(configDir, 'config.json'), {});
  return config?.plugins?.['agy-powertools']?.enabled !== false;
}

export function isLegacyFastEnabled(home = homedir()) {
  const resolvedHome = resolve(home);
  const configDir = join(resolvedHome, '.gemini', 'config');
  const fastManifest = join(configDir, 'plugins', 'agy-fast', 'plugin.json');
  if (!existsSync(fastManifest)) return false;
  const config = readJsonSafe(join(configDir, 'config.json'), {});
  return config?.plugins?.['agy-fast']?.enabled !== false;
}

export function sanitizeWorkflowSettings(raw = {}) {
  const cur = { ...DEFAULT_WORKFLOW_SETTINGS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return cur;
  if (typeof raw.sessionProbeEnabled === 'boolean') cur.sessionProbeEnabled = raw.sessionProbeEnabled;
  if (typeof raw.forgeSessionProbeEnabled === 'boolean') cur.sessionProbeEnabled = raw.forgeSessionProbeEnabled;

  const rawThreshold = raw.compactThreshold ?? raw.forgeCompactThreshold;
  if (typeof rawThreshold !== 'boolean' && rawThreshold !== null && rawThreshold !== '' && VALID_COMPACT_THRESHOLDS.has(Number(rawThreshold))) {
    cur.compactThreshold = Number(rawThreshold);
  }

  const rawMode = raw.workflowMode ?? raw.forgeWorkflowMode;
  if (VALID_WORKFLOW_MODES.has(rawMode)) cur.workflowMode = rawMode;

  if (typeof raw.strictSingleAgent1x === 'boolean') cur.strictSingleAgent1x = raw.strictSingleAgent1x;
  return cur;
}

export function readSidecarWorkflowSettings({ home = homedir(), sidecarDataDir = '', env = process.env } = {}) {
  const resolvedHome = resolve(home);
  const layout = resolveForgeDataLayout({ home: resolvedHome, env, sidecarDataDir });
  const candidates = [
    join(layout.sidecarDataDir, 'settings.json'),
    join(resolvedHome, '.gemini', 'antigravity', 'sidecar_data', 'ag-forge', 'forge-panel', 'data', 'settings.json'),
    join(resolvedHome, '.gemini', 'antigravity', 'sidecar_data', 'forge-panel', 'data', 'settings.json')
  ];
  for (const candidate of candidates) {
    const parsed = readJsonSafe(candidate, null);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return sanitizeWorkflowSettings(parsed);
    }
  }
  return { ...DEFAULT_WORKFLOW_SETTINGS };
}

export function syncForgeWorkflowSettings(pluginSettings = {}, { home = homedir(), sidecarDataDir = '', env = process.env } = {}) {
  const layout = resolveForgeDataLayout({ home, env, sidecarDataDir });
  const targetFile = join(layout.sidecarDataDir, 'settings.json');
  const existingSidecar = readJsonSafe(targetFile, {});
  const merged = sanitizeWorkflowSettings({
    ...(existingSidecar && typeof existingSidecar === 'object' ? existingSidecar : {}),
    ...(typeof pluginSettings?.forgeSessionProbeEnabled === 'boolean'
      ? { sessionProbeEnabled: pluginSettings.forgeSessionProbeEnabled }
      : {}),
    ...(VALID_COMPACT_THRESHOLDS.has(Number(pluginSettings?.forgeCompactThreshold))
      ? { compactThreshold: Number(pluginSettings.forgeCompactThreshold) }
      : {}),
    ...(VALID_WORKFLOW_MODES.has(pluginSettings?.forgeWorkflowMode)
      ? { workflowMode: pluginSettings.forgeWorkflowMode }
      : {})
  });
  mkdirSync(layout.sidecarDataDir, { recursive: true });
  atomicWriteJson(targetFile, merged, { mode: 0o600 });
  return merged;
}

export function migrateLegacySettings(dataDir, home = homedir(), { sidecarDataDir = '', env = process.env } = {}) {
  const resolvedHome = resolve(home);
  const resolvedDataDir = resolve(dataDir || resolveForgeDataLayout({ home: resolvedHome, env }).pluginDataDir);
  const targetPath = join(resolvedDataDir, 'settings.json');
  if (existsSync(targetPath)) {
    const existing = createSettingsStore(resolvedDataDir).get();
    return { migrated: false, path: targetPath, settings: existing };
  }

  const legacyPtPath = join(resolvedHome, '.gemini', 'antigravity', 'plugin_data', 'agy-powertools', 'settings.json');
  const legacyPt = readJsonSafe(legacyPtPath, null);
  const sidecarDefaults = readSidecarWorkflowSettings({ home: resolvedHome, sidecarDataDir, env });

  const seed = {
    ...DEFAULT_SETTINGS,
    ...(legacyPt && typeof legacyPt === 'object' && !Array.isArray(legacyPt) ? legacyPt : {}),
    composerEffortBar: typeof legacyPt?.composerEffortBar === 'boolean' ? legacyPt.composerEffortBar : true,
    forgeSessionProbeEnabled: sidecarDefaults.sessionProbeEnabled,
    forgeCompactThreshold: sidecarDefaults.compactThreshold,
    forgeWorkflowMode: sidecarDefaults.workflowMode,
    autoCheckUpdates: false,
    autoInstallUpdates: false
  };

  const normalized = normalizeSettings(seed);
  mkdirSync(resolvedDataDir, { recursive: true });
  atomicWriteJson(targetPath, normalized, { mode: 0o600 });
  syncForgeWorkflowSettings(normalized, { home: resolvedHome, sidecarDataDir, env });
  return { migrated: true, path: targetPath, settings: normalized };
}

export function saveForgeWorkflowSettings({
  settingsStore,
  patch = {},
  home = homedir(),
  dataDir = '',
  sidecarDataDir = '',
  env = process.env
} = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw Object.assign(new Error('设置参数必须是对象'), { statusCode: 400 });
  }
  const layout = resolveForgeDataLayout({ home, env, dataDir, sidecarDataDir });
  const store = settingsStore || createSettingsStore(layout.pluginDataDir);
  const pluginPatch = {};
  let strictSingleAgent1x;

  for (const [key, val] of Object.entries(patch)) {
    if (key === 'sessionProbeEnabled' || key === 'forgeSessionProbeEnabled') {
      if (typeof val !== 'boolean') throw Object.assign(new Error('sessionProbeEnabled 必须为布尔值'), { statusCode: 400 });
      pluginPatch.forgeSessionProbeEnabled = val;
    } else if (key === 'compactThreshold' || key === 'forgeCompactThreshold') {
      const n = Number(val);
      if (typeof val === 'boolean' || val === null || val === '' || !VALID_COMPACT_THRESHOLDS.has(n)) {
        throw Object.assign(new Error('compactThreshold 必须为 60/65/70'), { statusCode: 400 });
      }
      pluginPatch.forgeCompactThreshold = n;
    } else if (key === 'workflowMode' || key === 'forgeWorkflowMode') {
      if (!VALID_WORKFLOW_MODES.has(val)) throw Object.assign(new Error('workflowMode 无效'), { statusCode: 400 });
      pluginPatch.forgeWorkflowMode = val;
    } else if (key === 'strictSingleAgent1x') {
      if (typeof val !== 'boolean') throw Object.assign(new Error('strictSingleAgent1x 必须为布尔值'), { statusCode: 400 });
      strictSingleAgent1x = val;
    } else {
      throw Object.assign(new Error(`不支持的设置项: ${key}`), { statusCode: 400 });
    }
  }

  const nextPluginSettings = Object.keys(pluginPatch).length > 0 ? store.set(pluginPatch) : store.get();
  const sidecarPath = join(layout.sidecarDataDir, 'settings.json');
  const existingSidecar = readJsonSafe(sidecarPath, {});
  const nextWorkflow = sanitizeWorkflowSettings({
    ...(existingSidecar && typeof existingSidecar === 'object' ? existingSidecar : {}),
    sessionProbeEnabled: nextPluginSettings.forgeSessionProbeEnabled,
    compactThreshold: nextPluginSettings.forgeCompactThreshold,
    workflowMode: nextPluginSettings.forgeWorkflowMode,
    ...(typeof strictSingleAgent1x === 'boolean' ? { strictSingleAgent1x } : {})
  });
  mkdirSync(layout.sidecarDataDir, { recursive: true });
  atomicWriteJson(sidecarPath, nextWorkflow, { mode: 0o600 });

  return {
    ok: true,
    settings: nextPluginSettings,
    workflowSettings: nextWorkflow
  };
}

export function resolveWorkspaceDir(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) return { input: '', path: '', valid: false };
  let resolved = input;
  if (/^file:\/\//i.test(input)) {
    try {
      resolved = fileURLToPath(input);
    } catch {
      return { input, path: '', valid: false };
    }
  }
  try {
    resolved = resolve(resolved);
    if (existsSync(resolved) && statSync(resolved).isDirectory()) {
      return { input, path: resolved, valid: true };
    }
  } catch {}
  return { input, path: '', valid: false };
}

export function getForgeStatus(
  workspaceRaw = '',
  { home = homedir(), dataDir = '', sidecarDataDir = '', env = process.env, pluginRoot = DEFAULT_PLUGIN_ROOT } = {}
) {
  const resolvedHome = resolve(home);
  const configDir = join(resolvedHome, '.gemini', 'config');
  const localAppData = env?.LOCALAPPDATA || join(resolvedHome, 'AppData', 'Local');
  const pkg = readJsonSafe(join(pluginRoot, 'package.json'), {});
  const manifest = readJsonSafe(join(pluginRoot, 'plugin.json'), {});
  const { toolsRoot, cgNode, cgCliJs, cgPkgJson, graphifyExe } = getToolsPaths(env);

  const cgPkg = readJsonSafe(cgPkgJson, {});
  const cgNodeOk = existsSync(cgNode);
  const cgCliOk = existsSync(cgCliJs);
  const grExeOk = existsSync(graphifyExe);

  const ws = resolveWorkspaceDir(workspaceRaw);
  const hasCodegraph = ws.valid && existsSync(join(ws.path, '.codegraph'));
  const graphJson = ws.valid ? join(ws.path, 'graphify-out', 'graph.json') : '';
  const hasGraphify = Boolean(graphJson && existsSync(graphJson));
  let graphifyStale = false;
  if (hasGraphify) {
    try {
      const gm = statSync(graphJson).mtimeMs;
      for (const gitRef of [join(ws.path, '.git', 'HEAD'), join(ws.path, '.git', 'index')]) {
        if (existsSync(gitRef) && statSync(gitRef).mtimeMs > gm + 60_000) {
          graphifyStale = true;
          break;
        }
      }
    } catch {}
  }

  const hooksCfg = readJsonSafe(join(configDir, 'hooks.json'), {});
  const rehydrateHookEnabled = Boolean(hooksCfg?.['post-compact-rehydrate']?.enabled);

  const ptDir = join(configDir, 'plugins', 'agy-powertools');
  const ptManifest = readJsonSafe(join(ptDir, 'plugin.json'), null);
  const ptInstall = readJsonSafe(join(ptDir, '.agy-install.json'), null);
  const ptSidecar = readJsonSafe(join(ptDir, 'sidecars', 'inspector', 'sidecar.json'), null);
  const ptCmd = String(ptSidecar?.command || '');
  const ptPureAsciiNode = Boolean(ptCmd && !/[^\x20-\x7e]/.test(ptCmd) && /node\.exe$/i.test(ptCmd));
  const legacyPowertoolsActive = isLegacyPowertoolsEnabled(resolvedHome);

  const fastDir = join(configDir, 'plugins', 'agy-fast');
  const fastManifest = readJsonSafe(join(fastDir, 'plugin.json'), null);
  const legacyFastActive = isLegacyFastEnabled(resolvedHome);
  const fastMcpExists = existsSync(join(pluginRoot, 'fast', 'mcp-server.mjs'));
  const fastSessionExists = existsSync(join(pluginRoot, 'fast', 'session-start.mjs'));

  const legacy = {
    hasVersionDll: existsSync(join(localAppData, 'Programs', 'antigravity', 'version.dll')),
    hasAppAsarBak: existsSync(join(localAppData, 'Programs', 'antigravity', 'resources', 'app.asar.bak')),
    maintDirExists: existsSync(join(localAppData, 'Antigravity-maintenance')),
    desktopBatExists: existsSync(join(resolvedHome, 'Desktop', 'Antigravity汉化维护.bat'))
  };

  const layout = resolveForgeDataLayout({ home: resolvedHome, env, dataDir, sidecarDataDir });
  const pluginSettings = createSettingsStore(layout.pluginDataDir).get();
  const sidecarSettings = readJsonSafe(join(layout.sidecarDataDir, 'settings.json'), null);
  const workflowSettings = sanitizeWorkflowSettings({
    ...(sidecarSettings && typeof sidecarSettings === 'object' ? sidecarSettings : {}),
    sessionProbeEnabled: pluginSettings.forgeSessionProbeEnabled,
    compactThreshold: pluginSettings.forgeCompactThreshold,
    workflowMode: pluginSettings.forgeWorkflowMode
  });

  return {
    version: pkg?.version || manifest?.version || '2.1.1',
    toolsRoot,
    codegraph: {
      ready: cgNodeOk && cgCliOk,
      nodeExists: cgNodeOk,
      cliExists: cgCliOk,
      version: cgPkg?.version || ''
    },
    graphify: {
      ready: grExeOk,
      exeExists: grExeOk
    },
    fast: {
      ready: fastMcpExists && fastSessionExists,
      mcpExists: fastMcpExists,
      sessionExists: fastSessionExists,
      version: '0.3.4'
    },
    workspace: {
      ...ws,
      hasCodegraph,
      hasGraphify,
      graphifyStale
    },
    coexistence: {
      rehydrateHookEnabled,
      legacyPowertoolsActive,
      legacyFastActive,
      agyFast: {
        installed: Boolean(fastManifest),
        enabled: legacyFastActive,
        version: fastManifest?.version || ''
      },
      powertools: {
        installed: Boolean(ptManifest),
        enabled: legacyPowertoolsActive,
        version: ptInstall?.version || ptManifest?.version || '',
        pureAsciiNode: ptPureAsciiNode
      },
      legacy
    },
    settings: workflowSettings,
    workflowSettings
  };
}

function resolveAgyExe(env = process.env, home = homedir()) {
  const localAppData = env?.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const candidate = join(localAppData, 'agy', 'bin', 'agy.exe');
  return existsSync(candidate) ? candidate : 'agy.exe';
}

function runExec(cmd, args, cwd, timeoutMs = 90_000, env = process.env) {
  return new Promise(resolvePromise => {
    const childEnv = {
      ...env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      CODEGRAPH_TELEMETRY: '0'
    };
    execFile(cmd, args, { cwd, env: childEnv, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      const text = [stdout, stderr].filter(Boolean).join('\n').trim().slice(0, 8192);
      resolvePromise({
        ok: !err,
        exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        output: text || (err ? err.message : '(完成，无额外输出)')
      });
    });
  });
}

export async function runForgeAction({
  action: rawAction,
  workspace: rawWorkspace,
  pluginRoot = DEFAULT_PLUGIN_ROOT,
  env = process.env,
  home = homedir()
} = {}) {
  if (actionInFlight) {
    throw Object.assign(new Error('已有操作正在执行，请稍候'), { statusCode: 409 });
  }
  const action = String(rawAction || '').trim();
  const ws = resolveWorkspaceDir(rawWorkspace);
  const { cgNode, cgCliJs, graphifyExe } = getToolsPaths(env);

  actionInFlight = true;
  try {
    if (action === 'validate') {
      const res = await runExec(resolveAgyExe(env, home), ['plugin', 'validate', '--strict', pluginRoot], pluginRoot, 30_000, env);
      return { ...res, action, workspace: pluginRoot };
    }
    if (!ws.valid) {
      throw Object.assign(new Error('请先打开有效的本地项目工作区（或填写有效目录路径）'), { statusCode: 400 });
    }
    if (action === 'codegraph_init') {
      if (!existsSync(cgNode) || !existsSync(cgCliJs)) {
        throw Object.assign(new Error(`CodeGraph 未就绪: ${cgNode}`), { statusCode: 400 });
      }
      const res = await runExec(cgNode, [...CG_FLAGS, cgCliJs, 'init', '--local-only'], ws.path, 120_000, env);
      return { ...res, action, workspace: ws.path };
    }
    if (action === 'codegraph_sync') {
      if (!existsSync(cgNode) || !existsSync(cgCliJs)) {
        throw Object.assign(new Error(`CodeGraph 未就绪: ${cgNode}`), { statusCode: 400 });
      }
      const res = await runExec(cgNode, [...CG_FLAGS, cgCliJs, 'sync'], ws.path, 90_000, env);
      return { ...res, action, workspace: ws.path };
    }
    if (action === 'graphify_update') {
      if (!existsSync(graphifyExe)) {
        throw Object.assign(new Error(`Graphify 未就绪: ${graphifyExe}`), { statusCode: 400 });
      }
      const res = await runExec(graphifyExe, ['update', '.'], ws.path, 120_000, env);
      return { ...res, action, workspace: ws.path };
    }
    throw Object.assign(new Error(`不支持的操作: ${action}`), { statusCode: 400 });
  } finally {
    actionInFlight = false;
  }
}
