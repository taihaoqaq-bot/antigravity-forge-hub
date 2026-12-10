import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getLocalePack, SUPPORTED_LANGUAGES } from './locales/index.mjs';
import { toZhTw } from './zh-tw.mjs';

function findPreloadJs(env) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const path of candidates) {
    if (existsSync(path)) {
      try { return readFileSync(path, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(Object.assign(new Error('请求体过大'), { statusCode: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); }
      catch { reject(Object.assign(new Error('请求格式无效'), { statusCode: 400 })); }
    });
    req.on('error', reject);
  });
}

function buildLocalizedCopy() {
  const zh = {
    brand: 'AG Forge',
    legacyTitle: '检测到旧版 Agy Powertools 仍在启用',
    legacyDesc: '为避免重复注入冲突，AG Forge 已自动让出输入框与侧栏原生接管权。请前往「自定义 → 插件 → Agy Powertools」关闭或卸载，AG Forge 将在 3 秒内自动无缝接管。',
    upgradeTitle: '需要重启 Antigravity 以启用 AG Forge 原生工作台',
    upgradeDesc: '当前客户端未开启本地调试端口。后台已尝试修复快捷方式，点击下方按钮可带调试端口重启，或从桌面 Antigravity (AG Forge) 快捷方式冷启动。',
    compatTitlePrefix: '检测到 Antigravity ',
    compatTitleSuffix: ' 与当前插件暂不兼容',
    compatTitleFallback: '检测到 Antigravity 升级导致原生工作台暂不兼容',
    compatDesc: '客户端升级后部分原生界面组件发生变化，左侧栏 AG Forge 入口暂时无法挂载。可在此处检查更新或前往发布页下载适配版本。',
    activeTitle: 'AG Forge 运行正常',
    activeDesc: '原生工作台、概览额度与价格看板、速率弹窗推理强度拉伸条、插件与技能管理、澎湃 OS 4 状态荧光、累计 Token 与免 TUN 代理均已就绪。完整设置请点击左侧栏「AG Forge」。',
    disabledTitle: 'AG Forge 原生增强当前已暂停',
    disabledDesc: '可在左侧栏「AG Forge → 设置」中重新开启总开关。',
    sshTitle: '当前处于 SSH 远端模式',
    sshDesc: '远端主机无本地桌面调试接口。请在本地桌面端启用 AG Forge，开启本地客户端后即可增强并同步远端会话统计。',
    fullHint: '完整工作台（概览 / 图谱 / 速率强度滑块 / 插件与技能 / 澎湃荧光 / 免 TUN）：点击左侧栏 AG Forge',
    relaunch: '立即重启启用',
    relaunchProxy: '带代理重启启用',
    proxyPendingDesc: '已开启免 TUN 本地代理但当前窗口尚未生效，点击下方按钮可带完整代理参数重启 Antigravity。',
    relaunching: '正在重启 Antigravity…',
    relaunchSent: '已触发后台重启，正在关闭并重新打开 Antigravity，请稍候…',
    relaunchTimeout: '等待重启超时，请完全退出 Antigravity（含系统托盘）后从桌面快捷方式重新打开，或在终端运行下方命令。',
    relaunchBlocked: '自动重启被系统或安全软件拦截，请完全退出后手动重开，或运行下方命令。',
    relaunchFailed: '自动重启失败，请手动重开客户端或运行下方命令。',
    macAutoRelaunchTitle: '冷启动自动重启启用（macOS）',
    macAutoRelaunchDesc: '无调试端口冷启动时自动带参数重启一次以启用插件。',
    copyCmd: '复制启动命令',
    copiedCmd: '已复制命令',
    copyDiag: '复制诊断信息',
    copiedDiag: '已复制诊断信息',
    checkUpdate: '检查新版发布',
    checkingUpdate: '正在检查发布…',
    installUpdatePrefix: '安装 v',
    installUpdateFallback: '安装新版',
    updating: '正在更新…',
    openDownload: '打开 GitHub Releases',
    upToDate: '已是最新版本',
    upToDateCompat: '当前已是最新版本，请前往发布页关注适配动态。',
    availablePrefix: '发现 GitHub 新版 v',
    availableSuffix: '，请点击右侧链接前往发布页查看或升级。',
    checkFailed: '检查更新失败，请检查网络连接或稍后重试。',
    rateLimited: '检查次数过多，请稍后重试。',
    noRelease: '暂未检测到可用正式版本。',
    engineSection: '引擎与宿主状态',
    pillNative: '原生工作台',
    pillProxy: '免 TUN 代理',
    pillCg: 'CodeGraph',
    pillGf: 'Graphify',
    pillRehydrate: '压缩复水',
    stOk: '正常',
    stReady: '就绪',
    stYielded: '让路等待',
    stPending: '待重启',
    stOff: '未启用',
    stMissing: '未就绪',
    wsSection: '当前工作区图谱快捷操作',
    wsPlaceholder: '自动识别工作区目录，或输入本地项目路径',
    btnInit: '初始化 CodeGraph',
    btnSync: '同步 CodeGraph',
    btnGraphify: '更新 Graphify ($0)',
    btnValidate: '严格校验插件',
    runningPrefix: '正在执行: ',
    progress: {
      preparing: '正在准备…',
      downloading: '正在下载…',
      verifying: '正在校验 SHA-256…',
      installing: '正在安装…',
      completed: '完成',
      'rolled-back': '已回滚至旧版本。',
      failed: '当前不支持 Sidecar 内覆盖安装，请前往 GitHub Releases。'
    }
  };
  const tw = {};
  for (const [k, v] of Object.entries(zh)) {
    if (typeof v === 'string') tw[k] = toZhTw(v);
    else if (v && typeof v === 'object') {
      tw[k] = Object.fromEntries(Object.entries(v).map(([sk, sv]) => [sk, toZhTw(sv)]));
    }
  }
  const en = {
    brand: 'AG Forge',
    legacyTitle: 'Legacy Agy Powertools is still enabled',
    legacyDesc: 'AG Forge yielded composer/sidebar injection to avoid conflicts. Disable or uninstall Agy Powertools in Customizations → Plugins and AG Forge will take over automatically within 3s.',
    upgradeTitle: 'Restart Antigravity to enable AG Forge native workbench',
    upgradeDesc: 'Local debug port is not active yet. Click below to relaunch with debugging enabled, or launch via Desktop Antigravity (AG Forge).',
    compatTitlePrefix: 'Detected Antigravity ',
    compatTitleSuffix: ' compatibility change',
    compatTitleFallback: 'Client update requires binding update',
    compatDesc: 'Some native bindings changed after update. Check releases below for a compatible build.',
    activeTitle: 'AG Forge is active',
    activeDesc: 'Native workbench, unified quota & pricing overview, speed-popover effort slider, plugins & skills manager, HyperOS 4 aura, session tokens, and no-TUN proxy are active. Open "AG Forge" in the left sidebar for full controls.',
    disabledTitle: 'AG Forge native UI is paused',
    disabledDesc: 'Re-enable the master toggle under AG Forge → Settings.',
    sshTitle: 'SSH Remote window',
    sshDesc: 'No local desktop debugging interface on remote host. Run AG Forge on your local desktop to enhance SSH windows.',
    fullHint: 'Full workbench (Overview / Forge & Graph / Effort Slider / Plugins & Skills / HyperOS Aura / No-TUN): click AG Forge in left sidebar',
    relaunch: 'Relaunch now',
    relaunchProxy: 'Relaunch with proxy',
    proxyPendingDesc: 'No-TUN proxy is configured but not active in this window yet. Relaunch to apply.',
    relaunching: 'Relaunching Antigravity…',
    relaunchSent: 'Relaunch triggered; waiting for Antigravity to reopen…',
    relaunchTimeout: 'Relaunch timed out. Quit Antigravity completely and reopen from shortcut or terminal.',
    relaunchBlocked: 'Automatic relaunch was blocked. Quit completely and reopen manually.',
    relaunchFailed: 'Automatic relaunch failed. Reopen manually or use the command below.',
    macAutoRelaunchTitle: 'Auto-relaunch on cold start (macOS)',
    macAutoRelaunchDesc: 'Automatically relaunch once with the debug flag on cold start.',
    copyCmd: 'Copy launch command',
    copiedCmd: 'Copied',
    copyDiag: 'Copy diagnostics',
    copiedDiag: 'Copied',
    checkUpdate: 'Check releases',
    checkingUpdate: 'Checking releases…',
    installUpdatePrefix: 'Open v',
    installUpdateFallback: 'View release',
    updating: 'Working…',
    openDownload: 'Open GitHub Releases',
    upToDate: 'Up to date',
    upToDateCompat: 'Already on the latest release.',
    availablePrefix: 'New release v',
    availableSuffix: ' is available on GitHub.',
    checkFailed: 'Update check failed. Check network and retry.',
    rateLimited: 'Too many checks. Please retry shortly.',
    noRelease: 'No release found.',
    engineSection: 'Engine & Host Status',
    pillNative: 'Workbench',
    pillProxy: 'No-TUN Proxy',
    pillCg: 'CodeGraph',
    pillGf: 'Graphify',
    pillRehydrate: 'Rehydrate Hook',
    stOk: 'Active',
    stReady: 'Ready',
    stYielded: 'Yielded',
    stPending: 'Pending',
    stOff: 'Off',
    stMissing: 'Not ready',
    wsSection: 'Workspace Graph Quick Actions',
    wsPlaceholder: 'Auto-detected project path or enter workspace folder',
    btnInit: 'Init CodeGraph',
    btnSync: 'Sync CodeGraph',
    btnGraphify: 'Update Graphify ($0)',
    btnValidate: 'Strict Validate',
    runningPrefix: 'Running: ',
    progress: {
      preparing: 'Preparing…',
      downloading: 'Downloading…',
      verifying: 'Verifying SHA-256…',
      installing: 'Installing…',
      completed: 'Completed',
      'rolled-back': 'Rolled back.',
      failed: 'Please upgrade via GitHub Releases.'
    }
  };
  return { 'zh-CN': zh, 'zh-TW': tw, en };
}

