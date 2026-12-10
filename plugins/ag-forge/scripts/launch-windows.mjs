#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, uptime } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { atomicWriteJson } from '../lib/atomic-fs.mjs';
import { DEBUG_FLAG, readRecordedWindowsSourceExe, resolveAntigravityExecutable } from '../lib/launcher.mjs';
import { checkProxyPortOpen, chromiumProxyArgs, maskProxyUrl, proxySpecFromSettings } from '../lib/proxy.mjs';
import { createSettingsStore } from '../lib/settings.mjs';

export const BOOT_CHOICE_FILENAME = 'proxy-boot-choice.json';
export const LAUNCHER_TRACE_FILENAME = 'launcher-trace.log';
export const BOOT_EPOCH_TOLERANCE_MS = 15_000;
const LAUNCHER_TRACE_MAX_LINES = 30;

const SCRUB_ENV_EXACT = new Set([
  'ELECTRON_RUN_AS_NODE',
  'NODE_OPTIONS',
  'NODE_USE_ENV_PROXY',
  'ANTIGRAVITY_LS_ADDRESS',
  'ANTIGRAVITY_CSRF_TOKEN',
  'ANTIGRAVITY_AGENTAPI_EXE',
  'AG_FORGE_VERSION',
  'AGY_POWERTOOLS_VERSION'
]);
const SCRUB_ENV_PREFIXES = [
  'ANTIGRAVITY_SIDECAR_',
  'AGY_PROXY_',
  'AGY_RELAUNCH_',
  'AGY_UPDATE_',
  'AGY_ONBOARDING_'
];
const CLEAR_PROXY_ENV_UPPER = new Set([
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'AGY_POWERTOOLS_PROXY_SPEC'
]);
const PROXY_URL_ENV_KEYS = new Set([
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy'
]);

const SAFE_PRESERVED_ARG_RE = /^(?:--disable-gpu|--disable-gpu-compositing|--disable-software-rasterizer|--enable-gpu|--lang=[A-Za-z0-9_-]{2,16})$/;

