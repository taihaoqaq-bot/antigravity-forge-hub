import { walFileStamp } from './database.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { devToolsPortFile } from './paths.mjs';
import { getAppDataDir } from './session-parser.mjs';
import { createNativeBindingHintCache, createNativeDeclarationCache } from './native-cache.mjs';
import { bridgeAndHookClosedBundleScope, exportClosedBundleScope, installClosedBundleHooks } from './native-scope-bridge.mjs';
import { checkForUpdates, createUpdateCheckStore, projectInfo } from './updates.mjs';
import { startUpdate, updateStatus } from './update-manager.mjs';
export { declaredNativeNames } from './native-cache.mjs';
import { AUTO_SWITCH_QUOTA_GROUPS, createSettingsStore, DEFAULT_SETTINGS, exportSettingsPayload, LANGUAGE_LABELS, sanitizeImportedSettings } from './settings.mjs';
import { createUsageSyncCoordinator } from './usage-sync.mjs';
import { shortModelName } from './context.mjs';
import { isBufferedTailFlush, modelIdentity } from './dashboard.mjs';
import { createExchangeRateStore, createPricingStore, CURRENCY_META, DEFAULT_FX_RATES, estimateCacheSavingsUsd, estimateCost, FX_CURRENCIES, isValidFxRate } from './pricing.mjs';
import { createQuotaTracker } from './quota.mjs';
import { createAccountsStore } from './accounts.mjs';
import { installationPaths, updateInstalledComponentSettings } from './lifecycle.mjs';
import { checkProxyPortOpen, inspectProxyRuntime, LEGACY_DEFAULT_PROXY_BYPASS, probeProxyConnectivity, upgradeDefaultProxyBypass } from './proxy.mjs';
import { detectLocalProxies } from './proxy-detect.mjs';
import { estimateRequestsCost, summarizeSubagentSession } from './subagents.mjs';
import { copyLocalFile, createMacDirectLauncher, createWindowsDirectLauncher, discoverOpenWithApps, inspectMacDirectLauncher, inspectManagedWindowsShortcuts, inspectProxyAutoRelaunchState, inspectWindowsDirectLauncher, isRemoteSshEnvironment, manualLaunchCommand, openFileWithApp, openLocalFile, readLocalFileForAttach, removeMacDirectLauncher, removeWindowsDirectLauncher, resetProxyAutoRelaunchCircuit, resolveVerifiedLocalFilePath, revealMacDirectLauncher, revealWindowsDirectLauncher, scheduleRelaunchWithDebugPort, syncManagedWindowsShortcuts, verifyRelaunchStarted } from './launcher.mjs';
import { createRemoteTelemetryBridge, parseSshWindowTitle, resolveRemotePosixPath } from './ssh-remote.mjs';
import { createSshAccountStore } from './ssh-account.mjs';
import { createSshHostAccountsManager } from './ssh-accounts-store.mjs';
import { sshHostScope } from './credential-vault.mjs';
import { createWslCdpBridge, isWslEnvironment } from './wsl.mjs';
import { createCodexQuotaReader } from './codex-bridge.mjs';
import { getForgeStatus, runForgeAction, saveForgeWorkflowSettings, syncForgeWorkflowSettings } from './forge-toolchain.mjs';

const isAuxSessionRequest = r => r?.kind === 'compaction' || r?.role === 'compaction' || r?.kind === 'checkpoint' || r?.role === 'checkpoint';

function buildSessionModelBreakdown(requests = [], rates = [], pricingOptions = {}) {
  const nonAux = (Array.isArray(requests) ? requests : []).filter(r => r && !isAuxSessionRequest(r));
  const groups = new Map();
  for (const r of nonAux) {
    const rawModel = typeof r.model === 'string' ? r.model.trim() : '';
    if (!rawModel) continue;
    const identity = modelIdentity(rawModel).id || rawModel.toLowerCase();
    let entry = groups.get(identity);
    if (!entry) {
      entry = {
        id: identity,
        modelName: rawModel,
        shortName: shortModelName(rawModel),
        requests: [],
        requestCount: 0,
        totalTokens: 0,
        streamOut: 0,
        streamDur: 0,
        wholeOut: 0,
        wholeDur: 0,
        tpsSum: 0,
        tpsCount: 0
      };
      groups.set(identity, entry);
    }
    entry.modelName = rawModel;
    entry.requests.push(r);
    entry.requestCount += 1;
    const inTok = Number.isFinite(Number(r.inputTokens)) && Number(r.inputTokens) > 0 ? Number(r.inputTokens) : 0;
    const cacheTok = Number.isFinite(Number(r.cacheReadTokens)) && Number(r.cacheReadTokens) > 0 ? Number(r.cacheReadTokens) : 0;
    const outTok = Number.isFinite(Number(r.outputTokens)) && Number(r.outputTokens) > 0 ? Number(r.outputTokens) : 0;
    entry.totalTokens += inTok + cacheTok + outTok;
    if (outTok > 0) {
      const fullDuration = Number.isFinite(r.durationMs) && r.durationMs > 0
        ? r.durationMs
        : (Number.isFinite(r.ttftMs) && Number.isFinite(r.streamingMs) && (r.ttftMs + r.streamingMs) > 0 ? r.ttftMs + r.streamingMs : null);
      const streamMode = r.tpsMode === 'stream' || (r.tpsMode == null && r.streamingMs > 0 && r.tpsDurationMs === r.streamingMs);
      const bufferedTail = streamMode && isBufferedTailFlush(outTok, r.streamingMs, fullDuration);
      const isStream = streamMode && !bufferedTail;
      const duration = bufferedTail
        ? fullDuration
        : (r.tpsDurationMs > 0 ? r.tpsDurationMs : (isStream && r.streamingMs > 0 ? r.streamingMs : fullDuration));
      if (duration > 0) {
        if (isStream) {
          entry.streamOut += outTok;
          entry.streamDur += duration;
        } else {
          entry.wholeOut += outTok;
          entry.wholeDur += duration;
        }
      }
    }
    if (Number.isFinite(Number(r.tps)) && Number(r.tps) > 0) {
      entry.tpsSum += Number(r.tps);
      entry.tpsCount += 1;
    }
  }
  if (groups.size <= 1) return [];
  const shortCounts = new Map();
  for (const entry of groups.values()) {
    shortCounts.set(entry.shortName, (shortCounts.get(entry.shortName) || 0) + 1);
  }
  return [...groups.values()].map(entry => {
    const shortName = shortCounts.get(entry.shortName) > 1
      ? entry.modelName.replace(/\s*\((?:low|medium|high|xhigh|extra\s+high|max|minimal|thinking)\)\s*/gi, ' ').trim()
      : entry.shortName;
    const weightedDur = entry.streamDur > 0 ? entry.streamDur : entry.wholeDur;
    const weightedOut = entry.streamDur > 0 ? entry.streamOut : entry.wholeOut;
    const avgTps = weightedDur > 0
      ? Number((weightedOut * 1000 / weightedDur).toFixed(1))
      : (entry.tpsCount > 0 ? Number((entry.tpsSum / entry.tpsCount).toFixed(1)) : null);
    return {
      id: entry.id,
      modelName: entry.modelName,
      shortName,
      requestCount: entry.requestCount,
      totalTokens: entry.totalTokens,
      avgTps,
      costUsd: estimateRequestsCost(entry.requests, rates, pricingOptions)
    };
  }).sort((a, b) => b.totalTokens - a.totalTokens || b.requestCount - a.requestCount || a.shortName.localeCompare(b.shortName));
}

