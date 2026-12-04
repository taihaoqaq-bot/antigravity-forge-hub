import { randomUUID, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PLUGIN_ROOT = resolve(__dirname, '..', '..');

const HOST = '127.0.0.1';
const PORT = (() => {
  const raw = String(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || '').trim();
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 0;
})();
const UI_TOKEN = String(process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '');

const TOOLS_ROOT = (process.env.AG_TOOLS_ROOT || 'C:\\Tools').trim().replace(/[\\/]+$/, '');
const CG_NODE = join(TOOLS_ROOT, 'codegraph', 'current', 'node.exe');
const CG_CLI_JS = join(TOOLS_ROOT, 'codegraph', 'current', 'lib', 'dist', 'bin', 'codegraph.js');
const CG_PKG_JSON = join(TOOLS_ROOT, 'codegraph', 'current', 'lib', 'package.json');
const CG_FLAGS = ['--liftoff-only', '--disable-warning=ExperimentalWarning', '--max-semi-space-size=16'];
const GRAPHIFY_EXE = join(TOOLS_ROOT, 'uv-tools', 'graphifyy', 'Scripts', 'graphify.exe');

const HOME = homedir();
const GEMINI_DIR = join(HOME, '.gemini');
const CONFIG_DIR = join(GEMINI_DIR, 'config');
const LOCAL_APP_DATA = process.env.LOCALAPPDATA || join(HOME, 'AppData', 'Local');
const DATA_DIR = String(process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR || '').trim()
  || join(GEMINI_DIR, 'antigravity', 'sidecar_data', 'ag-forge', 'forge-panel', 'data');
const SETTINGS_FILE = join(DATA_DIR, 'settings.json');

const DEFAULT_SETTINGS = Object.freeze({
  sessionProbeEnabled: true,
  compactThreshold: 65,
  workflowMode: 'balanced',
  strictSingleAgent1x: true
});
const VALID_WORKFLOW_MODES = new Set(['balanced', 'strict', 'light']);
const VALID_COMPACT_THRESHOLDS = new Set([60, 65, 70]);

let actionInFlight = false;

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!existsSync(filePath)) return fallback;
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function sanitizeSettings(raw) {
  const cur = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return cur;
  if (typeof raw.sessionProbeEnabled === 'boolean') cur.sessionProbeEnabled = raw.sessionProbeEnabled;
  if (VALID_COMPACT_THRESHOLDS.has(Number(raw.compactThreshold))) cur.compactThreshold = Number(raw.compactThreshold);
  if (VALID_WORKFLOW_MODES.has(raw.workflowMode)) cur.workflowMode = raw.workflowMode;
  if (typeof raw.strictSingleAgent1x === 'boolean') cur.strictSingleAgent1x = raw.strictSingleAgent1x;
  return cur;
}

function loadSettings() {
  return sanitizeSettings(readJsonSafe(SETTINGS_FILE, {}));
}