export function filterSafePreservedAppArgs(args) {
  if (!Array.isArray(args)) return [];
  const seen = new Set();
  const out = [];
  for (const item of args) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || !SAFE_PRESERVED_ARG_RE.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function readPreservedAppArgs(dataDir) {
  if (!dataDir) return [];
  try {
    const statePath = join(dataDir, 'launcher-state.json');
    if (!existsSync(statePath)) return [];
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
    return filterSafePreservedAppArgs(parsed?.preservedAppArgs);
  } catch {
    return [];
  }
}

export function buildWindowsProxyEnv(spec) {
  if (!spec?.enabled || !spec?.url) return {};
  return {
    HTTP_PROXY: spec.url,
    HTTPS_PROXY: spec.url,
    ALL_PROXY: spec.url,
    http_proxy: spec.url,
    https_proxy: spec.url,
    all_proxy: spec.url,
    NO_PROXY: spec.bypass,
    no_proxy: spec.bypass,
    NODE_USE_ENV_PROXY: '1',
    AGY_POWERTOOLS_PROXY_SPEC: spec.specKey,
    ...(spec.forceHttp1 ? { GODEBUG: 'http2client=0' } : {})
  };
}

export function buildWindowsTargetEnv(baseEnv = process.env, spec = { enabled: false }) {
  const env = { ...(baseEnv || {}) };
  for (const key of Object.keys(env)) {
    const upper = key.toUpperCase();
    if (SCRUB_ENV_EXACT.has(upper) || SCRUB_ENV_PREFIXES.some(prefix => upper.startsWith(prefix))) {
      delete env[key];
    }
  }

  if (spec?.enabled && spec?.url) {
    for (const key of Object.keys(env)) {
      const upper = key.toUpperCase();
      if (CLEAR_PROXY_ENV_UPPER.has(upper) || (spec.forceHttp1 && upper === 'GODEBUG')) {
        delete env[key];
      }
    }
    const proxyEnv = buildWindowsProxyEnv(spec);
    for (const [key, value] of Object.entries(proxyEnv)) {
      env[key] = value;
    }
    if (!spec.forceHttp1) {
      for (const key of Object.keys(env)) {
        if (key.toUpperCase() === 'GODEBUG' && env[key] === 'http2client=0') {
          delete env[key];
        }
      }
    }
    return env;
  }

  const hasPluginProxySpec = Object.keys(env).some(
    key => key.toUpperCase() === 'AGY_POWERTOOLS_PROXY_SPEC' && Boolean(env[key])
  );
  if (hasPluginProxySpec) {
    for (const key of Object.keys(env)) {
      const upper = key.toUpperCase();
      if (
        CLEAR_PROXY_ENV_UPPER.has(upper) ||
        (upper === 'GODEBUG' && env[key] === 'http2client=0') ||
        (upper === 'NODE_USE_ENV_PROXY' && env[key] === '1')
      ) {
        delete env[key];
      }
    }
  }
  return env;
}

export function buildWindowsDirectLaunchPlan({
  platform = process.platform,
  env = process.env,
  home = homedir(),
  execPath = process.execPath,
  dataDir,
  settings,
  targetExe,
  resolveExecutable,
  preservedArgs,
  extraArgs = []
} = {}) {
  if (platform !== 'win32') {
    throw new Error('This launcher requires Windows.');
  }

  const resolvedDataDir = dataDir || join(home, '.gemini', 'antigravity', 'plugin_data', 'ag-forge');
  let exe = '';
  if (typeof targetExe === 'string' && targetExe.trim()) {
    exe = targetExe.trim();
  } else if (typeof resolveExecutable === 'function') {
    exe = resolveExecutable({ platform, env, home, execPath }) || '';
  } else {
    exe = readRecordedWindowsSourceExe(resolvedDataDir) || resolveAntigravityExecutable({ platform, env, home, execPath }) || '';
  }
  if (exe && /\.(?:lnk|mjs|cmd|bat|vbs|ps1)$/i.test(exe)) {
    exe = '';
  }
  if (!exe) {
    throw new Error('Antigravity.exe was not found in standard installation directories.');
  }

  const liveSettings = settings && typeof settings === 'object'
    ? settings
    : createSettingsStore(resolvedDataDir).get();
  const spec = proxySpecFromSettings(liveSettings);
  const proxyEnv = buildWindowsProxyEnv(spec);
  const targetEnv = buildWindowsTargetEnv(env, spec);
  const safePreserved = Array.isArray(preservedArgs)
    ? filterSafePreservedAppArgs(preservedArgs)
    : readPreservedAppArgs(resolvedDataDir);
  const forwardedArgs = (Array.isArray(extraArgs) ? extraArgs : [])
    .filter(arg => typeof arg === 'string' && arg.length > 0);
  const mergedArgs = [DEBUG_FLAG, ...chromiumProxyArgs(spec)];
  const existingKeys = new Set(mergedArgs.map(a => a.split('=')[0].toLowerCase()));
  for (const arg of safePreserved) {
    const key = arg.split('=')[0].toLowerCase();
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      mergedArgs.push(arg);
    }
  }
  for (const arg of forwardedArgs) {
    mergedArgs.push(arg);
  }
  const appArgs = mergedArgs;

  return {
    command: exe,
    exe,
    cwd: dirname(exe),
    dataDir: resolvedDataDir,
    proxy: {
      enabled: spec.enabled,
      url: spec.url,
      displayUrl: spec.displayUrl,
      bypass: spec.bypass,
      forceHttp1: spec.forceHttp1,
      specKey: spec.specKey
    },
    proxyEnv,
    env: targetEnv,
    args: appArgs,
    appArgs
  };
}

export function sanitizeWindowsLaunchPlanForOutput(plan) {
  const safeProxyEnv = {};
  const rawUrl = plan?.proxy?.url || '';
  const displayUrl = plan?.proxy?.displayUrl || (rawUrl ? maskProxyUrl(rawUrl) : '');
  for (const [key, value] of Object.entries(plan?.proxyEnv || {})) {
    if (PROXY_URL_ENV_KEYS.has(key)) {
      safeProxyEnv[key] = maskProxyUrl(value);
    } else if (key === 'AGY_POWERTOOLS_PROXY_SPEC') {
      safeProxyEnv[key] = rawUrl && displayUrl && rawUrl !== displayUrl
        ? String(value).replaceAll(rawUrl, displayUrl)
        : value;
    } else {
      safeProxyEnv[key] = value;
    }
  }
  const safeArgs = [...(plan?.args || plan?.appArgs || [])];
  return {
    command: plan.command,
    exe: plan.exe,
    cwd: plan.cwd,
    dataDir: plan.dataDir,
    proxy: {
      enabled: Boolean(plan?.proxy?.enabled),
      displayUrl,
      bypass: plan?.proxy?.bypass || '',
      forceHttp1: Boolean(plan?.proxy?.forceHttp1)
    },
    proxyEnv: safeProxyEnv,
    args: safeArgs,
    appArgs: [...safeArgs]
  };
}