export function pricedSession(parsed, rates, settings, date) {
  const requests = parsed.requests || [];
  const pricingOptions = { pricingMode: settings?.pricingMode || 'standard', date };
  const cost = list => estimateRequestsCost(list, rates, pricingOptions);
  // Honor the parser's generation owner, including null for requests without a turn.
  // Older payloads and checkpoint requests still use their original step index.
  // Ordinary turns price generation requests only; pure compaction turns price checkpoints only.
  // The session total still prices the original request list exactly once.
  const indexed = requests.map(request => ({ request, index: Object.hasOwn(request, 'turnStepIndexStart') ? request.turnStepIndexStart : request.stepIndex }))
    .filter(({ index }) => Number.isInteger(index)).sort((a, b) => a.index - b.index);
  let next = 0;
  const turns = (parsed.turns || []).map(turn => {
    while (next < indexed.length && indexed[next].index < turn.stepIndexStart) next++;
    const isCompactionTurn = turn.isCompactionTurn === true && !turn.requestCount;
    const turnRequests = [];
    while (next < indexed.length && indexed[next].index <= turn.stepIndexEnd) {
      const { request } = indexed[next++];
      if (isAuxSessionRequest(request) === isCompactionTurn) turnRequests.push(request);
    }
    return { ...turn, costUsd: turnRequests.length ? cost(turnRequests) : null };
  });
  const cacheSavingsUsd = estimateCacheSavingsUsd(requests, rates, pricingOptions);
  const modelBreakdown = buildSessionModelBreakdown(requests, rates, pricingOptions);
  return { ...parsed, turns, costUsd: cost(requests), cacheSavingsUsd, modelBreakdown, settings };
}

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), 'native-ui.js');
const defaultPluginDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HUB_TITLE_RE = /(?:(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?|(?:\s|^)(?:\((?:SSH|WSL):\s*[^)]+\)|\[(?:SSH|WSL):\s*[^\]]+\]))$/;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|ag-forge|powertools|customizations|automations)(?:\/|$)/;
const isLoopbackPage = target => {
  try {
    const url = new URL(target.url);
    return target.type === 'page' && ['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  } catch { return false; }
};
export const isHubTarget = target => {
  if (!isLoopbackPage(target)) return false;
  try {
    return HUB_TITLE_RE.test(target.title || '') || HUB_PATH_RE.test(new URL(target.url).pathname);
  } catch { return false; }
};

export function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let sequence = 0;
    const listeners = new Set();
    const timeout = setTimeout(() => { socket.close(); reject(new Error('调试接口连接超时')); }, 4000);
    const close = () => {
      for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('调试接口已断开')); }
      pending.clear();
    };
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('调试接口不可用')); });
    socket.addEventListener('close', close);
    socket.addEventListener('message', event => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      const p = pending.get(message.id);
      if (p) {
        clearTimeout(p.timer); pending.delete(message.id);
        if (message.error) p.reject(new Error(message.error.message)); else p.resolve(message.result);
      } else for (const listener of listeners) listener(message);
    });
    socket.addEventListener('open', () => {
      clearTimeout(timeout);
      resolve({
        socket,
        onEvent: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        send(method, params = {}) {
          if (socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('调试接口已断开'));
          return new Promise((resolve, reject) => {
            const id = ++sequence;
            const timeoutMs = ['Page.captureScreenshot', 'Runtime.evaluate', 'Runtime.getProperties', 'Runtime.callFunctionOn', 'Debugger.evaluateOnCallFrame'].includes(method) ? 15000 : 5000;
            const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} 超时`)); }, timeoutMs);
            pending.set(id, { resolve, reject, timer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        }
      });
    });
  });
}

export function findIdentifier(result, keys = ['conversationId', 'conversation_id', 'cascadeId', 'cascade_id']) {
  if (!result || typeof result !== 'object') return null;
  for (const key of keys) if (typeof result[key] === 'string' && result[key]) return result[key];
  for (const value of Object.values(result)) {
    if (value && typeof value === 'object') { const id = findIdentifier(value, keys); if (id) return id; }
  }
  return null;
}

const nativeDeclarations=createNativeDeclarationCache();
const pluginVersion=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;

function statStamp(filePath) {
  try {
    const st = statSync(filePath);
    return `${Math.trunc(st.mtimeMs)}:${st.size}`;
  } catch {
    return '0:0';
  }
}

let unknownWalSequence = 0;

export function conversationStateFilesStamp(conversationId, appDataDir = getAppDataDir()) {
  if (!conversationId || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(conversationId)) return '';
  const brainDir = join(appDataDir, 'brain', conversationId);
  const logsDir = join(brainDir, '.system_generated', 'logs');
  const dbBase = join(appDataDir, 'conversations', `${conversationId}.db`);
  const walStamp = walFileStamp(`${dbBase}-wal`);
  return [
    statStamp(join(logsDir, 'transcript.jsonl')),
    statStamp(dbBase),
    walStamp === null ? `err:${++unknownWalSequence}` : walStamp || '0:0',
    statStamp(join(logsDir, 'telemetry.jsonl')),
    statStamp(join(logsDir, 'powertools-telemetry.jsonl')),
    statStamp(join(brainDir, 'task.md'))
  ].join('|');
}

function loadNativeBundle() {
  const dir = dirname(scriptPath);
  const dashboard = readFileSync(join(dir, 'dashboard.mjs'), 'utf8').replaceAll('export function', 'function');
  const cache = readFileSync(join(dir, 'cache.mjs'), 'utf8').replaceAll('export function', 'function');
  const cacheTtl = readFileSync(join(dir, 'cache-ttl.mjs'), 'utf8').replaceAll('export const ', 'const ').replaceAll('export function ', 'function ');
  const accountHelpers = readFileSync(join(dir, 'account-helpers.mjs'), 'utf8').replaceAll('export function', 'function');
  const bindings = readFileSync(join(dir, 'native-bindings.js'), 'utf8');
  const bindingsHash = createHash('sha256').update(bindings).digest('hex').slice(0, 16);
  const sshPaste = readFileSync(join(dir, 'native-ssh-paste.mjs'), 'utf8').replaceAll('export function', 'function');
  const sidebarDrop = readFileSync(join(dir, 'native-sidebar-drop.mjs'), 'utf8').replaceAll('export function', 'function');
  const scripts = [sshPaste, sidebarDrop, ...['native-client.js', 'native-i18n.js', 'calendar-vendor.js', 'native-panels.js', 'native-ui.js'].map(name => readFileSync(join(dir, name), 'utf8'))].join('\n');
  const bundleHash = createHash('sha256').update([pluginVersion, dashboard, cache, cacheTtl, accountHelpers, bindings, scripts].join('\n')).digest('hex').slice(0, 16);
  return { dashboard, cache, cacheTtl, accountHelpers, bindings, bindingsHash, scripts, bundleHash };
}

export function nativeBundleHash() {
  return loadNativeBundle().bundleHash;
}

export function nativeSource(origin,declaredNames=[],{dataDir=join(homedir(),'.gemini','antigravity','plugin_data','ag-forge'), settingsObj=createSettingsStore(dataDir).get(), fxRate, fxRates, bundle, readBindingHints=false}={}) {
  const { dashboard, cache, cacheTtl, accountHelpers, bindings, scripts, bundleHash } = bundle || loadNativeBundle();
  const aliases=['B','HC','IC','JC','KC','GC','Uy','XP','UP','TP','VP','dq','k0','Sy','kT','lT','mT','nT','um','HU','I','tc','Wb','IJ','LN','VD','Wz','YF','MUa','Gy','Shd','createProjectMsg'];
  const storedFx=createExchangeRateStore(dataDir).getRates();
  const resolvedFxRates={};
  for(const cur of FX_CURRENCIES){
    const cand=fxRates&&typeof fxRates==='object'?fxRates[cur]:undefined;
    resolvedFxRates[cur]=isValidFxRate(cand,cur)?cand:storedFx[cur];
  }
  if(isValidFxRate(fxRate,'CNY'))resolvedFxRates.CNY=fxRate;
  const resolvedFxRate=resolvedFxRates.CNY;
  return `if(location.origin===${JSON.stringify(origin)} && window===window.top && (globalThis.__agyPowertools?.version!==${JSON.stringify(pluginVersion)}||globalThis.__agyPowertools?.bundleHash!==${JSON.stringify(bundleHash)}||(globalThis.__agyPowertools?.status?.renderHealthy??globalThis.__agyPowertools?.status?.healthy)===false) && !globalThis.__agyNativeBootPending && !(globalThis.__agyCompatibilityError && globalThis.__agyCompatibilityBlocked!==false && globalThis.__agyCompatibilityErrorVersion===${JSON.stringify(pluginVersion)} && globalThis.__agyCompatibilityErrorBundleHash===${JSON.stringify(bundleHash)})){
globalThis.__agyBundleHash=${JSON.stringify(bundleHash)};
globalThis.__agyDefaultSettings=${JSON.stringify(DEFAULT_SETTINGS)};
globalThis.__agyInitialSettings=${JSON.stringify(settingsObj)};
globalThis.__agyFxRate=${JSON.stringify(resolvedFxRate)};
globalThis.__agyFxRates=${JSON.stringify(resolvedFxRates)};
globalThis.__agyCurrencyMeta=${JSON.stringify(CURRENCY_META)};
globalThis.__agyLanguages=${JSON.stringify(LANGUAGE_LABELS)};
globalThis.__agyProject=${JSON.stringify(projectInfo())};\nglobalThis.__agyPlatform=${JSON.stringify(process.platform)};\n(()=>{${dashboard}\n${cache}\n${cacheTtl}\n${accountHelpers}\nglobalThis.__agyCacheTtl={DEFAULT_CACHE_TTL_MS,CACHE_COOLING_THRESHOLD_MS,formatCountdownMmSs,computeCacheTtlState,estimateSessionQuotaShare};\nglobalThis.__agyDashboard={modelIdentity,timestampToMs,resolveWeeklyQuotaWindow,dateRange,summarizeRequests,subscriptionIdentity,cacheObservation,distributionModels,summarizeDevices,distributionDevices,projectIdentity,summarizeProjects,distributionProjects,annotateCacheAnomalies,isBufferedTailFlush,resolveRequestSpeed,robustPeakTps};\nglobalThis.__agyAccounts={resolveCurrentAccount,quotaGroupMeta,resolveModelQuotaGroup,accountBucketStatus,summarizeAccountQuota,formatRelativeTime,formatResetCountdown,formatCompactCountdown,accountInitials,selectAutoSwitchCandidate};})();\n${bindings}\nglobalThis.__agyNativeBootPending=true;\n(async function boot(){if(!document.head||!document.body||!globalThis.ReactDOM?.createRoot||!globalThis.createFileRoute){setTimeout(boot,100);return;}const finish=(resolved,scopeHookFailure)=>{globalThis.__agyNativeBindings=resolved.bindings;globalThis.__agyNativeBindingNames=resolved.names;globalThis.__agyScopeHookFailure=scopeHookFailure;delete globalThis.__agyCompatibilityError;delete globalThis.__agyCompatibilityErrorVersion;delete globalThis.__agyCompatibilityErrorBundleHash;delete globalThis.__agyCompatibilityErrorCount;delete globalThis.__agyCompatibilityBlocked;try{delete globalThis.__agyScopeExports;}catch{}(function({${aliases.join(',')}}){\n${scripts}\n})(resolved.bindings);};const recordCompatFailure=(message,hard)=>{const sameTarget=globalThis.__agyCompatibilityErrorVersion===${JSON.stringify(pluginVersion)}&&globalThis.__agyCompatibilityErrorBundleHash===${JSON.stringify(bundleHash)};const nextCount=sameTarget?(Number(globalThis.__agyCompatibilityErrorCount)||0)+1:1;globalThis.__agyCompatibilityError=message;globalThis.__agyCompatibilityErrorVersion=${JSON.stringify(pluginVersion)};globalThis.__agyCompatibilityErrorBundleHash=${JSON.stringify(bundleHash)};globalThis.__agyCompatibilityErrorCount=nextCount;globalThis.__agyCompatibilityBlocked=Boolean(hard||nextCount>=3);};const tryResolve=opts=>{globalThis.__agyPowertools?.dispose();return globalThis.__agyResolveNativeBindings(${JSON.stringify(declaredNames)},opts);};const hasOptionalHooks=()=>true;const hookVarsFor=names=>{const required=['resolve'].filter(key=>names[key]);const hookVars=required.map(key=>names[key]);return{required,hookVars};};const callBootHost=(method,extra={})=>new Promise((resolve,reject)=>{if(typeof globalThis.__agyPowertoolsHost!=='function'){reject(new Error('host unavailable'));return;}const reqId=-Math.floor(Math.random()*1e9+1);const prevRecv=globalThis.__agyPowertoolsReceive;let done=false;const cleanup=()=>{clearTimeout(timer);if(globalThis.__agyPowertoolsReceive===bootRecv)globalThis.__agyPowertoolsReceive=prevRecv;};const bootRecv=(id,payload)=>{if(id===reqId){if(done)return;done=true;cleanup();if(payload?.error)reject(new Error(payload.error));else resolve(payload);return;}if(typeof prevRecv==='function')return prevRecv(id,payload);};const timer=setTimeout(()=>{if(!done){done=true;cleanup();reject(new Error(method+' timeout'));}},15000);globalThis.__agyPowertoolsReceive=bootRecv;try{globalThis.__agyPowertoolsHost(JSON.stringify({id:reqId,method,...extra}));}catch(err){if(!done){done=true;cleanup();reject(err);}}});const saveHints=(closedScope,names)=>{if(typeof globalThis.__agyPowertoolsHost!=='function'||!names||typeof names!=='object')return;const resolvedNames=[...new Set(Object.values(names).filter(v=>typeof v==='string'&&v))];const{hookVars}=hookVarsFor(names);if(!resolvedNames.length)return;void callBootHost('native.saveBindingHints',{closedScope:Boolean(closedScope),resolvedNames,hookNames:hookVars}).catch(()=>{});};const installScopeHooks=async(names,preInstalled=null)=>{const{required,hookVars}=hookVarsFor(names);if(!hookVars.length)return;const already=preInstalled instanceof Set?preInstalled:new Set();const pendingVars=hookVars.filter(v=>!already.has(v));if(!pendingVars.length)return;try{const result=await callBootHost('native.installScopeHooks',{names:pendingVars});const installed=new Set([...already,...(result?.hooked||[]),...(result?.reused||[])]);const failed=required.filter(key=>result?.failed?.includes(names[key])||!installed.has(names[key]));if(failed.length)return{failed,reason:result?.reason||(result?.ok?'partial_install':'install_failed')};}catch(error){if(required.length)return{failed:required,reason:error?.message||String(error)};}};const runFullClosedBridge=firstError=>{let hard=false;return callBootHost('native.bridgeScope').then(async bridge=>{let resolved;try{resolved=tryResolve();}catch(error){if(bridge?.ok===false){const details=[bridge.reason,bridge.fastPathError].filter(Boolean).join(', ');throw new Error(error.message+(details?' ('+details+')':''),{cause:error});}hard=String(error?.message||'').startsWith('Antigravity compatibility:');throw error;}const scopeHookFailure=await installScopeHooks(resolved.names);if(!scopeHookFailure)saveHints(true,resolved.names);finish(resolved,scopeHookFailure);}).catch(err=>{try{delete globalThis.__agyScopeExports;}catch{}const msg=String(err?.message||'').startsWith('Antigravity compatibility:')?err.message:(firstError?.message||String(err?.message||err));recordCompatFailure(msg,hard);console.error(firstError||err,err);}).finally(()=>{delete globalThis.__agyNativeBootPending;});};const bindingHints=${readBindingHints?"(await callBootHost('native.getBindingHints').catch(()=>null))?.hints":'null'};if(bindingHints?.closedScope===true&&Array.isArray(bindingHints.resolvedNames)&&bindingHints.resolvedNames.length&&typeof globalThis.__agyPowertoolsHost==='function'){let shouldClearHints=false;callBootHost('native.bridgeAndHookFast',{exportNames:bindingHints.resolvedNames,hookNames:bindingHints.hookNames||[]}).then(async fast=>{if(!fast?.ok){if(fast?.reason==='no_exports')shouldClearHints=true;throw new Error(fast?.reason||'fast_bridge_failed');}shouldClearHints=true;const resolved=tryResolve({candidateNames:bindingHints.resolvedNames,skipGlobalEval:true});shouldClearHints=false;if(!hasOptionalHooks(resolved.names))throw new Error('missing_optional_scope_hooks');const preInstalled=new Set([...(fast.hooked||[]),...(fast.reused||[])]);const scopeHookFailure=await installScopeHooks(resolved.names,preInstalled);return{resolved,scopeHookFailure};}).then(({resolved,scopeHookFailure})=>{try{finish(resolved,scopeHookFailure);}finally{delete globalThis.__agyNativeBootPending;}},async fastErr=>{try{delete globalThis.__agyScopeExports;}catch{}if(shouldClearHints)await callBootHost('native.clearBindingHints').catch(()=>{});await runFullClosedBridge(fastErr);});return;}try{let resolved;if(bindingHints?.closedScope===false&&Array.isArray(bindingHints.resolvedNames)&&bindingHints.resolvedNames.length){try{const cached=tryResolve({candidateNames:bindingHints.resolvedNames});if(hasOptionalHooks(cached.names))resolved=cached;}catch{}}if(!resolved){resolved=tryResolve();saveHints(false,resolved.names);}finish(resolved);delete globalThis.__agyNativeBootPending;}catch(firstError){if(typeof globalThis.__agyPowertoolsHost!=='function'){recordCompatFailure(firstError.message,false);console.error(firstError);delete globalThis.__agyNativeBootPending;return;}void runFullClosedBridge(firstError);}})();\ntrue;\n}`;
}

const isTransientTimeoutError = error => {
  const name = error?.name || '';
  const code = error?.code || error?.cause?.code || '';
  return name === 'TimeoutError' || name === 'AbortError' || code === 'ABORT_ERR' || code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT';
};

export function startNativeIntegration({ parseSessionData, portFile, dataDir = join(homedir(),'.gemini','antigravity','plugin_data','ag-forge'), onStatus = console.log, onMissingDebugPort, onDebugPortReady, connect=connectCdp,discover=nativeDeclarations, remoteTelemetry, wsl = isWslEnvironment(), createCdpBridge = createWslCdpBridge, scheduleRelaunch = scheduleRelaunchWithDebugPort, verifyRelaunch = verifyRelaunchStarted, installUpdate = startUpdate, settings = createSettingsStore(dataDir), accountsStore, accountsVault, sshHostAccountsStore, fxStore, macLauncher, windowsLauncher, detectProxies: detectProxiesOverride, platform = process.platform, home, env = process.env, pluginDir = defaultPluginDir, forceReload = false }) {
  const bootBundle = loadNativeBundle();
  const expectedBundleHash = bootBundle.bundleHash;
  const bindingHintCache = createNativeBindingHintCache({ directory: join(dataDir, 'native-components') });
  const resolvedHome = home || installationPaths().home;
  const pricing = createPricingStore(dataDir, { home: resolvedHome, env });
  const fx = fxStore || createExchangeRateStore(dataDir, { home: resolvedHome, env });
  const quota = createQuotaTracker(dataDir);
  const updateChecks = createUpdateCheckStore(dataDir, { check: opts => checkForUpdates({ ...opts, home: resolvedHome }) });
  updateChecks.setChannel(settings.get().updateChannel);
  const readCodexQuota = createCodexQuotaReader({ home: resolvedHome, env });
  const codexQuotaEnabled = () => {
    const { enabled, overviewQuota, overviewCodexQuota } = settings.get();
    return enabled !== false && overviewQuota === true && overviewCodexQuota === true;
  };
  const updateComponentSettings = (update, options) => updateInstalledComponentSettings({ home, pluginDir, dataDir }, settings, update, options);
  let optionalComponentsMigrated = false;
  const proxySettingsChanged = (a, b) => (
    a?.proxyEnabled !== b?.proxyEnabled ||
    a?.proxyUrl !== b?.proxyUrl ||
    a?.proxyBypass !== b?.proxyBypass ||
    a?.proxyForceHttp1 !== b?.proxyForceHttp1 ||
    a?.proxyManageShortcuts !== b?.proxyManageShortcuts
  );
  const syncShortcutsForProxySettings = curSettings => {
    if (platform !== 'win32' || wsl || isRemoteSshEnvironment({ platform, env })) return null;
    try {
      const shouldManage = Boolean(curSettings?.proxyEnabled && curSettings?.proxyUrl && curSettings?.proxyManageShortcuts !== false);
      return syncManagedWindowsShortcuts({
        enabled: shouldManage,
        platform,
        home: resolvedHome,
        env,
        dataDir,
        pluginDir
      });
    } catch {
      return null;
    }
  };
  const remote = remoteTelemetry ?? createRemoteTelemetryBridge({ onStatus: message => status(message) });
  const sshAccounts = createSshAccountStore(dataDir);
  const sshQuotaTrackers = new Map();
  const sshQuotaFor = host => {
    const scope = sshHostScope(host);
    if (!sshQuotaTrackers.has(scope)) {
      sshQuotaTrackers.set(scope, createQuotaTracker(join(dataDir, 'ssh-quota', scope)));
    }
    return sshQuotaTrackers.get(scope);
  };
  const usageSync = createUsageSyncCoordinator({
    dataDir,
    appDataDirGetter: () => env.ANTIGRAVITY_APP_DATA_DIR || join(resolvedHome, '.gemini', 'antigravity'),
    settingsGetter: () => settings.get(),
    quotaTracker: quota,
    remoteBridge: remote,
    sshAccountStore: sshAccounts,
    env,
    home: resolvedHome
  });
  const macInspect = macLauncher?.inspect || inspectMacDirectLauncher;
  const macCreate = macLauncher?.create || createMacDirectLauncher;
  const macRemove = macLauncher?.remove || removeMacDirectLauncher;
  const macReveal = macLauncher?.reveal || revealMacDirectLauncher;
  const winInspect = windowsLauncher?.inspect || inspectWindowsDirectLauncher;
  const winCreate = windowsLauncher?.create || createWindowsDirectLauncher;
  const winRemove = windowsLauncher?.remove || removeWindowsDirectLauncher;
  const winReveal = windowsLauncher?.reveal || revealWindowsDirectLauncher;
  const runDetectLocalProxies = typeof detectProxiesOverride === 'function' ? detectProxiesOverride : detectLocalProxies;
  let wslBridge = null, usingWslBridge = false;
  let openWithCache = null, openWithCachedAt = 0;
  const listOpenWithApps = () => {
    const nowMs = Date.now();
    if (!openWithCache || nowMs - openWithCachedAt > 60000) {
      openWithCache = discoverOpenWithApps().map(({ id, label, kind, icon }) => ({ id, label, kind, icon }));
      openWithCachedAt = nowMs;
    }
    return openWithCache;
  };
  let switchTail = Promise.resolve();
  let switchRequested = false;
  let relaunchPendingUntil = 0;
  const switchBusyError = () => new Error('正在切换账号或重启 Antigravity，请稍候');
  const runSwitchExclusive = (operation, { switchRequest = false, waitForRelaunch = switchRequest } = {}) => {
    if (switchRequest && switchRequested) return Promise.reject(switchBusyError());
    if (switchRequest) switchRequested = true;
    const run = switchTail.then(() => {
      if (waitForRelaunch && Date.now() < relaunchPendingUntil) throw switchBusyError();
      return operation();
    }).finally(() => {
      if (switchRequest) switchRequested = false;
    });
    switchTail = run.catch(() => {});
    return run;
  };
  const runRelaunch = async (opts = {}) => {
    const scheduled = scheduleRelaunch({ dataDir, home: resolvedHome, env, platform, wsl, pluginDir, ...opts });
    const verified = await verifyRelaunch(scheduled, { dataDir });
    if (!verified?.scheduled || verified?.manualRestartRequired) {
      let manualCommand = '';
      try { manualCommand = manualLaunchCommand({ home: resolvedHome, env, platform, wsl }) || (verified?.target ? `"${verified.target}" --remote-debugging-port=0` : ''); } catch {}
      return {
        ...(verified || {}),
        scheduled: false,
        confirmed: false,
        manualRestartRequired: true,
        reason: verified?.reason || 'relaunch-blocked',
        manualCommand
      };
    }
    relaunchPendingUntil = Date.now() + 10000;
    return verified;
  };
  const triggerRelaunch = (opts = {}) => runSwitchExclusive(() => runRelaunch(opts), { switchRequest: true });
  // Account RPCs hold the lock over both preflight and relaunch. The account
  // store calls the unlocked inner launcher rather than acquiring it twice.
  const accounts = accountsStore || createAccountsStore(dataDir, {
    platform, env, home: resolvedHome, wsl, vault: accountsVault, relaunch: runRelaunch
  });
  const sshHostAccounts = sshHostAccountsStore || createSshHostAccountsManager(dataDir, {
    remote,
    sshAccountLedger: sshAccounts
  });
  const activePortFile = devToolsPortFile({ portFile, platform, env, home: resolvedHome, wsl });
  const clients = new Map();
  const canAutoSwitchSsh = async (host, credentialScopes) => {
    const windows = [...clients.values()].filter(client => client.sshHost || client.sshKind === 'ssh');
    const blocked = await Promise.all(windows.map(async client => {
      try {
        const result = await client.send('Runtime.evaluate', {
          expression: `(()=>{const adapter=globalThis.__agyNativeAdapter;const summaries=adapter?.store?.()?.getState?.()?.trajectorySummaries?.summaries;return adapter?.active&&summaries?adapter.runningConversationIds().length===0:false;})()`,
          returnByValue: true
        });
        if (result.result?.value === true && !result.exceptionDetails) return false;
      } catch { /* A window with unavailable status could still be running a turn. */ }
      if (!client.sshHost || client.sshHost === (host?.host ?? host) || !credentialScopes?.length) return true;
      try {
        const connection = client.sshConnection ?? remote.resolveConnection?.(client.sshHost, { liveWindow: true }) ?? client.sshHost;
        const other = await remote.accountInspect(connection);
        return !other?.credentialScopes?.length || other.credentialScopes.some(scope => credentialScopes.includes(scope));
      } catch {
        return true;
      }
    }));
    return !blocked.some(Boolean);
  };
  const localStateCache = new Map();
  const subagentStatsCache = new Map();
  const windowWorkspaces = new Map();
  const observeWindowWorkspace = (targetId, { conversationId = '', cwd = '' } = {}) => {
    const prev = windowWorkspaces.get(targetId);
    const nextConvId = typeof conversationId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(conversationId.trim()) ? conversationId.trim() : '';
    const nextCwd = typeof cwd === 'string' && cwd.trim()
      ? cwd.trim()
      : (prev && (!nextConvId || prev.conversationId === nextConvId) ? prev.cwd : '');
    windowWorkspaces.set(targetId, {
      conversationId: nextConvId || (prev?.conversationId || ''),
      cwd: nextCwd
    });
  };
  let stateRevSeq = 0;
  let stopped = false, polling = false, lastStatus = '', debugPortReached = false, lastPageTargets = [];
  const status = message => { if (message !== lastStatus) { lastStatus = message; onStatus(`[native-ui] ${message}`); } };
  const knownAccountCount = () => { try { return accounts.count?.() ?? accounts.list().accounts.length; } catch { return 0; } };
  let lastFxAttemptAt = 0;
  const FX_RETRY_COOLDOWN_MS = 5 * 60 * 1000;
  const readFxRates = () => (fx.getRates ? fx.getRates() : { ...DEFAULT_FX_RATES, CNY: fx.get().rate });
  const broadcastFxRate = (rate, rates) => {
    const validCny = isValidFxRate(rate, 'CNY');
    const validRates = Boolean(rates && typeof rates === 'object');
    if (!validCny && !validRates) return;
    const cnyVal = validCny ? rate : (validRates && isValidFxRate(rates.CNY, 'CNY') ? rates.CNY : null);
    for (const client of clients.values()) {
      void client.send('Runtime.evaluate', {
        expression: `globalThis.__agyPowertoolsSetFxRate?.(${JSON.stringify(cnyVal)},${JSON.stringify(validRates ? rates : null)})`
      }).catch(() => {});
    }
  };
  const triggerFxRefresh = ({ forceCooldown = false, force = false } = {}) => {
    const currency = settings.get().currency || 'USD';
    if (currency === 'USD') return;
    if (!force && !fx.isStale?.(currency)) return;
    const nowMs = Date.now();
    if (!force && !forceCooldown && lastFxAttemptAt > 0 && nowMs - lastFxAttemptAt < FX_RETRY_COOLDOWN_MS) return;
    lastFxAttemptAt = nowMs;
    const prevRates = readFxRates();
    void fx.refresh({ force, currency }).then(() => {
      if (stopped) return;
      const nextRates = readFxRates();
      const changed = FX_CURRENCIES.some(cur =>
        typeof nextRates[cur] === 'number' && Math.abs(nextRates[cur] - (prevRates[cur] ?? 0)) > 1e-6
      );
      if (changed) {
        broadcastFxRate(nextRates.CNY, nextRates);
      }
    }).catch(() => {});
  };
  triggerFxRefresh();
  const attach = async target => {
    const client = await connect(target.webSocketDebuggerUrl);
    const origin = new URL(target.url).origin;
    const contexts = new Set();
    let mainFrame;
    let contextRevision = 0;
    let dispatchBinding;
    const invalidateProbe = () => {
      contextRevision += 1;
      client.probeResolved = false;
      if (client.sshHost) {
        client.sshKind = 'ssh';
        client.sshHost = '';
        client.sshConnection = null;
      }
    };
    client.probeResolved = false;
    // Runtime.enable emits existing contexts before its response. Track them
    // immediately and install the RPC dispatcher only after verifying the hub.
    client.onEvent(event => {
      if (event.method === 'Runtime.executionContextCreated') {
        const context = event.params.context;
        if (context.origin === origin && context.auxData?.isDefault && context.auxData.frameId === mainFrame) {
          if (contexts.size && !contexts.has(context.id)) {
            contexts.clear();
            invalidateProbe();
          }
          contexts.add(context.id);
        }
        return;
      }
      if (event.method === 'Runtime.executionContextDestroyed') {
        if (contexts.delete(event.params.executionContextId)) invalidateProbe();
        return;
      }
      if (event.method === 'Runtime.executionContextsCleared') {
        contexts.clear();
        invalidateProbe();
        return;
      }
      return dispatchBinding?.(event);
    });
    const probeHost = async (contextId = contexts.values().next().value) => {
      const revision = contextRevision;
      const agent = await client.send('Runtime.evaluate', {
        expression: `(async()=>{const ua=navigator.userAgent||'';const ssh=globalThis.sshRemote;let sshHost='';if(ssh?.kind==='ssh'&&typeof ssh.getState==='function'){try{const st=await ssh.getState();if(typeof st?.currentHost==='string')sshHost=st.currentHost.trim();}catch{}}const isHub=location.origin===${JSON.stringify(origin)}&&Boolean(/Antigravity\\//.test(ua)||globalThis.electronNative||globalThis.sshRemote||globalThis.createFileRoute);return{ua,isHub,sshKind:ssh?.kind||'',sshHost,title:typeof document!=='undefined'?document.title||'':''};})()`,
        awaitPromise: true,
        returnByValue: true,
        ...(contextId === undefined ? {} : { contextId })
      });
      const probe = agent?.result?.value;
      if (agent?.exceptionDetails || probe?.isHub !== true || contextRevision !== revision) return;
      client.sshKind = String(probe.sshKind || '');
      client.sshHost = String(probe.sshHost || '').trim()
        || parseSshWindowTitle(probe.title)
        || parseSshWindowTitle(target.title);
      client.sshConnection = null;
      client.probeResolved = true;
      return probe;
    };
    let probe;
    try {
      mainFrame = (await client.send('Page.getFrameTree')).frameTree.frame.id;
      await client.send('Runtime.enable');
      for (let attempt = 0; attempt < 3 && !stopped; attempt += 1) {
        if (attempt) await delay(150);
        probe = await probeHost().catch(() => undefined);
        if (probe) break;
      }
    } catch (error) {
      client.socket.close();
      throw error;
    }
    if (!probe || !client.probeResolved || stopped) {
      client.socket.close();
      return;
    }
    const isSshWindow = () => Boolean(client.sshHost || client.sshKind === 'ssh');
    const windowConnection = () => {
      if (!client.sshHost) return '';
      if (!client.sshConnection) client.sshConnection = remote.resolveConnection?.(client.sshHost, { liveWindow: true }) ?? client.sshHost;
      return client.sshConnection;
    };
    const resolveHost = async () => {
      if (client.sshHost) return windowConnection();
      if (client.sshKind !== 'ssh') return '';
      try {
        const res = await client.send('Runtime.evaluate', {
          expression: `(async()=>{let sshHost='';const ssh=globalThis.sshRemote;if(ssh?.kind==='ssh'&&typeof ssh.getState==='function'){try{const st=await ssh.getState();if(typeof st?.currentHost==='string')sshHost=st.currentHost.trim();}catch{}}return{sshHost,title:typeof document!=='undefined'?document.title||'':''};})()`,
          awaitPromise: true,
          returnByValue: true
        });
        const v = res.result?.value;
        const found = (v && typeof v === 'object' && v.sshHost ? String(v.sshHost).trim() : '')
          || (v && typeof v === 'object' ? parseSshWindowTitle(v.title) : '');
        if (found) client.sshHost = found;
      } catch { /* Keep unresolved if renderer is navigating. */ }
      return windowConnection();
    };
    const sshStateCache = new Map();
    clients.set(target.id, client);
    client.socket.addEventListener('close', () => {
      windowWorkspaces.delete(target.id);
      if(clients.get(target.id)===client)clients.delete(target.id);
    });
    const resolveRequestWorkspace = req => {
      if (typeof req?.workspace === 'string' && req.workspace.trim()) return req.workspace.trim();
      const fallbackWs = windowWorkspaces.get(target.id)?.cwd || '';
      if (fallbackWs) return fallbackWs;
      const activeCid = typeof req?.conversationId === 'string' && req.conversationId.trim()
        ? req.conversationId.trim()
        : (windowWorkspaces.get(target.id)?.conversationId || '');
      if (activeCid) {
        try { return parseSessionData(activeCid, { includeSessions: false })?.workspace?.path || ''; } catch {}
      }
      return '';
    };
    dispatchBinding = async event => {
      if (event.method !== 'Runtime.bindingCalled') return;
      if (event.params.name !== '__agyPowertoolsHost') return;
      const contextId = event.params.executionContextId;
      if (!contexts.has(contextId)) return;
      let request;
      try { if (event.params.payload.length > 524288) return; request = JSON.parse(event.params.payload); } catch { return; }
      if (!Number.isInteger(request?.id)) return;
      let reply;
      try {
        const currentSettings = settings.get();
        const updateChannel = currentSettings?.updateChannel === 'beta' ? 'beta' : 'stable';
        if(!currentSettings.enabled&&!['native.bridgeScope','native.installScopeHooks','native.bridgeAndHookFast','native.getBindingHints','native.saveBindingHints','native.clearBindingHints','settings.get','settings.set','settings.reset','settings.export','settings.import','update.check','update.autoCheck','update.dismiss','update.install','update.status','update.localizeNotes','forge.status','forge.saveSettings','forge.action'].includes(request.method))throw new Error('AG Forge 已关闭');
        if (request.method === 'native.bridgeScope') {
          const prev = client.scopeBridgeLock || Promise.resolve();
          const job = prev.catch(() => {}).then(() => exportClosedBundleScope(client, { contextId, declaredNames: client.declaredNames }));
          client.scopeBridgeLock = job;
          reply = await job;
        }
        else if (request.method === 'native.bridgeAndHookFast') {
          const prev = client.scopeBridgeLock || Promise.resolve();
          const job = prev.catch(() => {}).then(() => bridgeAndHookClosedBundleScope(client, {
            contextId,
            exportNames: request.exportNames,
            hookNames: request.hookNames
          }));
          client.scopeBridgeLock = job;
          reply = await job;
        }
        else if (request.method === 'native.getBindingHints') {
          reply = { hints: bindingHintCache.read({
            cacheScope: client.bundleCacheScope,
            version: client.bundleVersion,
            sourceHash: client.bundleSourceHash,
            bindingsHash: bootBundle.bindingsHash
          }) };
        }
        else if (request.method === 'native.saveBindingHints') {
          const saved = client.bundleSourceHash
            ? bindingHintCache.write({
                cacheScope: client.bundleCacheScope,
                version: client.bundleVersion,
                sourceHash: client.bundleSourceHash,
                bindingsHash: bootBundle.bindingsHash,
                closedScope: request.closedScope === true,
                resolvedNames: request.resolvedNames,
                hookNames: request.hookNames
              })
            : false;
          reply = { ok: saved };
        }
        else if (request.method === 'native.clearBindingHints') {
          if (client.bundleVersion) {
            bindingHintCache.clear({ cacheScope: client.bundleCacheScope, version: client.bundleVersion });
          }
          reply = { ok: true };
        }
        else if (request.method === 'native.installScopeHooks') {
          const prev = client.scopeBridgeLock || Promise.resolve();
          const job = prev.catch(() => {}).then(() => installClosedBundleHooks(client, request.names, { contextId }));
          client.scopeBridgeLock = job;
          reply = await job;
        }
        else if (request.method === 'state') {
          const sshHost = await resolveHost();
          if (!sshHost && client.sshKind === 'ssh') throw new Error('正在识别 SSH 远端主机，请稍候重试');
          const pricingMode = currentSettings.pricingMode || 'standard';
          triggerFxRefresh();
          const fxRates = readFxRates();
          const fxRate = fxRates.CNY;
          if (sshHost) {
            const cid = request.conversationId;
            const key = JSON.stringify([sshHost, cid]);
            const previous = sshStateCache.get(key);
            const remoteReply = await remote.state(sshHost, {
              conversationId: cid,
              execution: request.execution,
              ...(previous ? { knownRev: previous.parsed.rev } : {})
            });
            if (remoteReply?.unchanged && (!previous || remoteReply.rev !== previous.parsed.rev)) {
              throw new Error('SSH 远端响应版本无效');
            }
            const parsed = remoteReply?.unchanged ? previous.parsed : remoteReply;
            const windowEmail = typeof request.accountKey === 'string' ? request.accountKey.trim().toLowerCase() : '';
            const now = Date.now();
            const observed = sshAccounts.observe(sshHost, {
              remoteAccount: parsed?.remoteAccount || null,
              remoteAccountTimeline: parsed?.remoteAccountTimeline || null,
              windowEmail,
              windowStartedAtMs: request.windowStartedAtMs,
              requests: parsed?.requests || null,
              now
            });
            const rates = pricing.get().rates;
            const date = new Date(now).toISOString().slice(0, 10);
            const fingerprint = JSON.stringify([parsed?.rev, currentSettings, rates, date, fxRates, observed.email]);
            let snapshot = previous;
            if (!previous || !parsed?.rev || previous.fingerprint !== fingerprint) {
              const { remoteAccountTimeline: _omitTimeline, rev: _omitRev, ...cleanParsed } = parsed || {};
              const payload = {
                ...pricedSession(cleanParsed, rates, currentSettings, date),
                fxRate,
                fxRates,
                ...(observed.email ? { remoteAccountEmail: observed.email } : {})
              };
              if (['running', 'canceling'].includes(payload.progress?.status)) {
                const progress = { ...payload.progress };
                if (Number.isFinite(progress.elapsedMs)) progress.startedAtMs = now - progress.elapsedMs;
                if (Number.isFinite(progress.phaseElapsedMs)) progress.phaseStartedAtMs = now - progress.phaseElapsedMs;
                if (Number.isFinite(progress.silentMs)) progress.silentSinceMs = now - progress.silentMs;
                payload.progress = progress;
              }
              snapshot = { parsed, fingerprint, payload, rev: ++stateRevSeq };
            }
            if (parsed?.rev) {
              sshStateCache.delete(key);
              sshStateCache.set(key, snapshot);
              if (sshStateCache.size > 16) sshStateCache.delete(sshStateCache.keys().next().value);
            }
            reply = request.knownRev === snapshot.rev
              ? { unchanged: true, conversationId: cid, stateRev: snapshot.rev }
              : { ...snapshot.payload, stateRev: snapshot.rev };
          } else {
            const cid = typeof request.conversationId === 'string' ? request.conversationId : '';
            const filesStamp = conversationStateFilesStamp(cid);
            const hasRealFiles = Boolean(filesStamp && filesStamp !== '0:0|0:0|0:0|0:0|0:0|0:0');
            const ex = request.execution && typeof request.execution === 'object' ? request.execution : null;
            const execStamp = ex ? JSON.stringify(ex) : '';
            const rates = pricing.get().rates;
            const date = new Date().toISOString().slice(0, 10);
            const fingerprint = hasRealFiles
              ? JSON.stringify([filesStamp, execStamp, pricingMode, date, fxRates])
              : '';
            const cached = hasRealFiles ? localStateCache.get(cid) : null;
            if (cid) {
              observeWindowWorkspace(target.id, {
                conversationId: cid,
                cwd: (typeof request.cwd === 'string' && request.cwd.trim())
                  ? request.cwd.trim()
                  : (cached?.payload?.workspace?.path || '')
              });
            }
            if (cached && cached.fingerprint === fingerprint && cached.rates === rates) {
              const previousSettings = cached.payload.settings;
              // Settings are normalized scalar values. A change needs a new reply revision,
              // even when the priced session itself can be reused.
              const settingsChanged = Object.keys(previousSettings).length !== Object.keys(currentSettings).length ||
                Object.keys(currentSettings).some(key => currentSettings[key] !== previousSettings[key]);
              if (settingsChanged) {
                cached.rev = ++stateRevSeq;
                cached.payload = { ...cached.payload, settings: currentSettings };
              }
              if (request.knownRev === cached.rev) {
                reply = { unchanged: true, conversationId: cid, stateRev: cached.rev };
              } else {
                reply = { ...cached.payload, settings: currentSettings, stateRev: cached.rev, fxRate, fxRates };
              }
            } else {
              const parsed = parseSessionData(cid, { includeSessions: false, strict: true, execution: request.execution });
              if (cid && parsed?.workspace?.path) {
                observeWindowWorkspace(target.id, { conversationId: cid, cwd: parsed.workspace.path });
              }
              const payload = { ...pricedSession(parsed, rates, currentSettings, date), fxRate, fxRates };
              // Local host and renderer share the same wall clock. Anchor the phase once per snapshot.
              if (payload.progress?.status === 'running' && Number.isFinite(payload.progress.phaseElapsedMs)) {
                payload.progress = { ...payload.progress, phaseStartedAtMs: Date.now() - payload.progress.phaseElapsedMs };
              }
              const rev = ++stateRevSeq;
              if (hasRealFiles) {
                localStateCache.delete(cid);
                localStateCache.set(cid, { fingerprint, rates, rev, payload });
                if (localStateCache.size > 16) localStateCache.delete(localStateCache.keys().next().value);
              }
              reply = { ...payload, stateRev: rev };
            }
          }
        }
        else if (request.method === 'subagents.stats') {
          const ids = Array.isArray(request.conversationIds)
            ? [...new Set(request.conversationIds.filter(id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id)))].slice(0, 64)
            : [];
          const rates = pricing.get().rates;
          const pricingMode = settings.get().pricingMode || 'standard';
          const items = {};
          const sshHost = await resolveHost();
          if (!sshHost && client.sshKind === 'ssh') {
            reply = { items };
          } else {
            const remoteSessions = sshHost && ids.length ? (await remote.subagents(sshHost, { conversationIds: ids }))?.sessions || {} : null;
            const appDataDir = getAppDataDir();
            const pricingStamp = remoteSessions ? '' : JSON.stringify([rates, pricingMode, new Date().toISOString().slice(0, 10)]);
            for (const id of ids) {
              try {
                let summary;
                if (remoteSessions) {
                  summary = summarizeSubagentSession(remoteSessions[id], rates, { pricingMode });
                } else {
                  const stamp = conversationStateFilesStamp(id, appDataDir);
                  const cacheKey = appDataDir + '\0' + id;
                  const cached = subagentStatsCache.get(cacheKey);
                  subagentStatsCache.delete(cacheKey);
                  if (cached?.stamp === stamp && cached.pricingStamp === pricingStamp) {
                    summary = cached.summary;
                    subagentStatsCache.set(cacheKey, cached);
                  } else {
                    const parsed = parseSessionData(id, { includeSessions: false, strict: true });
                    summary = summarizeSubagentSession(parsed, rates, { pricingMode });
                    if (summary && stamp !== '0:0|0:0|0:0|0:0|0:0|0:0') {
                      if (subagentStatsCache.size >= 128) subagentStatsCache.delete(subagentStatsCache.keys().next().value);
                      subagentStatsCache.set(cacheKey, { stamp, pricingStamp, summary });
                    }
                  }
                }
                if (summary && (summary.telemetry?.stepCount > 0 || summary.telemetry?.requestCount > 0 || summary.contextWindow?.usedTokens > 0)) {
                  items[id] = summary;
                }
              } catch { /* Skip unreadable or uninitialized subagent. */ }
            }
            reply = { items };
          }
        }
        else if (request.method === 'settings.get') reply = settings.get();
        else if (request.method === 'settings.set') {
          const prevSettings = settings.get();
          const nextPatch = request.settings && typeof request.settings === 'object' ? { ...request.settings } : request.settings;
          if (
            nextPatch &&
            nextPatch.proxyEnabled === true &&
            !prevSettings.proxyEnabled &&
            !Object.hasOwn(nextPatch, 'proxyBypass') &&
            prevSettings.proxyBypass === LEGACY_DEFAULT_PROXY_BYPASS
          ) {
            nextPatch.proxyBypass = upgradeDefaultProxyBypass(prevSettings.proxyBypass);
          }
          reply = await updateComponentSettings(() => settings.set(nextPatch));
          try { syncForgeWorkflowSettings(reply, { home: resolvedHome, env }); } catch {}
          updateChecks.setChannel(reply.updateChannel);
          if (proxySettingsChanged(prevSettings, reply)) {
            resetProxyAutoRelaunchCircuit(dataDir);
            syncShortcutsForProxySettings(reply);
          }
          if (reply.currency && reply.currency !== 'USD') triggerFxRefresh({ forceCooldown: true });
        }
        else if (request.method === 'settings.reset') {
          const prevSettings = settings.get();
          reply = await updateComponentSettings(() => settings.reset());
          try { syncForgeWorkflowSettings(reply, { home: resolvedHome, env }); } catch {}
          updateChecks.setChannel(reply.updateChannel);
          if (proxySettingsChanged(prevSettings, reply)) {
            resetProxyAutoRelaunchCircuit(dataDir);
            syncShortcutsForProxySettings(reply);
          }
        }
        else if (request.method === 'settings.export') {
          reply = exportSettingsPayload(settings.get(), { pluginVersion });
        }
        else if (request.method === 'settings.import') {
          const prevSettings = settings.get();
          const sanitized = sanitizeImportedSettings(request.payload);
          const nextSettings = await updateComponentSettings(() => settings.set(sanitized.patch));
          try { syncForgeWorkflowSettings(nextSettings, { home: resolvedHome, env }); } catch {}
          updateChecks.setChannel(nextSettings.updateChannel);
          if (proxySettingsChanged(prevSettings, nextSettings)) {
            resetProxyAutoRelaunchCircuit(dataDir);
            syncShortcutsForProxySettings(nextSettings);
          }
          if (nextSettings.currency && nextSettings.currency !== 'USD') triggerFxRefresh({ forceCooldown: true });
          reply = {
            settings: nextSettings,
            appliedCount: sanitized.appliedCount,
            importedKeys: sanitized.importedKeys,
            skippedKeys: sanitized.skippedKeys,
            strippedProxyAuth: sanitized.strippedProxyAuth
          };
        }
        else if (request.method === 'dashboard') {
          const sshHost = await resolveHost();
          if (!sshHost && client.sshKind === 'ssh') throw new Error('正在识别 SSH 远端主机，请稍候重试');
          const activeEmail = typeof request.accountKey === 'string' ? request.accountKey.trim().toLowerCase() : '';
          if (!sshHost && activeEmail && accounts.canRecordQuota(activeEmail, { multiAccountEnabled: settings.get().multiAccount })) {
            quota.recordAccount(activeEmail, Date.now(), { knownAccountCount: knownAccountCount() });
          }
          triggerFxRefresh();
          const force = request.force === true;
          if (!sshHost && force && settings.get().syncEnabled) {
            await usageSync.refreshPeers({ peerReadTimeoutMs: 1500 }).catch(() => {});
          }
          const data = sshHost
            ? await remote.dashboard(sshHost, { force })
            : usageSync.mergedDashboard({
                force,
                activeEmail,
                multiAccount: Boolean(settings.get().multiAccount),
                knownAccountCount: knownAccountCount()
              });
          const remoteAcctOpts = sshHost
            ? {
                remoteAccount: data?.remoteAccount || null,
                remoteAccountTimeline: Array.isArray(data?.remoteAccountTimeline) ? data.remoteAccountTimeline : null,
                now: Date.now()
              }
            : null;
          if (sshHost) {
            sshAccounts.observe(sshHost, {
              ...remoteAcctOpts,
              windowEmail: activeEmail,
              windowStartedAtMs: request.windowStartedAtMs,
              requests: data?.requests || null
            });
          }
          const prices=pricing.get();
          const pricingMode = settings.get().pricingMode || 'standard';
          const annotate = item => {
            if (sshHost) {
              const resolved = sshAccounts.resolveRequestEmail(sshHost, item);
              return resolved ? { ...item, accountEmail: resolved } : item;
            }
            return !item?.isRemotePeer ? { ...item, accountEmail: item.accountEmail || quota.emailAt(item.timestampMs) } : item;
          };
          const requests = data.requests.map(r => ({ ...annotate(r), costUsd: estimateCost(r, prices.rates, { pricingMode }) }));
          const resolvedActiveEmail = sshHost
            ? sshAccounts.activeEmail(sshHost)
            : activeEmail;
          const accountEmails = sshHost
            ? [...new Set([...sshAccounts.accounts(sshHost), ...requests.map(r => r.accountEmail).filter(Boolean)])]
            : [...new Set([...quota.accounts(), ...requests.map(r => r.accountEmail).filter(Boolean)])];
          const { remoteAccountTimeline: _omitRemoteTimeline, ...cleanData } = data || {};
          const dashFxRates = readFxRates();
          reply={
            ...cleanData,
            isRemoteSsh: Boolean(sshHost),
            fxRate: dashFxRates.CNY,
            fxRates: dashFxRates,
            pricing:{...prices,mode:pricingMode},
            quotaSamples:(sshHost ? sshQuotaFor(sshHost) : quota).samples(resolvedActiveEmail),
            accountEmails,
            activeAccountEmail:resolvedActiveEmail,
            devices: data.devices || [],
            localDevice: data.localDevice || null,
            syncStatus: data.syncStatus || null,
            requests,
            errors:(data.errors||[]).map(annotate)
          };
        }
        else if (request.method === 'update.check') {
          const started = updateChecks.setChannel(updateChannel);
          reply = await checkForUpdates({ currentVersion: pluginVersion, language: currentSettings.language, channel: updateChannel, home: resolvedHome });
          const active = updateChecks.setChannel(settings.get().updateChannel);
          if (started === active) updateChecks.recordResult(reply, { currentVersion: pluginVersion, channel: updateChannel, clientVersion: request.clientVersion });
          else reply = updateChecks.snapshot(pluginVersion, active.channel);
        }
        else if (request.method === 'update.autoCheck') {
          reply = await updateChecks.autoCheck({
            currentVersion: pluginVersion,
            clientVersion: typeof request.clientVersion === 'string' ? request.clientVersion : '',
            force: request.force === true,
            autoEnabled: currentSettings.autoCheckUpdates !== false,
            channel: updateChannel
          });
        }
        else if (request.method === 'update.localizeNotes') {
          const lang = typeof request.language === 'string' && request.language ? request.language : settings.get().language;
          reply = await updateChecks.localizeNotes({ version: request.version, language: lang, channel: updateChannel, home: resolvedHome });
        }
        else if (request.method === 'update.dismiss') {
          reply = updateChecks.dismiss(typeof request.version === 'string' ? request.version : '', pluginVersion, updateChannel);
        }
        else if (request.method === 'update.install') {
          const started = updateChecks.setChannel(updateChannel);
          try {
            reply = await installUpdate({ currentVersion: pluginVersion, expectedVersion: request.version, channel: updateChannel, home: resolvedHome });
          } catch (err) {
            if (err?.code === 'VERSION_CHANGED' && err.latestRelease) {
              const active = updateChecks.setChannel(settings.get().updateChannel);
              const latest = started === active ? err.latestRelease : updateChecks.snapshot(pluginVersion, active.channel);
              if (started === active) updateChecks.recordResult(latest, {
                currentVersion: pluginVersion,
                clientVersion: typeof request.clientVersion === 'string' ? request.clientVersion : '',
                channel: updateChannel
              });
              reply = { ok: false, status: 'failed', code: 'VERSION_CHANGED', latest, error: err.message };
            } else {
              throw err;
            }
          }
        }
        else if (request.method === 'update.status') {
          const st = updateStatus(resolvedHome, pluginVersion);
          reply = (st?.error || st?.status === 'failed' || st?.status === 'rolled-back')
            ? { ok: false, ...st }
            : st;
        }
        else if (request.method === 'pricing.refresh') {
          reply = await pricing.refresh();
          triggerFxRefresh({ force: true });
        }
        else if (request.method === 'quota.observe') {
          const currentSettings = settings.get();
          const multiAccountEnabled = Boolean(currentSettings.multiAccount);
          const accountKey = typeof request.accountKey === 'string' ? request.accountKey.trim().toLowerCase() : '';
          const sshHost = await resolveHost();
          if (sshHost || client.sshKind === 'ssh') {
            const canRecord = Boolean(sshHost && sshHostAccounts.canRecordQuota(sshHost, accountKey, { multiAccountEnabled }));
            if (!sshHost || (multiAccountEnabled && !canRecord)) {
              reply = { estimates: [], skipped: true };
            } else {
              const remoteDash = await remote.dashboard(sshHost, { force: request.force === true });
              const remoteRequests = Array.isArray(remoteDash?.requests) ? remoteDash.requests : [];
              const now = Date.now();
              const remoteAccountContext = {
                remoteAccount: remoteDash?.remoteAccount,
                remoteAccountTimeline: remoteDash?.remoteAccountTimeline,
                now
              };
              const observation = sshAccounts.observe(sshHost, { ...remoteAccountContext, windowEmail: accountKey, windowStartedAtMs: request.windowStartedAtMs, requests: remoteRequests });
              const quotaEmail = observation.email;
              if (accountKey && accountKey !== quotaEmail) {
                reply = { estimates: [], skipped: true };
              } else {
                reply = sshQuotaFor(sshHost).observe(
                  request.groups,
                  remoteRequests,
                  pricing.get().rates,
                  now,
                  quotaEmail,
                  {
                    resolveAccountEmail: item => sshAccounts.resolveRequestEmail(sshHost, item),
                    pricingMode: currentSettings.pricingMode || 'standard',
                    sharedQuotaPool: Boolean(currentSettings.syncSharedQuotaPool)
                  }
                );
              }
            }
          } else {
            const canRecord = accounts.canRecordQuota(accountKey, { multiAccountEnabled });
            if (multiAccountEnabled && !canRecord) {
              reply = { estimates: [], skipped: true };
            } else {
              reply = quota.observe(
                request.groups,
                usageSync.mergedDashboard({
                  maxAgeMs: request.force === true ? 0 : 5000,
                  activeEmail: accountKey,
                  multiAccount: multiAccountEnabled,
                  knownAccountCount: knownAccountCount()
                }).requests,
                pricing.get().rates,
                Date.now(),
                canRecord ? accountKey : '',
                {
                  knownAccountCount: knownAccountCount(),
                  pricingMode: currentSettings.pricingMode || 'standard',
                  sharedQuotaPool: Boolean(currentSettings.syncSharedQuotaPool)
                }
              );
            }
          }
        }
        else if (typeof request.method === 'string' && request.method.startsWith('accounts.')) {
          if (!settings.get().multiAccount) throw new Error('多账号切换未启用');
          let sshHost = '';
          let routingError = '正在识别 SSH 远端主机，请稍候重试';
          try {
            sshHost = await resolveHost();
          } catch (error) {
            if (!client.sshHost && client.sshKind !== 'ssh') throw error;
            routingError = error.message;
          }
          if (sshHost) {
            if (request.method === 'accounts.list') reply = await sshHostAccounts.list(sshHost);
            else if (request.method === 'accounts.syncActive') reply = await sshHostAccounts.syncActive(sshHost, request.snapshot, { windowStartedAtMs: request.windowStartedAtMs });
            else if (request.method === 'accounts.prepareAdd') reply = await sshHostAccounts.prepareAdd(sshHost, { pendingAlias: request.pendingAlias });
            else if (request.method === 'accounts.completeAdd') {
              reply = await sshHostAccounts.completeAdd(sshHost, {
                email: request.email,
                prevEmail: request.prevEmail,
                prevCredHash: request.prevCredHash,
                prevRefreshHash: request.prevRefreshHash,
                triggerRelaunch: request.relaunch !== false
              });
            }
            else if (request.method === 'accounts.switch') {
              reply = await sshHostAccounts.switchAccount(sshHost, request.accountId, {
                auto: request.auto === true,
                triggerRelaunch: request.relaunch !== false,
                canAutoSwitch: scopes => canAutoSwitchSsh(sshHost, scopes)
              });
            }
            else if (request.method === 'accounts.rename') reply = await sshHostAccounts.renameAccount(sshHost, request.accountId, request.alias);
            else if (request.method === 'accounts.setDisabled') reply = await sshHostAccounts.setDisabled(sshHost, request.accountId, request.disabled);
            else if (request.method === 'accounts.reorder') reply = await sshHostAccounts.reorderAccounts(sshHost, request.orderedIds);
            else if (request.method === 'accounts.refreshCredentials') reply = await sshHostAccounts.refreshCredentials(sshHost, { accountId: request.accountId || '' });
            else if (request.method === 'accounts.refreshLocalQuotas') reply = await sshHostAccounts.refreshLocalQuotas(sshHost, { accountId: request.accountId || '' });
            else if (request.method === 'accounts.remove') reply = await sshHostAccounts.removeAccount(sshHost, request.accountId);
            else if (request.method === 'accounts.autoSwitchCandidate') reply = await sshHostAccounts.pickAutoSwitch(sshHost, request.depletedGroupKey, {
              activeModel: typeof request.activeModel === 'string' ? request.activeModel : '',
              autoSwitchQuotaGroup: AUTO_SWITCH_QUOTA_GROUPS.includes(request.autoSwitchQuotaGroup) ? request.autoSwitchQuotaGroup : (settings.get().autoSwitchQuotaGroup || 'any'),
              canAutoSwitch: scopes => canAutoSwitchSsh(sshHost, scopes)
            });
            else throw new Error('不支持的操作');
          } else if (client.sshHost || client.sshKind === 'ssh') {
            if (request.method === 'accounts.list' || request.method === 'accounts.syncActive') {
              reply = { isRemoteSsh: true, sshHost: client.sshHost || '', sshManaged: false, activeId: '', accounts: [], vaultSupported: false, vaultReason: routingError };
            } else if (request.method === 'accounts.autoSwitchCandidate') {
              reply = { candidate: null, candidates: [], cooldownRemainingMs: 0, isRemoteSsh: true, sshHost: '', sshManaged: false };
            } else {
              throw new Error(routingError);
            }
          }
          else if (request.method === 'accounts.list') reply = await (accounts.listAsync?.() ?? accounts.list());
          else if (request.method === 'accounts.syncActive') {
            reply = await runSwitchExclusive(async () => {
              const synced = await (accounts.syncActiveAsync?.(request.snapshot) ?? accounts.syncActive(request.snapshot));
              if (synced?.canRecordQuota && synced.confirmedQuotaEmail) {
                quota.recordAccount(synced.confirmedQuotaEmail, Date.now(), { knownAccountCount: synced.accounts?.length || knownAccountCount() });
              }
              return synced;
            });
          }
          else if (request.method === 'accounts.prepareAdd') reply = await runSwitchExclusive(() => accounts.prepareAdd({ pendingAlias: request.pendingAlias }), { waitForRelaunch: true });
          else if (request.method === 'accounts.completeAdd') {
            reply = await runSwitchExclusive(() => accounts.completeAdd({
              email: request.email,
              prevEmail: request.prevEmail,
              prevCredHash: request.prevCredHash,
              prevRefreshHash: request.prevRefreshHash,
              triggerRelaunch: request.relaunch !== false
            }), { switchRequest: true });
          }
          else if (request.method === 'accounts.switch') {
            reply = await runSwitchExclusive(() => accounts.switchAccount(request.accountId, { auto: request.auto === true, triggerRelaunch: request.relaunch !== false }), { switchRequest: true });
          }
          else if (request.method === 'accounts.rename') reply = await runSwitchExclusive(() => accounts.renameAccount(request.accountId, request.alias));
          else if (request.method === 'accounts.setDisabled') reply = await runSwitchExclusive(() => accounts.setDisabled(request.accountId, request.disabled));
          else if (request.method === 'accounts.reorder') reply = await runSwitchExclusive(() => accounts.reorderAccounts(request.orderedIds));
          else if (request.method === 'accounts.refreshCredentials') reply = await runSwitchExclusive(() => {
            const opts = { accountId: request.accountId || '' };
            return accounts.refreshCredentialsAsync?.(opts) ?? accounts.refreshCredentials(opts);
          });
          else if (request.method === 'accounts.refreshLocalQuotas') reply = await runSwitchExclusive(() => accounts.refreshLocalQuotas({ accountId: request.accountId || '' }));
          else if (request.method === 'accounts.remove') reply = await runSwitchExclusive(() => accounts.removeAccount(request.accountId));
          else if (request.method === 'accounts.autoSwitchCandidate') reply = accounts.pickAutoSwitch(request.depletedGroupKey, {
            activeModel: typeof request.activeModel === 'string' ? request.activeModel : '',
            autoSwitchQuotaGroup: AUTO_SWITCH_QUOTA_GROUPS.includes(request.autoSwitchQuotaGroup) ? request.autoSwitchQuotaGroup : (settings.get().autoSwitchQuotaGroup || 'any')
          });
          else throw new Error('不支持的操作');
        }
        else if (request.method === 'proxy.status') {
          const remoteSsh = isRemoteSshEnvironment() || isSshWindow();
          reply = {
            ...inspectProxyRuntime(settings.get(), process.env),
            isRemoteSsh: remoteSsh,
            canRelaunch: !remoteSsh,
            relaunching: Date.now() < relaunchPendingUntil,
            autoRelaunchState: inspectProxyAutoRelaunchState(dataDir)
          };
        }
        else if (request.method === 'proxy.detect') {
          if (isRemoteSshEnvironment() || isSshWindow()) {
            reply = { ok: false, code: 'SSH_UNSUPPORTED' };
          } else {
            reply = await runDetectLocalProxies();
          }
        }
        else if (request.method === 'proxy.test') {
          const targetUrl = typeof request.proxyUrl === 'string' ? request.proxyUrl : settings.get().proxyUrl;
          const probed = await probeProxyConnectivity(targetUrl);
          reply = { ok: probed.ok, reachable: probed.reachable, tunnelOk: probed.tunnelOk, latencyMs: probed.latencyMs, statusCode: probed.statusCode, url: probed.url, message: probed.error || '' };
        }
        else if (request.method === 'proxy.relaunch') {
          if (isRemoteSshEnvironment()) throw new Error('SSH 远端模式不支持重启本地客户端');
          const current = settings.get();
          if (current.proxyEnabled && current.proxyUrl && request.force !== true) {
            const portCheck = await checkProxyPortOpen(current.proxyUrl, 900);
            if (!portCheck.ok) {
              reply = { ok: false, portUnreachable: true, message: portCheck.error, host: portCheck.host, port: portCheck.port };
            } else {
              resetProxyAutoRelaunchCircuit(dataDir);
              const res = await triggerRelaunch();
              reply = {
                ok: Boolean(res.scheduled),
                relaunching: Boolean(res.scheduled),
                manualRestartRequired: Boolean(res.manualRestartRequired),
                reason: res.reason || '',
                manualCommand: res.manualCommand || '',
                proxyActive: Boolean(res.proxyActive)
              };
            }
          } else {
            resetProxyAutoRelaunchCircuit(dataDir);
            const res = await triggerRelaunch();
            reply = {
              ok: Boolean(res.scheduled),
              relaunching: Boolean(res.scheduled),
              manualRestartRequired: Boolean(res.manualRestartRequired),
              reason: res.reason || '',
              manualCommand: res.manualCommand || '',
              proxyActive: Boolean(res.proxyActive)
            };
          }
        }
        else if (request.method === 'launcher.macStatus') {
          reply = macInspect({ home: resolvedHome, dataDir, pluginDir, platform });
        }
        else if (request.method === 'launcher.macCreate') {
          reply = macCreate({ home: resolvedHome, dataDir, pluginDir, nodePath: process.execPath, platform });
        }
        else if (request.method === 'launcher.macRemove') {
          reply = macRemove({ home: resolvedHome, dataDir, platform });
        }
        else if (request.method === 'launcher.macReveal') {
          reply = macReveal({ home: resolvedHome, platform });
        }
        else if (request.method === 'launcher.windowsDirectStatus') {
          reply = {
            ...winInspect({ platform, home: resolvedHome, env, dataDir, pluginDir }),
            managedShortcuts: inspectManagedWindowsShortcuts({ platform, home: resolvedHome, env, dataDir })
          };
        }
        else if (request.method === 'launcher.windowsManagedSync') {
          const cur = settings.get();
          const wantEnabled = typeof request.enabled === 'boolean'
            ? request.enabled
            : Boolean(cur.proxyEnabled && cur.proxyUrl && cur.proxyManageShortcuts !== false);
          const syncRes = syncManagedWindowsShortcuts({
            enabled: wantEnabled,
            platform,
            home: resolvedHome,
            env,
            dataDir,
            pluginDir
          });
          reply = {
            ...syncRes,
            managedShortcuts: inspectManagedWindowsShortcuts({ platform, home: resolvedHome, env, dataDir })
          };
        }
        else if (request.method === 'launcher.windowsDirectCreate') {
          reply = winCreate({ platform, home: resolvedHome, env, dataDir, pluginDir });
        }
        else if (request.method === 'launcher.windowsDirectRemove') {
          reply = winRemove({ platform, home: resolvedHome, env, dataDir });
        }
        else if (request.method === 'launcher.windowsDirectReveal') {
          reply = winReveal({ platform, home: resolvedHome, env, dataDir });
        }
        else if (typeof request.method === 'string' && request.method.startsWith('file.')) {
          if (!currentSettings.fileContextMenu) throw new Error('文件右键菜单已关闭');
          if (!client.probeResolved) {
            await probeHost(contextId).catch(() => undefined);
            if (!client.probeResolved || !contexts.has(contextId)) throw new Error('正在识别文件所在的窗口，请稍候重试');
          }
          const remoteFiles = isSshWindow() || isRemoteSshEnvironment({ platform, env, wsl });
          switch (request.method) {
            case 'file.openWithList':
              reply = remoteFiles ? { ok: true, sshUnsupported: true, apps: [] } : { ok: true, apps: listOpenWithApps() };
              break;
            case 'file.path':
              reply = { ok: true, path: remoteFiles ? resolveRemotePosixPath(request.uri) : await resolveVerifiedLocalFilePath(request.uri) };
              break;
            case 'file.attach': {
              if (!remoteFiles) {
                reply = await readLocalFileForAttach(request.uri);
                break;
              }
              const remotePath = resolveRemotePosixPath(request.uri);
              const name = remotePath.split('/').filter(Boolean).pop() || remotePath;
              const isDirectory = Boolean(request.isDirectory);
              reply = { ok: true, mode: 'mention', kind: isDirectory ? 'directory' : 'file', uri: String(request.uri || '').trim(), path: remotePath, name, isDirectory };
              break;
            }
            default:
              if (remoteFiles) throw new Error('SSH 远端文件暂不支持在本地直接打开，请使用“复制路径”');
              if (request.method === 'file.open') reply = await openLocalFile(request.uri, { action: 'open' });
              else if (request.method === 'file.reveal') reply = await openLocalFile(request.uri, { action: 'reveal' });
              else if (request.method === 'file.copy') reply = await copyLocalFile(request.uri);
              else if (request.method === 'file.openWith') {
                reply = await openFileWithApp(request.uri, request.appId, {
                  line: request.line ?? null,
                  column: request.column ?? null
                });
              } else throw new Error('不支持的操作');
          }
        }
        else if (request.method === 'sync.status') {
          if (isSshWindow()) throw new Error('Multi-device sync configuration is not supported in remote SSH windows');
          reply = await usageSync.status({ peerReadTimeoutMs: 3000 });
        }
        else if (request.method === 'sync.run') {
          if (isSshWindow()) throw new Error('Multi-device sync configuration is not supported in remote SSH windows');
          const syncSettings = settings.get();
          reply = await usageSync.syncNow({
            activeEmail: typeof request.accountKey === 'string' ? request.accountKey.trim().toLowerCase() : '',
            forceSsh: request.forceSsh !== false,
            forceDashboard: true,
            multiAccount: Boolean(syncSettings.multiAccount),
            knownAccountCount: knownAccountCount()
          });
        }
        else if (request.method === 'codexQuota.read') {
          const allowed = () => !isSshWindow() && !isRemoteSshEnvironment({ platform, env, wsl }) && codexQuotaEnabled();
          const codexQuota = allowed() ? await readCodexQuota({ force: request.force === true }) : null;
          reply = { codexQuota: allowed() ? codexQuota : null };
        }
        else if (request.method === 'forge.status') {
          const targetWs = resolveRequestWorkspace(request);
          reply = getForgeStatus(targetWs, { home: resolvedHome, dataDir, env, pluginRoot: pluginDir });
        }
        else if (request.method === 'forge.saveSettings') {
          const patch = request.settings && typeof request.settings === 'object' && !Array.isArray(request.settings)
            ? request.settings
            : Object.fromEntries(
                ['sessionProbeEnabled', 'compactThreshold', 'workflowMode', 'strictSingleAgent1x',
                 'forgeSessionProbeEnabled', 'forgeCompactThreshold', 'forgeWorkflowMode']
                  .filter(k => Object.hasOwn(request, k))
                  .map(k => [k, request[k]])
              );
          reply = saveForgeWorkflowSettings({ settingsStore: settings, patch, home: resolvedHome, dataDir, env });
        }
        else if (request.method === 'forge.action') {
          const action = typeof request.action === 'string' ? request.action.trim() : '';
          const targetWs = resolveRequestWorkspace(request);
          reply = await runForgeAction({ action, workspace: targetWs, pluginRoot: pluginDir, env, home: resolvedHome });
        }
        else throw new Error('不支持的操作');
      } catch (error) { reply = { error: error.message, ...(error?.code ? { errorCode: String(error.code) } : {}) }; }
      try {
        await client.send('Runtime.evaluate', {
          expression: `globalThis.__agyPowertoolsReceive?.(${JSON.stringify(request.id)},${JSON.stringify(reply)})`,
          contextId: event.params.executionContextId
        });
      } catch { /* Navigation invalidates the old context. */ }
    };
    await Promise.all([
      client.send('Runtime.addBinding', { name: '__agyPowertoolsHost' }),
      client.send('Page.enable')
    ]);
    const version = String(probe.ua || '').match(/Antigravity\/([0-9.]+)/)?.[1] || 'unknown';
    const fallbackFetch = async (_origin, reqHeaders = {}) => {
      const fetchInit = reqHeaders && Object.keys(reqHeaders).length ? `,${JSON.stringify({ headers: reqHeaders })}` : '';
      const fetched = await client.send('Runtime.evaluate', {
        expression: `fetch('/main.js'${fetchInit}).then(async r=>({status:r.status,source:r.ok?await r.text():'',headers:{etag:r.headers.get('etag')||undefined,'last-modified':r.headers.get('last-modified')||undefined}}))`,
        awaitPromise: true, returnByValue: true
      });
      if (fetched.exceptionDetails || !fetched.result?.value) throw new Error('页面上下文读取原生界面组件失败');
      return fetched.result.value;
    };
    const isRemoteTarget = Boolean(client.sshHost || client.sshKind === 'ssh');
    const cacheScope = isRemoteTarget ? 'ssh' : platform;
    client.declaredNames = await discover(origin, {
      version,
      fallbackFetch,
      ...(isRemoteTarget ? { cacheScope: 'ssh', preferFallback: true } : usingWslBridge ? { preferFallback: true } : {})
    });
    client.bundleVersion = version;
    client.bundleCacheScope = cacheScope;
    client.bundleSourceHash = typeof client.declaredNames?.sourceHash === 'string' ? client.declaredNames.sourceHash : '';
    const curAttach = settings.get();
    const attachFxRates = readFxRates();
    const source = nativeSource(origin,client.declaredNames,{dataDir,settingsObj:curAttach,fxRate:attachFxRates.CNY,fxRates:attachFxRates,bundle:bootBundle,readBindingHints:Boolean(client.bundleSourceHash)});
    client.origin = origin;
    client.endpoint=target.webSocketDebuggerUrl;
    if (forceReload) {
      await client.send('Runtime.evaluate', { expression: 'try { delete globalThis.__agyNativeBootPending; delete globalThis.__agyCompatibilityError; delete globalThis.__agyCompatibilityErrorVersion; delete globalThis.__agyCompatibilityErrorBundleHash; delete globalThis.__agyCompatibilityErrorCount; delete globalThis.__agyCompatibilityBlocked; globalThis.__agyPowertools?.dispose(); } catch {}' }).catch(() => {});
    }
    const [installed, result] = await Promise.all([
      client.send('Page.addScriptToEvaluateOnNewDocument', { source }),
      client.send('Runtime.evaluate', { expression: source })
    ]);
    client.scriptId = installed.identifier;
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    status('已接入原生输入框');
  };
  const poll = async () => {
    if (stopped || polling) return;
    polling = true;
    try {
      const port = Number(readFileSync(activePortFile, 'utf8').split('\n')[0]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('调试端口不可用');
      let targets;
      let directErr = null;
      if (!usingWslBridge) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(wsl ? 1500 : 5000) });
          if (res.ok === false) throw new Error(`调试接口返回异常 (${res.status})`);
          targets = await res.json();
        } catch (err) {
          directErr = err;
          if (!wsl) throw err;
        }
      }
      if (!targets && wsl) {
        try {
          if (!wslBridge) wslBridge = createCdpBridge();
          const ep = await wslBridge.endpointFor(port);
          const res = await fetch(`http://${ep.host}:${ep.port}/json/list`, { signal: AbortSignal.timeout(5000) });
          if (res.ok === false) throw new Error(`调试接口返回异常 (${res.status})`);
          const rawTargets = await res.json();
          if (!Array.isArray(rawTargets)) throw new Error('调试接口返回格式异常');
          targets = wslBridge.rewriteTargets(rawTargets, port);
          usingWslBridge = true;
        } catch (bridgeErr) {
          usingWslBridge = false;
          throw directErr || bridgeErr;
        }
      }
      if (!Array.isArray(targets)) throw new Error('调试接口返回格式异常');
      if (!debugPortReached) {
        debugPortReached = true;
        if (!clients.size) coldPollIndex = 0;
      }
      try { onDebugPortReady?.(); } catch {}
      const hubs = targets.filter(t => isHubTarget(t) || (isLoopbackPage(t) && clients.get(t.id)?.origin === new URL(t.url).origin));
      lastPageTargets = targets.filter(isLoopbackPage).map(t => ({ title: String(t.title || ''), matched: hubs.includes(t) }));
      for (const target of hubs) {
        let client = clients.get(target.id);
        try {
          if(client&&(client.origin!==new URL(target.url).origin||client.endpoint!==target.webSocketDebuggerUrl)){
            client.socket.close();clients.delete(target.id);client=null;
          }
          if (!client) await attach(target);
          else {
            // A live CDP connection does not guarantee that its renderer survived.
            const result = await client.send('Runtime.evaluate', {
              expression: `location.origin===${JSON.stringify(client.origin)} ? ({restore:(!globalThis.__agyPowertools||globalThis.__agyPowertools.version!==${JSON.stringify(pluginVersion)}||globalThis.__agyPowertools.bundleHash!==${JSON.stringify(expectedBundleHash)}||(globalThis.__agyPowertools.status?.renderHealthy??globalThis.__agyPowertools.status?.healthy)===false) && !globalThis.__agyNativeBootPending && !globalThis.__agyPowertoolsPending && !(globalThis.__agyCompatibilityError && globalThis.__agyCompatibilityBlocked!==false && globalThis.__agyCompatibilityErrorVersion===${JSON.stringify(pluginVersion)} && globalThis.__agyCompatibilityErrorBundleHash===${JSON.stringify(expectedBundleHash)}) && document.readyState!=='loading'}) : null`,
              returnByValue: true
            });
            const v = result.result?.value;
            if (v?.restore) {
              const cur = settings.get();
              const restoreFxRates = readFxRates();
              const restored = await client.send('Runtime.evaluate', { expression: nativeSource(client.origin,client.declaredNames,{dataDir,settingsObj:cur,fxRate:restoreFxRates.CNY,fxRates:restoreFxRates,bundle:bootBundle,readBindingHints:Boolean(client.bundleSourceHash)}), returnByValue: true });
              if (restored.exceptionDetails) throw new Error(restored.exceptionDetails.text);
              if (restored.result?.value === true) status('已恢复原生输入框控件');
            }
          }
        } catch (error) { clients.get(target.id)?.socket.close(); clients.delete(target.id); status(error.message); }
      }
      const ids = new Set(hubs.map(t => t.id));
      for (const [id, client] of clients) if (!ids.has(id)) { client.socket.close(); clients.delete(id); }
      if (!hubs.length) status('等待 Antigravity 窗口');
    } catch (error) {
      status('等待 Antigravity 本地调试接口');
      if (!debugPortReached && !clients.size && !isTransientTimeoutError(error)) {
        const nowMs = Date.now();
        if (!lastMissingPortNotifyAt || nowMs - lastMissingPortNotifyAt >= 4000) {
          lastMissingPortNotifyAt = nowMs;
          try { onMissingDebugPort?.(); } catch {}
        }
      }
    }
    finally { polling = false; }
  };
  // An older update worker can still deploy a full bundle with a legacy receipt.
  // Retry after it releases the maintenance lock, without holding up sidecar startup.
  const pollAndMigrateComponents = () => {
    if (!optionalComponentsMigrated) {
      void updateComponentSettings(() => settings.get(), { legacyOnly: true })
        .then(() => { optionalComponentsMigrated = true; }, () => {});
    }
    return poll();
  };
  const COLD_POLL_DELAYS_MS = [250, 500, 1000, 2000, 4000];
  let coldPollIndex = 0;
  let lastMissingPortNotifyAt = 0;
  let timer = null;
  const scheduleNextPoll = () => {
    if (stopped) return;
    if (clients.size > 0) coldPollIndex = 0;
    const delayMs = clients.size > 0
      ? 4000
      : COLD_POLL_DELAYS_MS[Math.min(coldPollIndex++, COLD_POLL_DELAYS_MS.length - 1)];
    timer = setTimeout(() => {
      timer = null;
      if (stopped) return;
      void pollAndMigrateComponents().finally(scheduleNextPoll);
    }, delayMs);
  };
  const initialPoll = pollAndMigrateComponents();
  void initialPoll.finally(scheduleNextPoll);
  const stop = async ({purge=false}={}) => {
    stopped = true;
    if (timer !== null) { clearTimeout(timer); timer = null; }
    for (const client of clients.values()) {
      try {
        await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId });
        if(purge)await client.send('Runtime.evaluate',{expression:`(async()=>{if(location.pathname==='/ag-forge'||location.pathname==='/powertools')await globalThis.__agyNativeAdapter?.router()?.navigate({to:'/customizations'});localStorage.removeItem('agy-powertools-language');})()`,awaitPromise:true});
        await client.send('Runtime.evaluate', { expression: 'globalThis.__agyPowertools?.dispose()' });
      } catch {}
      client.socket.close();
    }
    clients.clear();
    await wslBridge?.close?.();
    wslBridge = null;
    await remote?.close?.();
  };
  stop.ready=initialPoll;
  stop.check=poll;
  stop.health=async()=>{
    await initialPoll;
    let compatibilityError='',clientVersion='',anyHealthy=false;
    const windows=[];
    for(const client of clients.values()){
      try{
        const result=await client.send('Runtime.evaluate',{
          expression:`({version:globalThis.__agyPowertools?.version,bundleHash:globalThis.__agyPowertools?.bundleHash||'',healthy:globalThis.__agyPowertools?.status?.healthy,mounted:globalThis.__agyPowertools?.status?.mounted,conversationId:globalThis.__agyPowertools?.status?.conversationId||'',compatibilityError:globalThis.__agyCompatibilityError||'',scopeHookFailure:globalThis.__agyPowertools?.status?.scopeHookFailure,clientVersion:navigator.userAgent.match(/Antigravity\\/([0-9.]+)/)?.[1]||''})`,
          returnByValue:true
        });
        const v=result.result?.value;
        if(v?.clientVersion&&!clientVersion)clientVersion=String(v.clientVersion);
        const winHealthy=Boolean(v?.version===pluginVersion&&v?.bundleHash===expectedBundleHash&&v?.healthy);
        if(winHealthy)anyHealthy=true;
        else if(v?.compatibilityError&&!compatibilityError)compatibilityError=String(v.compatibilityError);
        windows.push({
          sshHost:client.sshHost||null,
          healthy:winHealthy,
          bundleHash:String(v?.bundleHash||''),
          mounted:Number(v?.mounted)||0,
          conversationId:String(v?.conversationId||''),
          ...(v?.scopeHookFailure ? {scopeHookFailure:v.scopeHookFailure} : {})
        });
      }catch{}
    }
    return{healthy:anyHealthy,bundleHash:expectedBundleHash,compatibilityError:anyHealthy?'':compatibilityError,clientVersion,connected:clients.size>0,windows,pageTargets:lastPageTargets};
  };
  return stop;
}