function saveSettings(patch) {
  const current = loadSettings();
  const next = { ...current };
  for (const [key, val] of Object.entries(patch || {})) {
    if (key === 'sessionProbeEnabled') {
      if (typeof val !== 'boolean') throw Object.assign(new Error('sessionProbeEnabled 必须为布尔值'), { statusCode: 400 });
      next.sessionProbeEnabled = val;
    } else if (key === 'compactThreshold') {
      const n = Number(val);
      if (!VALID_COMPACT_THRESHOLDS.has(n)) throw Object.assign(new Error('compactThreshold 必须为 60/65/70'), { statusCode: 400 });
      next.compactThreshold = n;
    } else if (key === 'workflowMode') {
      if (!VALID_WORKFLOW_MODES.has(val)) throw Object.assign(new Error('workflowMode 无效'), { statusCode: 400 });
      next.workflowMode = val;
    } else if (key === 'strictSingleAgent1x') {
      if (typeof val !== 'boolean') throw Object.assign(new Error('strictSingleAgent1x 必须为布尔值'), { statusCode: 400 });
      next.strictSingleAgent1x = val;
    } else {
      throw Object.assign(new Error(`不支持的设置项: ${key}`), { statusCode: 400 });
    }
  }
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = join(DATA_DIR, `settings.${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, SETTINGS_FILE);
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch {}
  }
  return next;
}

function readPreloadJs() {
  const candidates = [
    process.env.ANTIGRAVITY_APP_DATA_DIR && join(process.env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(GEMINI_DIR, 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) {
      try { return readFileSync(p, 'utf8'); } catch {}
    }
  }
  return '/* sidecar_sdk preload unavailable */\n';
}

function isAuthorized(req, url) {
  if (!UI_TOKEN) return true;
  const provided = String(req.headers['x-sidecar-token'] || url.searchParams.get('token') || '');
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(UI_TOKEN, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function readJsonBody(req, maxBytes = 4096) {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('请求体超过大小限制'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) { resolvePromise({}); return; }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('请求 JSON 必须是对象'), { statusCode: 400 }));
          return;
        }
        resolvePromise(parsed);
      } catch {
        reject(Object.assign(new Error('JSON 格式无效'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function resolveWorkspaceDir(rawInput) {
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

function inspectCustomPluginAgents() {
  const pluginsDir = join(CONFIG_DIR, 'plugins');
  const otherPluginsWithAgents = [];
  let totalCustomAgentsCount = 0;
  let agForgeAgentsCount = 0;

  const selfAgentsDir = join(PLUGIN_ROOT, 'agents');
  if (existsSync(selfAgentsDir)) {
    try {
      for (const f of readdirSync(selfAgentsDir, { withFileTypes: true })) {
        if (f.isFile() && f.name.toLowerCase().endsWith('.md')) agForgeAgentsCount += 1;
      }
    } catch {}
  }

  if (existsSync(pluginsDir)) {
    try {
      for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const agentsDir = join(pluginsDir, entry.name, 'agents');
        if (!existsSync(agentsDir)) continue;
        let cnt = 0;
        for (const f of readdirSync(agentsDir, { withFileTypes: true })) {
          if (f.isFile() && f.name.toLowerCase().endsWith('.md')) cnt += 1;
        }
        if (cnt > 0) {
          totalCustomAgentsCount += cnt;
          if (entry.name !== 'ag-forge') {
            otherPluginsWithAgents.push(`${entry.name}(${cnt})`);
          }
        }
      }
    } catch {}
  }

  return { agForgeAgentsCount, totalCustomAgentsCount, otherPluginsWithAgents };
}

function getStatus(workspaceRaw) {
  const manifest = readJsonSafe(join(PLUGIN_ROOT, 'plugin.json'), {});
  const cgPkg = readJsonSafe(CG_PKG_JSON, {});
  const cgNodeOk = existsSync(CG_NODE);
  const cgCliOk = existsSync(CG_CLI_JS);
  const grExeOk = existsSync(GRAPHIFY_EXE);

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

  const hooksCfg = readJsonSafe(join(CONFIG_DIR, 'hooks.json'), {});
  const rehydrateHookEnabled = Boolean(hooksCfg?.['post-compact-rehydrate']?.enabled);
  const quotaGuardRuleExists = existsSync(join(CONFIG_DIR, 'rules', 'quota-1x-guard.md'));
  const agentAudit = inspectCustomPluginAgents();

  const ptDir = join(CONFIG_DIR, 'plugins', 'agy-powertools');
  const ptInstall = readJsonSafe(join(ptDir, '.agy-install.json'), null);
  const ptSidecar = readJsonSafe(join(ptDir, 'sidecars', 'inspector', 'sidecar.json'), null);
  const ptCmd = String(ptSidecar?.command || '');
  const ptPureAsciiNode = Boolean(ptCmd && !/[^\x20-\x7e]/.test(ptCmd) && /node\.exe$/i.test(ptCmd));

  const legacy = {
    hasVersionDll: existsSync(join(LOCAL_APP_DATA, 'Programs', 'antigravity', 'version.dll')),
    hasAppAsarBak: existsSync(join(LOCAL_APP_DATA, 'Programs', 'antigravity', 'resources', 'app.asar.bak')),
    maintDirExists: existsSync(join(LOCAL_APP_DATA, 'Antigravity-maintenance')),
    desktopBatExists: existsSync(join(HOME, 'Desktop', 'Antigravity汉化维护.bat'))
  };

  return {
    version: manifest.version || '1.3.0',
    toolsRoot: TOOLS_ROOT,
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
    workspace: {
      ...ws,
      hasCodegraph,
      hasGraphify,
      graphifyStale
    },
    coexistence: {
      agForgeAgentsCount: agentAudit.agForgeAgentsCount,
      customAgentsCount: agentAudit.totalCustomAgentsCount,
      otherPluginsWithAgents: agentAudit.otherPluginsWithAgents,
      quotaGuardRuleExists,
      rehydrateHookEnabled,
      powertools: {
        installed: existsSync(join(ptDir, 'plugin.json')),
        version: ptInstall?.version || '',
        pureAsciiNode: ptPureAsciiNode
      },
      legacy
    },
    settings: loadSettings()
  };
}

function resolveAgyExe() {
  const candidate = join(LOCAL_APP_DATA, 'agy', 'bin', 'agy.exe');
  return existsSync(candidate) ? candidate : 'agy.exe';
}

function runExec(cmd, args, cwd, timeoutMs = 90_000) {
  return new Promise(resolvePromise => {
    const env = {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      CODEGRAPH_TELEMETRY: '0'
    };
    execFile(cmd, args, { cwd, env, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      const text = [stdout, stderr].filter(Boolean).join('\n').trim().slice(0, 8192);
      resolvePromise({
        ok: !err,
        exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        output: text || (err ? err.message : '(完成，无额外输出)')
      });
    });
  });
}

async function handleAction(body) {
  if (actionInFlight) {
    throw Object.assign(new Error('已有操作正在执行，请稍候'), { statusCode: 409 });
  }
  const action = String(body?.action || '').trim();
  const ws = resolveWorkspaceDir(body?.workspace);
  actionInFlight = true;
  try {
    if (action === 'validate') {
      return await runExec(resolveAgyExe(), ['plugin', 'validate', '--strict', PLUGIN_ROOT], PLUGIN_ROOT, 30_000);
    }
    if (!ws.valid) {
      throw Object.assign(new Error('请先打开有效的本地项目工作区（或填写有效目录路径）'), { statusCode: 400 });
    }
    if (action === 'codegraph_init') {
      if (!existsSync(CG_NODE) || !existsSync(CG_CLI_JS)) {
        throw Object.assign(new Error(`CodeGraph 未就绪: ${CG_NODE}`), { statusCode: 400 });
      }
      return await runExec(CG_NODE, [...CG_FLAGS, CG_CLI_JS, 'init', '--local-only'], ws.path, 120_000);
    }
    if (action === 'codegraph_sync') {
      if (!existsSync(CG_NODE) || !existsSync(CG_CLI_JS)) {
        throw Object.assign(new Error(`CodeGraph 未就绪: ${CG_NODE}`), { statusCode: 400 });
      }
      return await runExec(CG_NODE, [...CG_FLAGS, CG_CLI_JS, 'sync'], ws.path, 90_000);
    }
    if (action === 'graphify_update') {
      if (!existsSync(GRAPHIFY_EXE)) {
        throw Object.assign(new Error(`Graphify 未就绪: ${GRAPHIFY_EXE}`), { statusCode: 400 });
      }
      return await runExec(GRAPHIFY_EXE, ['update', '.'], ws.path, 120_000);
    }
    throw Object.assign(new Error(`不支持的操作: ${action}`), { statusCode: 400 });
  } finally {
    actionInFlight = false;
  }
}

function renderHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>AG Forge</title>
<script src="/preload.js"></script>
<style>
  :root {
    --bg: var(--background, #0f1117);
    --fg: var(--foreground, #e5e7eb);
    --card-bg: var(--card, rgba(255, 255, 255, 0.04));
    --bd: var(--border, rgba(255, 255, 255, 0.11));
    --muted-bg: var(--muted, rgba(255, 255, 255, 0.06));
    --muted-fg: var(--muted-foreground, #9ca3af);
    --accent: var(--primary, #38bdf8);
    --accent-fg: var(--primary-foreground, #090d16);
    --ok: #22c55e;
    --warn: #f59e0b;
    --err: #ef4444;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 12px;
    background: var(--bg);
    color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
    font-size: 13px;
    line-height: 1.45;
  }
  .hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--bd);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .brand-title { font-weight: 600; font-size: 14px; white-space: nowrap; }
  .pill {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 11px;
    border: 1px solid var(--bd);
    background: var(--muted-bg);
    color: var(--muted-fg);
    white-space: nowrap;
  }
  .pill.ok { color: #4ade80; border-color: rgba(34, 197, 94, 0.35); background: rgba(34, 197, 94, 0.1); }
  .pill.warn { color: #fbbf24; border-color: rgba(245, 158, 11, 0.35); background: rgba(245, 158, 11, 0.1); }
  .pill.err { color: #f87171; border-color: rgba(239, 68, 68, 0.35); background: rgba(239, 68, 68, 0.1); }
  .tabs {
    display: flex;
    gap: 4px;
    margin: 10px 0;
    padding: 3px;
    border-radius: 8px;
    background: var(--muted-bg);
  }
  .tab {
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--muted-fg);
    padding: 6px 8px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }
  .tab.active {
    background: var(--card-bg);
    color: var(--fg);
    box-shadow: inset 0 0 0 1px var(--bd);
  }
  .panel { display: none; flex-direction: column; gap: 10px; }
  .panel.active { display: flex; }
  .card {
    border: 1px solid var(--bd);
    border-radius: 8px;
    background: var(--card-bg);
    padding: 10px 12px;
  }
  .card-title {
    font-size: 12px;
    font-weight: 600;
    margin: 0 0 8px 0;
    color: var(--fg);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 0;
    border-top: 1px solid rgba(128, 128, 128, 0.12);
  }
  .row:first-of-type { border-top: 0; padding-top: 0; }
  .row:last-of-type { padding-bottom: 0; }
  .row-label { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .row-desc { font-size: 11px; color: var(--muted-fg); }
  .mono {
    font-family: Consolas, "Cascadia Mono", monospace;
    font-size: 11px;
    word-break: break-all;
    color: var(--muted-fg);
  }
  .btn-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    margin-top: 8px;
  }
  button.btn {
    border: 1px solid var(--bd);
    background: var(--muted-bg);
    color: var(--fg);
    padding: 6px 10px;
    border-radius: 6px;
    font-size: 12px;
    cursor: pointer;
    text-align: center;
  }
  button.btn:hover:not(:disabled) { border-color: var(--accent); }
  button.btn.primary {
    background: var(--accent);
    color: var(--accent-fg);
    border-color: transparent;
    font-weight: 600;
  }
  button.btn:disabled { opacity: 0.5; cursor: not-allowed; }
  select, input[type="text"] {
    background: var(--bg);
    color: var(--fg);
    border: 1px solid var(--bd);
    border-radius: 6px;
    padding: 4px 8px;
    font-size: 12px;
  }
  .ws-input { width: 100%; margin-top: 4px; }
  input[type="checkbox"].switch {
    appearance: none;
    width: 34px;
    height: 19px;
    border-radius: 999px;
    background: rgba(128, 128, 128, 0.35);
    position: relative;
    cursor: pointer;
    flex-shrink: 0;
  }
  input[type="checkbox"].switch::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.15s ease;
  }
  input[type="checkbox"].switch:checked { background: var(--accent); }
  input[type="checkbox"].switch:checked::after { transform: translateX(15px); }
  pre.log {
    margin: 8px 0 0 0;
    padding: 8px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.35);
    border: 1px solid var(--bd);
    font-family: Consolas, monospace;
    font-size: 11px;
    max-height: 180px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .toast { font-size: 11px; color: var(--muted-fg); min-height: 16px; margin-top: 6px; }
</style>
</head>
<body>
  <div class="hdr">
    <div class="brand">
      <svg width="20" height="20" viewBox="0 0 256 256" aria-hidden="true">
        <rect x="8" y="8" width="240" height="240" rx="52" fill="#0F172A" stroke="#38BDF8" stroke-width="10"/>
        <polygon points="128,48 196,88 196,168 128,208 60,168 60,88" fill="none" stroke="#6366F1" stroke-width="12"/>
        <circle cx="128" cy="128" r="22" fill="#38BDF8"/>
      </svg>
      <span class="brand-title">AG Forge</span>
      <span id="badge-ver" class="pill">v1.3.0</span>
      <span id="badge-1x" class="pill ok">1x 防倍率</span>
    </div>
    <button id="btn-refresh" class="btn" type="button">刷新</button>
  </div>

  <div class="tabs" role="tablist">
    <button class="tab active" data-tab="overview" type="button">总览与图谱</button>
    <button class="tab" data-tab="settings" type="button">模式与设置</button>
    <button class="tab" data-tab="health" type="button">共存与体检</button>
  </div>

  <section id="tab-overview" class="panel active">
    <div class="card">
      <div class="card-title"><span>工具链与 MCP 状态</span><span id="tools-root" class="mono"></span></div>
      <div class="row">
        <div class="row-label"><span>CodeGraph 实时代码图谱</span><span class="row-desc" id="cg-desc">检测中...</span></div>
        <span id="cg-pill" class="pill">...</span>
      </div>
      <div class="row">
        <div class="row-label"><span>Graphify 跨模态文档 CLI</span><span class="row-desc">0 常驻 MCP 税，按需索引 Docs/SQL/PDF</span></div>
        <span id="gr-pill" class="pill">...</span>
      </div>
    </div>

    <div class="card">
      <div class="card-title"><span>当前工作区图谱操作</span><span id="ws-badge" class="pill">未绑定</span></div>
      <input id="ws-input" class="ws-input" type="text" placeholder="自动感知当前项目路径，或手动输入本地工作区目录" />
      <div class="row" style="margin-top:8px;">
        <div class="row-label"><span>CodeGraph 索引（.codegraph）</span></div>
        <span id="ws-cg-pill" class="pill">-</span>
      </div>
      <div class="row">
        <div class="row-label"><span>Graphify 图谱（graphify-out）</span></div>
        <span id="ws-gr-pill" class="pill">-</span>
      </div>
      <div class="btn-grid">
        <button class="btn primary" data-action="codegraph_init" type="button">初始化 CodeGraph</button>
        <button class="btn" data-action="codegraph_sync" type="button">同步 CodeGraph</button>
        <button class="btn" data-action="graphify_update" type="button">更新 Graphify ($0)</button>
        <button class="btn" data-action="validate" type="button">严格校验插件</button>
      </div>
      <pre id="action-log" class="log" style="display:none;"></pre>
    </div>
  </section>

  <section id="tab-settings" class="panel">
    <div class="card">
      <div class="card-title"><span>工作流与 1x 防倍率偏好</span></div>
      <div class="row">
        <div class="row-label">
          <span>启用 SessionStart 启动探针</span>
          <span class="row-desc">异常时在会话首轮精简提示，健康时零注入</span>
        </div>
        <input id="set-probe" class="switch" type="checkbox" />
      </div>
      <div class="row">
        <div class="row-label">
          <span>强制 1x 单代理自检护栏</span>
          <span class="row-desc">五轴对抗审查在主 Agent 完成，避免触发 4x 倍率</span>
        </div>
        <input id="set-1x" class="switch" type="checkbox" />
      </div>
      <div class="row">
        <div class="row-label">
          <span>建议 /compact 触发阈值</span>
          <span class="row-desc">配合顶栏上下文监测与压缩后自动复水</span>
        </div>
        <select id="set-compact">
          <option value="60">60%</option>
          <option value="65">65%</option>
          <option value="70">70%</option>
        </select>
      </div>
      <div class="row">
        <div class="row-label">
          <span>默认研发模式</span>
          <span class="row-desc">控制五阶段工作流严格度</span>
        </div>
        <select id="set-mode">
          <option value="balanced">标准五阶段</option>
          <option value="strict">严格影响面门禁</option>
          <option value="light">轻量仅查图谱</option>
        </select>
      </div>
      <div id="settings-toast" class="toast"></div>
    </div>
  </section>

  <section id="tab-health" class="panel">
    <div class="card">
      <div class="card-title"><span>双原生插件共存体检</span></div>
      <div class="row">
        <div class="row-label"><span>AG Forge 自定义代理</span><span id="chk-agents-desc" class="row-desc">保持 0 个可守住 1x 标准额度</span></div>
        <span id="chk-agents" class="pill">-</span>
      </div>
      <div class="row">
        <div class="row-label"><span>全局 1x 防倍率规则</span><span class="row-desc">rules/quota-1x-guard.md</span></div>
        <span id="chk-rule" class="pill">-</span>
      </div>
      <div class="row">
        <div class="row-label"><span>压缩自动复水钩子</span><span class="row-desc">hooks.json (post-compact-rehydrate)</span></div>
        <span id="chk-rehydrate" class="pill">-</span>
      </div>
      <div class="row">
        <div class="row-label"><span>Agy Powertools 共存状态</span><span id="chk-pt-desc" class="row-desc">检测中...</span></div>
        <span id="chk-pt" class="pill">-</span>
      </div>
      <div class="row">
        <div class="row-label"><span>旧版 app.asar / version.dll 残留</span><span id="chk-legacy-desc" class="row-desc">检测中...</span></div>
        <span id="chk-legacy" class="pill">-</span>
      </div>
    </div>
  </section>

<script>
(() => {
  const qs = new URLSearchParams(location.search);
  const urlToken = qs.get('token') || '';
  let activeWorkspace = '';

  async function apiFetch(url, opts = {}) {
    if (window.sidecar && typeof window.sidecar.fetch === 'function') {
      return window.sidecar.fetch(url, opts);
    }
    const headers = new Headers(opts.headers || {});
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (urlToken) headers.set('X-Sidecar-Token', urlToken);
    return fetch(url, { ...opts, headers });
  }

  function setPill(el, text, cls = '') {
    el.textContent = text;
    el.className = 'pill' + (cls ? ' ' + cls : '');
  }

  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  async function refresh() {
    const manual = document.getElementById('ws-input').value.trim();
    const targetWs = manual || activeWorkspace;
    const u = '/api/status' + (targetWs ? '?workspace=' + encodeURIComponent(targetWs) : '');
    const res = await apiFetch(u);
    if (!res.ok) return;
    const d = await res.json();

    document.getElementById('badge-ver').textContent = 'v' + (d.version || '1.3.0');
    document.getElementById('tools-root').textContent = d.toolsRoot || '';

    setPill(document.getElementById('cg-pill'), d.codegraph.ready ? '已就绪' : '缺失', d.codegraph.ready ? 'ok' : 'err');
    document.getElementById('cg-desc').textContent = (d.codegraph.version ? 'v' + d.codegraph.version + ' · ' : '') + '遥测已关闭 (codegraph_explore)';
    setPill(document.getElementById('gr-pill'), d.graphify.ready ? '已就绪' : '缺失', d.graphify.ready ? 'ok' : 'err');

    const wsInput = document.getElementById('ws-input');
    if (!manual && d.workspace.path) wsInput.value = d.workspace.path;
    setPill(document.getElementById('ws-badge'), d.workspace.valid ? '已识别' : '未就绪', d.workspace.valid ? 'ok' : 'warn');
    setPill(document.getElementById('ws-cg-pill'), d.workspace.valid ? (d.workspace.hasCodegraph ? '已索引' : '未初始化') : '-', d.workspace.hasCodegraph ? 'ok' : (d.workspace.valid ? 'warn' : ''));
    setPill(document.getElementById('ws-gr-pill'), d.workspace.valid ? (d.workspace.hasGraphify ? (d.workspace.graphifyStale ? '需增量更新' : '最新') : '无图谱') : '-', d.workspace.hasGraphify ? (d.workspace.graphifyStale ? 'warn' : 'ok') : '');

    const s = d.settings || {};
    document.getElementById('set-probe').checked = Boolean(s.sessionProbeEnabled);
    document.getElementById('set-1x').checked = Boolean(s.strictSingleAgent1x);
    document.getElementById('set-compact').value = String(s.compactThreshold || 65);
    document.getElementById('set-mode').value = s.workflowMode || 'balanced';

    const cx = d.coexistence || {};
    const agAgents = cx.agForgeAgentsCount ?? 0;
    const otherAgents = Array.isArray(cx.otherPluginsWithAgents) ? cx.otherPluginsWithAgents : [];
    setPill(document.getElementById('chk-agents'), agAgents === 0 ? '0 个 (1x)' : (agAgents + ' 个'), agAgents === 0 ? 'ok' : 'warn');
    document.getElementById('chk-agents-desc').textContent = otherAgents.length
      ? ('其他已启用插件含自定义代理: ' + otherAgents.join(', ') + '（不触发调用则仍为 1x）')
      : '全部已装插件均无自定义代理，严格 1x 安全';
    setPill(document.getElementById('chk-rule'), cx.quotaGuardRuleExists ? '已生效' : '未启用', cx.quotaGuardRuleExists ? 'ok' : 'warn');
    setPill(document.getElementById('chk-rehydrate'), cx.rehydrateHookEnabled ? '已保留' : '未检测到', cx.rehydrateHookEnabled ? 'ok' : 'warn');

    const pt = cx.powertools || {};
    setPill(document.getElementById('chk-pt'), pt.installed ? ('v' + (pt.version || '?')) : '未安装', pt.installed ? (pt.pureAsciiNode ? 'ok' : 'warn') : '');
    document.getElementById('chk-pt-desc').textContent = pt.installed
      ? (pt.pureAsciiNode ? '纯 ASCII Node 已适配，可安全双开' : 'Sidecar Node 路径建议检查')
      : '未安装 Agy Powertools';

    const lg = cx.legacy || {};
    const hasConflict = lg.hasVersionDll || lg.hasAppAsarBak;
    setPill(document.getElementById('chk-legacy'), hasConflict ? '待切换清理' : '已切换干净', hasConflict ? 'warn' : 'ok');
    document.getElementById('chk-legacy-desc').textContent = hasConflict
      ? '检测到旧版补丁/version.dll，建议按提示运行切换脚本还原原版'
      : '无旧版补丁干扰，当前为纯原生双插件运行状态';
  }

  async function savePatch(patch) {
    const toast = document.getElementById('settings-toast');
    toast.textContent = '保存中...';
    const res = await apiFetch('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
    if (res.ok) {
      toast.textContent = '已保存（本地即时生效）';
    } else {
      const err = await res.json().catch(() => ({}));
      toast.textContent = '保存失败: ' + (err.error || res.status);
    }
  }

  document.getElementById('set-probe').addEventListener('change', e => savePatch({ sessionProbeEnabled: e.target.checked }));
  document.getElementById('set-1x').addEventListener('change', e => savePatch({ strictSingleAgent1x: e.target.checked }));
  document.getElementById('set-compact').addEventListener('change', e => savePatch({ compactThreshold: Number(e.target.value) }));
  document.getElementById('set-mode').addEventListener('change', e => savePatch({ workflowMode: e.target.value }));
  document.getElementById('btn-refresh').addEventListener('click', () => { void refresh(); });

  document.querySelectorAll('button[data-action]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const logEl = document.getElementById('action-log');
      logEl.style.display = 'block';
      logEl.textContent = '正在执行: ' + btn.textContent + ' ...';
      document.querySelectorAll('button[data-action]').forEach(b => { b.disabled = true; });
      try {
        const ws = document.getElementById('ws-input').value.trim() || activeWorkspace;
        const res = await apiFetch('/api/action', {
          method: 'POST',
          body: JSON.stringify({ action: btn.dataset.action, workspace: ws })
        });
        const out = await res.json().catch(() => ({ error: '响应解析失败' }));
        logEl.textContent = out.output || out.error || JSON.stringify(out);
        await refresh();
      } finally {
        document.querySelectorAll('button[data-action]').forEach(b => { b.disabled = false; });
      }
    });
  });

  if (window.sidecar && typeof window.sidecar.getWorkspaceUris === 'function') {
    void window.sidecar.getWorkspaceUris().then(uris => {
      if (Array.isArray(uris) && uris[0]) activeWorkspace = uris[0];
      void refresh();
    });
    if (typeof window.sidecar.onWorkspaceChange === 'function') {
      window.sidecar.onWorkspaceChange(uris => {
        activeWorkspace = Array.isArray(uris) && uris[0] ? uris[0] : '';
        document.getElementById('ws-input').value = '';
        void refresh();
      });
    }
  } else {
    void refresh();
  }
})();
</script>
</body>
</html>`;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${HOST}:${server.address()?.port || PORT || 80}`);
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderHtml());
      return;
    }
    if (req.method === 'GET' && url.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(readPreloadJs());
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    if (!isAuthorized(req, url)) {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      sendJson(res, 200, getStatus(url.searchParams.get('workspace') || ''));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, settings: saveSettings(body) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/action') {
      const body = await readJsonBody(req);
      const result = await handleAction(body);
      sendJson(res, 200, result);
      return;
    }
    sendJson(res, 404, { error: 'unknown endpoint' });
  } catch (err) {
    sendJson(res, err?.statusCode || 500, { error: err?.message || 'internal error' });
  }
});

server.listen(PORT, HOST, () => {
  const addr = server.address();
  console.log(`[ag-forge-panel] listening on http://${HOST}:${addr.port}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