export { sanitizeWindowsLaunchPlanForOutput as sanitizeLaunchPlanForOutput };

export function launchWindowsDirect({
  platform = process.platform,
  env = process.env,
  home = homedir(),
  execPath = process.execPath,
  dataDir,
  settings,
  targetExe,
  resolveExecutable,
  preservedArgs,
  extraArgs = [],
  dryRun = false,
  spawnProcess = spawn
} = {}) {
  const plan = buildWindowsDirectLaunchPlan({
    platform,
    env,
    home,
    execPath,
    dataDir,
    settings,
    targetExe,
    resolveExecutable,
    preservedArgs,
    extraArgs
  });

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      launched: false,
      pid: null,
      command: plan.command,
      args: plan.args,
      plan
    };
  }

  let child;
  try {
    child = spawnProcess(plan.command, plan.args, {
      cwd: plan.cwd,
      env: plan.env,
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
  } catch (error) {
    const detail = String(error?.message || '').trim();
    throw new Error(detail ? `Windows could not launch Antigravity.exe: ${detail}` : 'Windows could not launch Antigravity.exe.');
  }
  child?.on?.('error', () => {});
  child?.unref?.();

  return {
    ok: true,
    dryRun: false,
    launched: true,
    pid: child?.pid ?? null,
    command: plan.command,
    args: plan.args,
    plan
  };
}

function sleepMs(ms) {
  return new Promise(resolvePromise => setTimeout(resolvePromise, Math.max(0, ms)));
}

function resolveNowMs(nowMs) {
  if (typeof nowMs === 'function') return Number(nowMs());
  if (typeof nowMs === 'number' && Number.isFinite(nowMs)) return nowMs;
  return Date.now();
}

function resolveUptimeSec(getUptimeSec) {
  const raw = typeof getUptimeSec === 'function' ? getUptimeSec() : getUptimeSec;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export function estimateBootEpochMs({ nowMs = Date.now(), uptimeSec = uptime() } = {}) {
  const now = resolveNowMs(nowMs);
  const up = resolveUptimeSec(uptimeSec);
  return Math.round(now - up * 1000);
}

export function isSameBootCycle(savedRecord, {
  nowMs = Date.now(),
  uptimeSec = uptime(),
  toleranceMs = BOOT_EPOCH_TOLERANCE_MS
} = {}) {
  if (!savedRecord || typeof savedRecord !== 'object') return false;
  const savedBoot = Number(savedRecord.bootEpochMs);
  if (!Number.isFinite(savedBoot) || savedBoot <= 0) return false;
  const currentUp = resolveUptimeSec(uptimeSec);
  const currentBoot = estimateBootEpochMs({ nowMs, uptimeSec: currentUp });
  if (Math.abs(currentBoot - savedBoot) > toleranceMs) return false;
  if (typeof savedRecord.uptimeSec === 'number' && Number.isFinite(savedRecord.uptimeSec)) {
    if (currentUp + 2 < savedRecord.uptimeSec) return false;
  }
  return true;
}

export function readBootProxyChoice(dataDir, {
  nowMs = Date.now(),
  uptimeSec = uptime(),
  proxyUrl = '',
  toleranceMs = BOOT_EPOCH_TOLERANCE_MS
} = {}) {
  if (!dataDir) return null;
  try {
    const filePath = join(dataDir, BOOT_CHOICE_FILENAME);
    if (!existsSync(filePath)) return null;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!parsed || parsed.mode !== 'direct') return null;
    if (!isSameBootCycle(parsed, { nowMs, uptimeSec, toleranceMs })) return null;
    const maskedTarget = proxyUrl ? maskProxyUrl(proxyUrl) : '';
    if (maskedTarget && parsed.proxyUrl && parsed.proxyUrl !== maskedTarget) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeBootProxyChoice(dataDir, {
  mode = 'direct',
  proxyUrl = '',
  nowMs = Date.now(),
  uptimeSec = uptime()
} = {}) {
  if (!dataDir) return null;
  try {
    const now = resolveNowMs(nowMs);
    const up = Math.round(resolveUptimeSec(uptimeSec));
    const record = {
      mode,
      bootEpochMs: estimateBootEpochMs({ nowMs: now, uptimeSec: up }),
      uptimeSec: up,
      proxyUrl: proxyUrl ? maskProxyUrl(proxyUrl) : '',
      decidedAt: new Date(now).toISOString()
    };
    mkdirSync(dataDir, { recursive: true });
    atomicWriteJson(join(dataDir, BOOT_CHOICE_FILENAME), record, { mode: 0o600 });
    return record;
  } catch {
    return null;
  }
}

export function clearBootProxyChoice(dataDir) {
  if (!dataDir) return false;
  try {
    const filePath = join(dataDir, BOOT_CHOICE_FILENAME);
    if (!existsSync(filePath)) return false;
    rmSync(filePath, { force: true });
    return true;
  } catch {
    return false;
  }
}

export function appendLauncherTrace(dataDir, entry, { maxLines = LAUNCHER_TRACE_MAX_LINES } = {}) {
  if (!dataDir || !entry || typeof entry !== 'object') return false;
  try {
    mkdirSync(dataDir, { recursive: true });
    const tracePath = join(dataDir, LAUNCHER_TRACE_FILENAME);
    const lines = existsSync(tracePath)
      ? readFileSync(tracePath, 'utf8').split(/\r?\n/).filter(Boolean)
      : [];
    lines.push(JSON.stringify(entry));
    const kept = lines.slice(-Math.max(1, maxLines));
    writeFileSync(tracePath, `${kept.join('\n')}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function readRecentLauncherTraces(dataDir, limit = 5) {
  if (!dataDir) return [];
  try {
    const tracePath = join(dataDir, LAUNCHER_TRACE_FILENAME);
    if (!existsSync(tracePath)) return [];
    const lines = readFileSync(tracePath, 'utf8').split(/\r?\n/).filter(Boolean);
    const out = [];
    for (const line of lines.slice(-Math.max(1, limit))) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === 'object') out.push(parsed);
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

function defaultPromptProxyUnavailable(spec, { env = process.env } = {}) {
  const display = spec?.displayUrl || spec?.url || 'local proxy';
  const msg = [
    `AG Forge 在启动 Antigravity 时检测到本地代理端口未监听：${display}`,
    '',
    '请先打开本地代理软件（如 Clash Verge，无需开启 TUN 模式），等待端口就绪后点击「是」重试。',
    '',
    '- 点击「是 (Yes)」：重新检测代理并带免 TUN 启动',
    '- 点击「否 (No)」：本次开机周期暂用直连启动（重启前不再弹窗；打开代理后将自动恢复免 TUN）',
    '- 点击「取消 (Cancel)」：暂不启动',
    '',
    '提示：如需彻底关闭免 TUN，可在客户端「AG Forge -> 设置 -> 账号与网络」关闭。'
  ].join('\n');
  try {
    const res = spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `$ws = New-Object -ComObject WScript.Shell; $ans = $ws.Popup($env:AGY_PROXY_WAIT_MSG, 0, 'AG Forge 免 TUN 启动提示', 3 + 48 + 4096); Write-Output $ans`
    ], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120000,
      env: { ...env, AGY_PROXY_WAIT_MSG: msg }
    });
    const code = Number(String(res.stdout || '').trim());
    if (code === 6) return 'retry';
    if (code === 7) return 'direct';
    return 'cancel';
  } catch {
    return 'direct';
  }
}

export async function ensureProxyReadyBeforeLaunch(spec, {
  checkPort = checkProxyPortOpen,
  promptDialog = defaultPromptProxyUnavailable,
  sleep = sleepMs,
  maxWaitMs = 3500,
  pollMs = 500,
  probeTimeoutMs = 350,
  maxPromptRounds = 5,
  interactive = true,
  dataDir = '',
  nowMs = Date.now,
  getUptimeSec = uptime,
  env = process.env
} = {}) {
  if (!spec?.enabled || !spec?.url) {
    return { action: 'launch', useProxy: false, reason: 'proxy-disabled' };
  }

  const probeOnce = async () => {
    try {
      const res = await checkPort(spec.url, probeTimeoutMs);
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  };

  if (await probeOnce()) {
    if (dataDir) clearBootProxyChoice(dataDir);
    return { action: 'launch', useProxy: true, reason: 'proxy-ready', waitedMs: 0 };
  }

  if (dataDir) {
    const remembered = readBootProxyChoice(dataDir, {
      nowMs: resolveNowMs(nowMs),
      uptimeSec: resolveUptimeSec(getUptimeSec),
      proxyUrl: spec.url
    });
    if (remembered?.mode === 'direct') {
      return {
        action: 'launch',
        useProxy: false,
        reason: 'boot-direct-remembered',
        waitedMs: 0,
        bootChoice: remembered
      };
    }
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt < maxWaitMs) {
    await sleep(pollMs);
    if (await probeOnce()) {
      if (dataDir) clearBootProxyChoice(dataDir);
      return { action: 'launch', useProxy: true, reason: 'proxy-ready-after-wait', waitedMs: Date.now() - startedAt };
    }
  }

  if (!interactive || typeof promptDialog !== 'function') {
    return { action: 'launch', useProxy: true, reason: 'proxy-unreachable-non-interactive', waitedMs: Date.now() - startedAt };
  }

  for (let round = 0; round < maxPromptRounds; round++) {
    const choice = await promptDialog(spec, { env, round });
    if (choice === 'cancel') {
      return { action: 'cancel', useProxy: false, reason: 'user-cancelled' };
    }
    if (choice === 'direct') {
      const saved = dataDir
        ? writeBootProxyChoice(dataDir, {
          mode: 'direct',
          proxyUrl: spec.url,
          nowMs: resolveNowMs(nowMs),
          uptimeSec: resolveUptimeSec(getUptimeSec)
        })
        : null;
      return {
        action: 'launch',
        useProxy: false,
        reason: 'user-direct-fallback',
        ...(saved ? { bootChoice: saved } : {})
      };
    }
    // choice === 'retry'
    if (await probeOnce()) {
      if (dataDir) clearBootProxyChoice(dataDir);
      return { action: 'launch', useProxy: true, reason: 'proxy-ready-after-retry' };
    }
    const retryStart = Date.now();
    while (Date.now() - retryStart < Math.min(2000, maxWaitMs)) {
      await sleep(pollMs);
      if (await probeOnce()) {
        if (dataDir) clearBootProxyChoice(dataDir);
        return { action: 'launch', useProxy: true, reason: 'proxy-ready-after-retry' };
      }
    }
  }
  return { action: 'cancel', useProxy: false, reason: 'retry-exhausted' };
}

export async function launchWindowsDirectAsync({
  platform = process.platform,
  env = process.env,
  home = homedir(),
  execPath = process.execPath,
  dataDir,
  settings,
  targetExe,
  resolveExecutable,
  preservedArgs,
  extraArgs = [],
  dryRun = false,
  waitProxy = true,
  checkPort = checkProxyPortOpen,
  promptDialog = defaultPromptProxyUnavailable,
  sleep = sleepMs,
  maxWaitMs = 3500,
  pollMs = 500,
  nowMs = Date.now,
  getUptimeSec = uptime,
  recordTrace = true,
  spawnProcess = spawn
} = {}) {
  const resolvedDataDir = dataDir || join(home, '.gemini', 'antigravity', 'plugin_data', 'ag-forge');
  const liveSettings = settings && typeof settings === 'object'
    ? settings
    : createSettingsStore(resolvedDataDir).get();

  let effectiveSettings = liveSettings;
  let proxyProbe = { action: 'launch', useProxy: Boolean(liveSettings?.proxyEnabled && liveSettings?.proxyUrl), reason: 'skipped' };

  const writeTrace = ({ launched, decision, useProxy }) => {
    if (dryRun || !recordTrace) return;
    const now = resolveNowMs(nowMs);
    const up = Math.round(resolveUptimeSec(getUptimeSec));
    appendLauncherTrace(resolvedDataDir, {
      at: new Date(now).toISOString(),
      pid: process.pid,
      ppid: process.ppid,
      uptimeSec: up,
      bootEpochMs: estimateBootEpochMs({ nowMs: now, uptimeSec: up }),
      proxyEnabled: Boolean(liveSettings?.proxyEnabled),
      proxyUrl: liveSettings?.proxyUrl ? maskProxyUrl(liveSettings.proxyUrl) : '',
      useProxy: Boolean(useProxy),
      decision: String(decision || 'unknown'),
      launched: Boolean(launched),
      extraArgsCount: Array.isArray(extraArgs) ? extraArgs.length : 0
    });
  };

  if (!dryRun && waitProxy && liveSettings?.proxyEnabled && liveSettings?.proxyUrl) {
    const spec = proxySpecFromSettings(liveSettings);
    proxyProbe = await ensureProxyReadyBeforeLaunch(spec, {
      checkPort,
      promptDialog,
      sleep,
      maxWaitMs,
      pollMs,
      dataDir: resolvedDataDir,
      nowMs,
      getUptimeSec,
      env
    });
    if (proxyProbe.action === 'cancel') {
      writeTrace({ launched: false, decision: proxyProbe.reason, useProxy: false });
      return {
        ok: true,
        dryRun: false,
        launched: false,
        cancelled: true,
        reason: proxyProbe.reason,
        proxyProbe,
        pid: null
      };
    }
    if (!proxyProbe.useProxy) {
      effectiveSettings = { ...liveSettings, proxyEnabled: false };
    }
  }

  const outcome = launchWindowsDirect({
    platform,
    env,
    home,
    execPath,
    dataDir: resolvedDataDir,
    settings: effectiveSettings,
    targetExe,
    resolveExecutable,
    preservedArgs,
    extraArgs,
    dryRun,
    spawnProcess
  });
  writeTrace({ launched: outcome.launched, decision: proxyProbe.reason, useProxy: proxyProbe.useProxy });
  return { ...outcome, proxyProbe };
}

export function parseWindowsLaunchCliArgs(argv = process.argv.slice(2)) {
  const result = {
    dryRun: false,
    json: false,
    help: false,
    noWaitProxy: false,
    dataDir: '',
    extraArgs: []
  };
  let passthrough = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i] ?? '');
    if (passthrough) {
      if (arg) result.extraArgs.push(arg);
      continue;
    }
    if (arg === '--') {
      passthrough = true;
      continue;
    }
    if (arg === '--dry-run') {
      result.dryRun = true;
      continue;
    }
    if (arg === '--no-wait-proxy') {
      result.noWaitProxy = true;
      continue;
    }
    if (arg === '--json') {
      result.json = true;
      continue;
    }
    if (arg === '-h' || arg === '--help') {
      result.help = true;
      continue;
    }
    if (arg === '--data-dir') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --data-dir');
      result.dataDir = next;
      continue;
    }
    if (arg.startsWith('--data-dir=')) {
      const val = arg.slice('--data-dir='.length);
      if (!val) throw new Error('Missing value for --data-dir');
      result.dataDir = val;
      continue;
    }
    if (arg.startsWith('-')) {
      result.extraArgs.push(arg);
      continue;
    }
    if (arg) result.extraArgs.push(arg);
  }
  return result;
}

function isSameModulePath(a, b) {
  if (!a || !b) return false;
  let ra = resolve(a);
  let rb = resolve(b);
  try { ra = realpathSync(ra); } catch {}
  try { rb = realpathSync(rb); } catch {}
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

if (isSameModulePath(process.argv[1], fileURLToPath(import.meta.url))) {
  let wantsJson = process.argv.includes('--json');
  (async () => {
    try {
      const cli = parseWindowsLaunchCliArgs(process.argv.slice(2));
      wantsJson = cli.json;
      if (cli.help) {
        console.log('Usage: node launch-windows.mjs [--dry-run] [--json] [--no-wait-proxy] [--data-dir <dir>] [-- <app args...>]');
      } else {
        const outcome = await launchWindowsDirectAsync({
          dataDir: cli.dataDir || undefined,
          extraArgs: cli.extraArgs,
          dryRun: cli.dryRun,
          waitProxy: !cli.noWaitProxy
        });
        if (outcome.cancelled) {
          if (cli.json) console.log(JSON.stringify(outcome, null, 2));
          return;
        }
        const safePlan = sanitizeWindowsLaunchPlanForOutput(outcome.plan);
        if (cli.json) {
          console.log(JSON.stringify({
            ok: outcome.ok,
            dryRun: outcome.dryRun,
            launched: outcome.launched,
            pid: outcome.pid,
            proxyProbe: outcome.proxyProbe,
            plan: safePlan
          }, null, 2));
        } else if (cli.dryRun) {
          console.log(`Command: "${safePlan.command}" ${safePlan.args.join(' ')}`);
          console.log(`Executable: ${safePlan.exe}`);
          console.log(`Proxy: ${safePlan.proxy.enabled ? safePlan.proxy.displayUrl : 'disabled'}`);
        }
      }
    } catch (error) {
      if (wantsJson) {
        console.error(JSON.stringify({ ok: false, error: error.message }));
      } else {
        console.error(error.message);
      }
      process.exitCode = 1;
    }
  })();
}