export function renderAuxPaneHtml({ version = '2.3.6', language = 'zh-CN' } = {}) {
  const initialLang = SUPPORTED_LANGUAGES.includes(language) ? language : 'zh-CN';
  const copyMap = buildLocalizedCopy();
  const safeCopyJson = JSON.stringify(copyMap).replace(/</g, '\\u003c');
  const safeVerJson = JSON.stringify(String(version || '2.3.6')).replace(/</g, '\\u003c');
  const safeLangJson = JSON.stringify(initialLang).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="${initialLang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>AG Forge</title>
  <script src="/preload.js"></script>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body {
      margin: 0;
      padding: 12px;
      background: var(--background, #fafafa);
      color: var(--foreground, #1f2328);
      font: 12.5px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .stack { display: flex; flex-direction: column; gap: 10px; }
    .card {
      border: 1px solid var(--border, rgba(127, 127, 127, 0.22));
      background: var(--card, rgba(127, 127, 127, 0.05));
      border-radius: 12px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .brand-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .brand-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .brand-title { font-size: 13.5px; font-weight: 600; letter-spacing: -0.01em; }
    .ver-pill {
      padding: 1px 7px;
      border-radius: 9999px;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      background: rgba(99, 102, 241, 0.14);
      border: 1px solid rgba(99, 102, 241, 0.28);
      color: var(--foreground, #1f2328);
    }
    .dot {
      width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; flex: none;
    }
    .dot[data-healthy="true"] { background: #16a34a; box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.18); }
    .dot[data-state="incompatible"] { background: #dc2626; }
    h1 { margin: 0; font-size: 13.5px; font-weight: 600; line-height: 1.4; }
    p { margin: 0; font-size: 12px; color: var(--muted-foreground, #667085); line-height: 1.5; }
    .amber-box {
      border: 1px solid rgba(245, 158, 11, 0.45);
      background: rgba(245, 158, 11, 0.1);
      border-radius: 10px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .amber-box strong { font-size: 12.5px; color: var(--foreground, #1f2328); }
    .amber-box span { font-size: 11.5px; color: var(--muted-foreground, #667085); line-height: 1.45; }
    .sec-title { font-size: 11.5px; font-weight: 600; color: var(--muted-foreground, #667085); }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .pill {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 3px 8px; border-radius: 9999px; font-size: 11.5px;
      border: 1px solid var(--border, rgba(127, 127, 127, 0.22));
      background: var(--secondary, rgba(127, 127, 127, 0.08));
    }
    .pill i { width: 6px; height: 6px; border-radius: 50%; background: #94a3b8; display: block; }
    .pill[data-tone="ok"] i { background: #16a34a; }
    .pill[data-tone="warn"] i { background: #f59e0b; }
    .pill[data-tone="error"] i { background: #dc2626; }
    .ws-input {
      width: 100%; height: 30px; padding: 0 9px; border-radius: 8px;
      border: 1px solid var(--border, rgba(127, 127, 127, 0.28));
      background: var(--background, #fff); color: var(--foreground, #111);
      font: 11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    button, a.btn {
      appearance: none; border: 0; border-radius: 8px; padding: 6px 10px;
      font: inherit; font-size: 11.5px; font-weight: 500; cursor: pointer;
      text-decoration: none; display: inline-flex; align-items: center; justify-content: center;
      background: var(--primary, #4f46e5); color: var(--primary-foreground, #ffffff);
      transition: opacity 120ms ease;
    }
    button:hover:not(:disabled), a.btn:hover { opacity: 0.9; }
    button:disabled { opacity: 0.55; cursor: default; }
    button.secondary, a.btn.secondary {
      background: var(--secondary, rgba(127, 127, 127, 0.14));
      color: var(--foreground, #1f2328);
    }
    .cmd-box {
      font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      padding: 8px 10px; border-radius: 8px;
      background: var(--secondary, rgba(127, 127, 127, 0.1));
      color: var(--foreground, #1f2328); word-break: break-all; user-select: all;
      max-height: 160px; overflow: auto; white-space: pre-wrap;
    }
    .meta { font-size: 11px; color: var(--muted-foreground, #667085); line-height: 1.45; }
    .toggle-row {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
      padding: 8px 10px; border-radius: 8px;
      background: var(--secondary, rgba(127, 127, 127, 0.08));
      border: 1px solid var(--border, rgba(127, 127, 127, 0.16));
    }
    .toggle-row-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .toggle-row-title { font-size: 11.5px; font-weight: 600; }
    .toggle-row-desc { font-size: 11px; color: var(--muted-foreground, #667085); }
    .hint-bar {
      padding: 8px 10px; border-radius: 8px; font-size: 11.5px;
      background: rgba(99, 102, 241, 0.09);
      border: 1px solid rgba(99, 102, 241, 0.24);
      color: var(--foreground, #1f2328);
    }
  </style>
</head>
<body>
  <main class="stack">
    <section class="card" id="root">
      <div class="brand-head">
        <div class="brand-left">
          <svg width="18" height="18" viewBox="0 0 256 256" aria-hidden="true">
            <polygon points="128,28 214,78 214,178 128,228 42,178 42,78" fill="none" stroke="#6366F1" stroke-width="20" stroke-linejoin="round"/>
            <polygon points="128,72 174,98 174,158 128,184 82,158 82,98" fill="none" stroke="#22D3EE" stroke-width="14" stroke-linejoin="round"/>
            <circle cx="128" cy="128" r="22" fill="#22F59E"/>
          </svg>
          <span class="brand-title" id="state-text">AG Forge</span>
          <span class="ver-pill" id="ver-pill">v${version}</span>
        </div>
        <span class="dot" id="dot" aria-hidden="true"></span>
      </div>

      <div class="amber-box" id="legacy-banner" hidden>
        <strong id="legacy-title"></strong>
        <span id="legacy-desc"></span>
      </div>

      <h1 id="title"></h1>
      <p id="desc"></p>

      <label class="toggle-row" id="mac-auto-relaunch-row" hidden>
        <span class="toggle-row-text">
          <span class="toggle-row-title" id="mac-auto-relaunch-title"></span>
          <span class="toggle-row-desc" id="mac-auto-relaunch-desc"></span>
        </span>
        <input type="checkbox" id="mac-auto-relaunch-toggle" />
      </label>

      <div class="cmd-box" id="compat-box" hidden></div>
      <div class="actions" id="primary-actions" hidden>
        <button type="button" id="relaunch-btn" hidden></button>
        <button type="button" id="copy-cmd-btn" class="secondary" hidden></button>
        <button type="button" id="copy-diag-btn" class="secondary" hidden></button>
      </div>
      <div class="cmd-box" id="cmd-box" hidden></div>
      <div class="meta" id="feedback" hidden></div>
      <div class="hint-bar" id="full-hint"></div>
    </section>

    <section class="card">
      <div class="sec-title" id="engine-section-title"></div>
      <div class="pills" id="engine-pills"></div>
    </section>

    <section class="card">
      <div class="sec-title" id="ws-section-title"></div>
      <input id="ws-input" class="ws-input" type="text" />
      <div class="grid">
        <button type="button" data-forge-action="codegraph_init" id="btn-cg-init"></button>
        <button type="button" class="secondary" data-forge-action="codegraph_sync" id="btn-cg-sync"></button>
        <button type="button" class="secondary" data-forge-action="graphify_update" id="btn-gf-up"></button>
        <button type="button" class="secondary" data-forge-action="validate" id="btn-validate"></button>
      </div>
      <pre class="cmd-box" id="forge-log" hidden></pre>
    </section>

    <section class="card" id="update-box">
      <div class="actions">
        <button type="button" id="check-update-btn" class="secondary"></button>
        <a id="download-link" class="btn secondary" target="_blank" rel="noopener noreferrer" hidden></a>
      </div>
      <div class="meta" id="update-feedback" hidden></div>
    </section>
  </main>

  <script>
    (() => {
      const copy = ${safeCopyJson};
      let currentLang = ${safeLangJson};
      let currentVersion = ${safeVerJson};
      const params = new URLSearchParams(location.search);
      const token = params.get('token') || '';
      const $ = id => document.getElementById(id);

      const dot = $('dot');
      const verPill = $('ver-pill');
      const legacyBanner = $('legacy-banner');
      const legacyTitle = $('legacy-title');
      const legacyDesc = $('legacy-desc');
      const title = $('title');
      const desc = $('desc');
      const macAutoRow = $('mac-auto-relaunch-row');
      const macAutoTitle = $('mac-auto-relaunch-title');
      const macAutoDesc = $('mac-auto-relaunch-desc');
      const macAutoToggle = $('mac-auto-relaunch-toggle');
      const compatBox = $('compat-box');
      const primaryActions = $('primary-actions');
      const btn = $('relaunch-btn');
      const copyBtn = $('copy-cmd-btn');
      const copyDiagBtn = $('copy-diag-btn');
      const cmdBox = $('cmd-box');
      const feedback = $('feedback');
      const fullHint = $('full-hint');
      const engineTitle = $('engine-section-title');
      const enginePills = $('engine-pills');
      const wsTitle = $('ws-section-title');
      const wsInput = $('ws-input');
      const forgeLog = $('forge-log');
      const updateBox = $('update-box');
      const checkBtn = $('check-update-btn');
      const downloadLink = $('download-link');
      const updateFeedback = $('update-feedback');

      let manualCommand = '';
      let lastCompatError = '';
      let lastClientVersion = '';
      let lastProxyMismatch = false;
      let busy = false;
      let actionBusy = false;
      let checkingUpdate = false;
      let keepRelaunchNotice = false;
      let relaunchTimer = null;
      const statusPollInterval = 3000;
      const statusPollErrorLimit = 6;
      let nextStatusRequest = 0;
      let lastAppliedStatusRequest = 0;
      let lastStatusPollResult = 0;
      let consecutivePollErrors = 0;
      let statusPollInFlight = 0;

      function tr() { return copy[currentLang] || copy['zh-CN']; }
      function authUrl(path) { return path + (token ? '?token=' + encodeURIComponent(token) : ''); }
      function authHeaders(json) {
        const h = {};
        if (token) h['x-sidecar-token'] = token;
        if (json) h['Content-Type'] = 'application/json';
        return h;
      }
      function renderPill(name, state, tone) {
        const span = document.createElement('span');
        span.className = 'pill';
        span.dataset.tone = tone || '';
        const dotEl = document.createElement('i');
        dotEl.setAttribute('aria-hidden', 'true');
        const txt = document.createElement('span');
        txt.textContent = name + ': ' + state;
        span.appendChild(dotEl);
        span.appendChild(txt);
        return span;
      }
      function syncLabels() {
        const t = tr();
        fullHint.textContent = t.fullHint;
        engineTitle.textContent = t.engineSection;
        wsTitle.textContent = t.wsSection;
        wsInput.placeholder = t.wsPlaceholder;
        $('btn-cg-init').textContent = t.btnInit;
        $('btn-cg-sync').textContent = t.btnSync;
        $('btn-gf-up').textContent = t.btnGraphify;
        $('btn-validate').textContent = t.btnValidate;
        checkBtn.textContent = checkingUpdate ? t.checkingUpdate : t.checkUpdate;
      }
      function showManualCommand() {
        if (!manualCommand) return;
        cmdBox.hidden = false;
        cmdBox.textContent = manualCommand;
        copyBtn.hidden = false;
        copyBtn.textContent = tr().copyCmd;
      }
      function applyStatus(data) {
        if (data.language && copy[data.language]) currentLang = data.language;
        document.documentElement.lang = currentLang;
        if (typeof data.version === 'string' && data.version) {
          currentVersion = data.version;
          verPill.textContent = 'v' + currentVersion;
        }
        syncLabels();
        const t = tr();
        if (typeof data.manualCommand === 'string') manualCommand = data.manualCommand;
        lastCompatError = typeof data.compatibilityError === 'string' ? data.compatibilityError : '';
        lastClientVersion = typeof data.clientVersion === 'string' ? data.clientVersion : '';

        const legacyActive = Boolean(data.legacyPowertoolsActive);
        legacyBanner.hidden = !legacyActive;
        if (legacyActive) {
          legacyTitle.textContent = t.legacyTitle;
          legacyDesc.textContent = t.legacyDesc;
        }

        const healthy = Boolean(data.healthy);
        const enabled = data.enabled !== false;
        const isCompatFail = enabled && !healthy && Boolean(lastCompatError) && !legacyActive;
        dot.dataset.healthy = String(healthy);
        dot.dataset.state = isCompatFail ? 'incompatible' : (healthy ? 'healthy' : 'warning');

        const showMacAuto = data.platform === 'darwin' && enabled && data.mode !== 'ssh-remote';
        macAutoRow.hidden = !showMacAuto;
        if (showMacAuto) {
          macAutoTitle.textContent = t.macAutoRelaunchTitle;
          macAutoDesc.textContent = t.macAutoRelaunchDesc;
          macAutoToggle.checked = data.macAutoRelaunch !== false;
        }

        if (legacyActive) {
          title.textContent = t.legacyTitle;
          desc.textContent = t.legacyDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = true;
          copyBtn.hidden = true;
          cmdBox.hidden = true;
        } else if (!enabled) {
          title.textContent = t.disabledTitle;
          desc.textContent = t.disabledDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = true;
          copyBtn.hidden = true;
          cmdBox.hidden = true;
        } else if (data.mode === 'ssh-remote') {
          title.textContent = t.sshTitle;
          desc.textContent = t.sshDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = true;
          copyBtn.hidden = true;
          cmdBox.hidden = true;
        } else if (healthy) {
          const proxyMismatch = Boolean(data.proxy && data.proxy.configured && data.proxy.mismatch);
          lastProxyMismatch = proxyMismatch;
          title.textContent = t.activeTitle;
          desc.textContent = proxyMismatch ? t.proxyPendingDesc : t.activeDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = !proxyMismatch;
          if (proxyMismatch && !busy) btn.textContent = t.relaunchProxy;
          if (!keepRelaunchNotice && !busy && !proxyMismatch) {
            copyBtn.hidden = true;
            cmdBox.hidden = true;
            feedback.hidden = true;
          }
        } else if (isCompatFail) {
          title.textContent = t.compatTitlePrefix + (lastClientVersion || '') + t.compatTitleSuffix;
          desc.textContent = t.compatDesc;
          compatBox.hidden = false;
          compatBox.textContent = lastCompatError;
          copyDiagBtn.hidden = false;
          copyDiagBtn.textContent = t.copyDiag;
          btn.hidden = true;
        } else {
          const proxyMismatch = Boolean(data.proxy && data.proxy.configured && data.proxy.mismatch);
          lastProxyMismatch = proxyMismatch;
          title.textContent = t.upgradeTitle;
          desc.textContent = proxyMismatch ? t.proxyPendingDesc : t.upgradeDesc;
          compatBox.hidden = true;
          copyDiagBtn.hidden = true;
          btn.hidden = false;
          if (!busy) btn.textContent = proxyMismatch ? t.relaunchProxy : t.relaunch;
        }
        primaryActions.hidden = btn.hidden && copyBtn.hidden && copyDiagBtn.hidden;

        const fg = data.forge || {};
        if (!wsInput.value && fg.workspace && fg.workspace.path) wsInput.value = fg.workspace.path;
        enginePills.replaceChildren(
          renderPill(t.pillNative, legacyActive ? t.stYielded : (healthy ? t.stOk : t.stMissing), legacyActive ? 'warn' : (healthy ? 'ok' : 'warn')),
          renderPill(t.pillProxy, data.proxy?.reason === 'active' ? t.stOk : (data.proxy?.configured ? t.stPending : t.stOff), data.proxy?.reason === 'active' ? 'ok' : (data.proxy?.configured ? 'warn' : '')),
          renderPill(t.pillCg, fg.codegraph?.ready ? (fg.codegraph.version ? 'v' + String(fg.codegraph.version).replace(/^v/i, '') : t.stReady) : t.stMissing, fg.codegraph?.ready ? 'ok' : 'warn'),
          renderPill(t.pillGf, fg.graphify?.ready ? t.stReady : t.stMissing, fg.graphify?.ready ? 'ok' : 'warn'),
          renderPill(t.pillRehydrate, fg.coexistence?.rehydrateHookEnabled ? t.stOk : t.stOff, fg.coexistence?.rehydrateHookEnabled ? 'ok' : 'warn')
        );
      }

      async function poll(force = false) {
        if (!force && (document.hidden || consecutivePollErrors >= statusPollErrorLimit)) return;
        const requestId = ++nextStatusRequest;
        statusPollInFlight++;
        try {
          const ws = wsInput.value.trim();
          const qs = ws ? '&workspace=' + encodeURIComponent(ws) : '';
          const url = authUrl('/api/status') + (qs ? (token ? qs : '?' + qs.slice(1)) : '');
          const res = await fetch(url, { headers: authHeaders(false) });
          if (!res.ok) throw new Error();
          const data = await res.json();
          if (requestId > lastStatusPollResult) {
            lastStatusPollResult = requestId;
            consecutivePollErrors = 0;
          }
          if (requestId < lastAppliedStatusRequest) return;
          lastAppliedStatusRequest = requestId;
          applyStatus(data);
        } catch {
          if (requestId > lastStatusPollResult) {
            lastStatusPollResult = requestId;
            consecutivePollErrors++;
          }
        } finally {
          statusPollInFlight--;
        }
      }

      function resumePolling(refresh = false) {
        const statusWasPaused = consecutivePollErrors >= statusPollErrorLimit;
        consecutivePollErrors = 0;
        lastStatusPollResult = nextStatusRequest;
        if (refresh || statusWasPaused) void poll(true);
      }

      document.querySelectorAll('button[data-forge-action]').forEach(el => {
        el.addEventListener('click', async () => {
          if (actionBusy) return;
          resumePolling();
          actionBusy = true;
          const t = tr();
          const act = el.getAttribute('data-forge-action');
          forgeLog.hidden = false;
          forgeLog.textContent = t.runningPrefix + el.textContent + ' ...';
          document.querySelectorAll('button[data-forge-action]').forEach(b => { b.disabled = true; });
          try {
            const res = await fetch(authUrl('/api/forge/action'), {
              method: 'POST',
              headers: authHeaders(true),
              body: JSON.stringify({ action: act, workspace: wsInput.value.trim() })
            });
            const data = await res.json().catch(() => ({}));
            forgeLog.textContent = (data.output || data.error || ('HTTP ' + res.status)).trim();
          } catch (err) {
            forgeLog.textContent = err?.message || 'failed';
          } finally {
            actionBusy = false;
            document.querySelectorAll('button[data-forge-action]').forEach(b => { b.disabled = false; });
            void poll(true);
          }
        });
      });

      checkBtn.addEventListener('click', async () => {
        if (checkingUpdate) return;
        resumePolling();
        checkingUpdate = true;
        syncLabels();
        updateFeedback.hidden = false;
        updateFeedback.textContent = tr().checkingUpdate;
        try {
          const res = await fetch(authUrl('/api/update/check'), { method: 'POST', headers: authHeaders(true), body: '{}' });
          const data = await res.json().catch(() => ({}));
          const t = tr();
          if (data.status === 'available' && data.version) {
            updateFeedback.textContent = t.availablePrefix + data.version + t.availableSuffix;
          } else if (data.status === 'up-to-date') {
            updateFeedback.textContent = t.upToDate;
          } else {
            updateFeedback.textContent = data.error || t.noRelease;
          }
          const dl = data.releaseUrl || data.downloadUrl || '';
          if (dl && /^https:\\/\\//i.test(dl)) {
            downloadLink.hidden = false;
            downloadLink.href = dl;
            downloadLink.textContent = t.openDownload;
          }
        } catch {
          updateFeedback.textContent = tr().checkFailed;
        } finally {
          checkingUpdate = false;
          syncLabels();
        }
      });

      copyBtn.addEventListener('click', async () => {
        if (!manualCommand) return;
        try {
          await navigator.clipboard.writeText(manualCommand);
          copyBtn.textContent = tr().copiedCmd;
          setTimeout(() => { copyBtn.textContent = tr().copyCmd; }, 1600);
        } catch {}
      });

      copyDiagBtn.addEventListener('click', async () => {
        if (!lastCompatError) return;
        const msg = 'AG Forge ' + currentVersion + (lastClientVersion ? ' | Antigravity ' + lastClientVersion : '') + '\\n' + lastCompatError;
        try {
          await navigator.clipboard.writeText(msg);
          copyDiagBtn.textContent = tr().copiedDiag;
          setTimeout(() => { copyDiagBtn.textContent = tr().copyDiag; }, 1600);
        } catch {}
      });

      btn.addEventListener('click', async () => {
        if (busy) return;
        resumePolling();
        busy = true;
        keepRelaunchNotice = false;
        const t = tr();
        btn.disabled = true;
        btn.textContent = t.relaunching;
        feedback.hidden = false;
        feedback.textContent = t.relaunchSent;
        clearTimeout(relaunchTimer);
        relaunchTimer = setTimeout(() => {
          busy = false;
          keepRelaunchNotice = true;
          btn.disabled = false;
          btn.textContent = lastProxyMismatch ? tr().relaunchProxy : tr().relaunch;
          feedback.hidden = false;
          feedback.textContent = tr().relaunchTimeout;
          showManualCommand();
        }, 15000);
        try {
          const res = await fetch(authUrl('/api/relaunch'), { method: 'POST', headers: authHeaders(true), body: '{}' });
          const data = await res.json().catch(() => ({}));
          if (data?.manualCommand) manualCommand = data.manualCommand;
          if (!res.ok || data?.manualRestartRequired || data?.scheduled === false) {
            clearTimeout(relaunchTimer);
            busy = false;
            keepRelaunchNotice = true;
            btn.disabled = false;
            btn.textContent = lastProxyMismatch ? tr().relaunchProxy : tr().relaunch;
            feedback.hidden = false;
            feedback.textContent = data?.reason === 'relaunch-blocked' ? tr().relaunchBlocked : (data?.error || tr().relaunchFailed);
            showManualCommand();
          }
        } catch (err) {
          clearTimeout(relaunchTimer);
          busy = false;
          keepRelaunchNotice = true;
          btn.disabled = false;
          btn.textContent = lastProxyMismatch ? tr().relaunchProxy : tr().relaunch;
          feedback.hidden = false;
          feedback.textContent = err?.message || tr().relaunchFailed;
          showManualCommand();
        }
      });

      syncLabels();
      applyStatus({ healthy: false, enabled: true, language: currentLang });
      function refreshVisiblePolling() {
        if (!document.hidden) resumePolling(true);
      }
      document.addEventListener('visibilitychange', refreshVisiblePolling);
      window.addEventListener('focus', refreshVisiblePolling);
      void poll(true);
      setInterval(() => poll(), statusPollInterval);
    })();
  </script>
</body>
</html>`;
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

export function startSidecarWebUi({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  version = '2.3.6',
  getStatus,
  onRelaunch,
  onSetSettings,
  onCheckUpdate,
  onInstallUpdate,
  onUpdateStatus,
  onForgeStatus,
  onForgeSaveSettings,
  onForgeAction,
  env = process.env
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return Promise.resolve(async () => {});
  }
  const preloadJs = findPreloadJs(env);
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  const authorized = (req, url) => {
    if (url.pathname === '/preload.js') return true;
    if (!cleanToken) return false;
    const rawHeader = req.headers['x-sidecar-token'];
    const provided = String((Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) || url.searchParams.get('token') || '');
    const providedBuf = Buffer.from(provided, 'utf8');
    const expectedBuf = Buffer.from(cleanToken, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return false;
    return timingSafeEqual(providedBuf, expectedBuf);
  };

  const server = createServer(async (req, res) => {
    const boundPort = server.address()?.port || port || 80;
    const url = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);
    try {
      if (req.method === 'GET' && url.pathname === '/preload.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(preloadJs);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/') {
        const ws = url.searchParams.get('workspace') || '';
        const current = (await getStatus?.({ workspace: ws })) || {};
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(renderAuxPaneHtml({ version, language: current.language || 'zh-CN' }));
        return;
      }
      if (!url.pathname.startsWith('/api/')) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      if (!authorized(req, url)) {
        sendJson(res, 401, { error: 'unauthorized' });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/status') {
        const ws = url.searchParams.get('workspace') || '';
        const current = (await getStatus?.({ workspace: ws })) || { healthy: false, enabled: true, language: 'zh-CN' };
        sendJson(res, 200, { version, ...current });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/forge/status') {
        const ws = url.searchParams.get('workspace') || '';
        const status = (await onForgeStatus?.({ workspace: ws })) || {};
        sendJson(res, 200, status);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/forge/settings') {
        const body = await readJsonBody(req);
        const result = await onForgeSaveSettings?.(body);
        sendJson(res, 200, result || { ok: true });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/forge/action') {
        const body = await readJsonBody(req);
        const result = await onForgeAction?.({ action: body?.action, workspace: body?.workspace || '' });
        sendJson(res, 200, result || { ok: false, error: 'unsupported action' });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/update/status') {
        const status = (await onUpdateStatus?.()) || { status: 'idle' };
        sendJson(res, 200, status);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/update/check') {
        const result = (await onCheckUpdate?.()) || { status: 'error' };
        sendJson(res, 200, result);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/update/install') {
        const body = await readJsonBody(req);
        const result = await onInstallUpdate?.({ version: body?.version });
        sendJson(res, 200, result || { status: 'failed' });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/settings') {
        const body = await readJsonBody(req);
        if (!body || typeof body.macAutoRelaunch !== 'boolean') {
          sendJson(res, 400, { error: 'invalid settings patch' });
          return;
        }
        const saved = await onSetSettings?.({ macAutoRelaunch: body.macAutoRelaunch });
        sendJson(res, 200, { ok: true, macAutoRelaunch: saved?.macAutoRelaunch ?? body.macAutoRelaunch });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/relaunch') {
        const result = await onRelaunch?.();
        sendJson(res, 200, { ok: true, ...result });
        return;
      }
      sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      if (error?.code === 'RATE_LIMITED') {
        sendJson(res, 429, { ok: false, status: 'rate-limited', code: 'RATE_LIMITED', error: error.message });
        return;
      }
      if (error?.code === 'VERSION_CHANGED' && error.latestRelease) {
        sendJson(res, 409, { ok: false, status: 'failed', code: 'VERSION_CHANGED', latest: error.latestRelease, error: error.message });
        return;
      }
      sendJson(res, error?.statusCode || 500, { error: error?.message || 'internal error' });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        console.log(`[ag-forge-panel] listening on http://127.0.0.1:${addr.port}`);
      }
      resolve(() => new Promise(done => server.close(() => done())));
    });
  });
}
