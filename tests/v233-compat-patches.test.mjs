import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { isHubTarget, nativeSource } from '../plugins/ag-forge/lib/native-host.mjs';
import { readLocalBundle } from '../plugins/ag-forge/lib/native-cache.mjs';
import { getLocalePack, SUPPORTED_LANGUAGES } from '../plugins/ag-forge/lib/locales/index.mjs';
import { buildCleanTargetEnv, runRelaunchWorkerCli } from '../plugins/ag-forge/lib/relaunch-worker.mjs';
import { renderAuxPaneHtml } from '../plugins/ag-forge/lib/sidecar-ui.mjs';
import { parseUpdateFocus, readProgress } from '../plugins/ag-forge/lib/progress.mjs';
import { createPricingStore, estimateCost } from '../plugins/ag-forge/lib/pricing.mjs';
import { createQuotaTracker } from '../plugins/ag-forge/lib/quota.mjs';
import { modelIdentity } from '../plugins/ag-forge/lib/dashboard.mjs';
import { collectPackage } from '../plugins/ag-forge/lib/package.mjs';

test('v2.3.3 P1-A: nativeSource compiles cleanly, hooks nativeContextMenu, and tracks renderHealthy', () => {
  const src = nativeSource('https://127.0.0.1:42100', ['HC', 'Uy'], {
    settingsObj: { enabled: true, language: 'zh-CN' },
    readBindingHints: true
  });
  assert.doesNotThrow(() => new vm.Script(src), 'nativeSource must be syntactically valid JS');
  assert.ok(src.includes('names.nativeContextMenu'), 'hookVarsFor must include nativeContextMenu');
  assert.ok(src.includes('renderHealthy'), 'restore guard must check renderHealthy');
  assert.ok(src.includes('readCachedNativeQuotaSummary'), 'cached quota reader must be bundled');
  assert.ok(src.includes("options?.path||'/ag-forge'"), 'AG Forge /ag-forge route factory must be preserved');
});

test('v2.43 P1-B: i18n stays lean trilingual, localizes v2.43 labels/patterns, and yields when native chrome.i18n matches', () => {
  const i18nSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-i18n.js', import.meta.url), 'utf8');
  let mockNativeLocale = 'en';
  const sandbox = {
    globalThis: {},
    chrome: { i18n: { getUILanguage: () => mockNativeLocale } },
    document: {
      body: null,
      createTreeWalker: () => ({ nextNode: () => null }),
      querySelectorAll: () => []
    },
    NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    MutationObserver: class { observe() {} disconnect() {} },
    localStorage: { getItem: () => null, setItem: () => {} }
  };
  sandbox.globalThis = sandbox;
  sandbox.__agyInitialSettings = { enabled: true, language: 'zh-CN' };
  vm.runInNewContext(i18nSrc, sandbox);

  assert.deepEqual([...SUPPORTED_LANGUAGES], ['zh-CN', 'zh-TW', 'en']);
  assert.equal(getLocalePack('fr'), null);
  assert.equal(sandbox.__agyI18n.t('Fork in Current Folder', 'zh-CN'), '在当前文件夹创建分支');
  assert.equal(sandbox.__agyI18n.t('Fork in New Git Worktree', 'zh-CN'), '在新 Git 工作树创建分支');
  assert.equal(sandbox.__agyI18n.t('Customize Sidebar', 'zh-CN'), '自定义侧栏');
  assert.equal(sandbox.__agyI18n.t('Turn 113 of 113', 'zh-CN'), '第 113 / 113 轮');
  assert.equal(sandbox.__agyI18n.t('3/3 steps. Show plan', 'zh-CN'), '3/3 步 | 查看计划');

  assert.equal(sandbox.__agyLocalization.nativeUiAlreadyLocalized('zh-CN'), false);
  mockNativeLocale = 'zh-CN';
  assert.equal(sandbox.__agyLocalization.nativeUiAlreadyLocalized('zh-CN'), true);
  assert.equal(sandbox.__agyLocalization.nativeUiAlreadyLocalized('en'), false);
});

test('v2.3.3 P1-C: relaunch-worker double-forks on AGY_RELAUNCH_DETACH_SELF and scrubs case-mixed proxy env', async () => {
  const spawned = [];
  let exitedWith = null;
  let ranJob = false;

  const code = await runRelaunchWorkerCli('C:\\worker.mjs', {
    jobPath: 'C:\\job.json',
    platform: 'win32',
    env: { AGY_RELAUNCH_DETACH_SELF: '1', PATH: 'C:\\Windows' },
    execPath: 'C:\\node.exe',
    spawnProcess(cmd, args, opts) {
      spawned.push({ cmd, args, opts });
      return { pid: 4321, once() {}, unref() {} };
    },
    async runJob() { ranJob = true; return { ok: true }; },
    exitProcess(c) { exitedWith = c; return c; }
  });

  assert.equal(code, 0);
  assert.equal(exitedWith, 0);
  assert.equal(ranJob, false);
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].opts.detached, true);
  assert.equal(spawned[0].opts.env.AGY_RELAUNCH_DETACH_SELF, undefined);

  const cleaned = buildCleanTargetEnv(
    {
      http_proxy: 'http://old-lower:1',
      HTTP_PROXY: 'http://old-upper:2',
      AGY_RELAUNCH_DETACH_SELF: '1',
      AGY_UPDATE_DETACH_SELF: '1',
      GODEBUG: 'http2client=0',
      KEEP_ME: 'ok'
    },
    {
      proxyEnabled: true,
      forceHttp1: true,
      proxyEnv: { HTTP_PROXY: 'http://127.0.0.1:7897', HTTPS_PROXY: 'http://127.0.0.1:7897' }
    }
  );
  assert.equal(cleaned.http_proxy, undefined);
  assert.equal(cleaned.HTTP_PROXY, 'http://127.0.0.1:7897');
  assert.equal(cleaned.AGY_RELAUNCH_DETACH_SELF, undefined);
  assert.equal(cleaned.AGY_UPDATE_DETACH_SELF, undefined);
  assert.equal(cleaned.KEEP_ME, 'ok');
});

test('v2.3.3 P1-D: sidecar-ui pauses background polling when hidden and backs off on dead ports', () => {
  const html = renderAuxPaneHtml({ version: '2.3.3', language: 'zh-CN' });
  assert.ok(html.includes('statusPollErrorLimit'), 'must define dead-port backoff limit');
  assert.ok(html.includes('document.hidden'), 'must pause polling when document is hidden');
  assert.ok(html.includes('visibilitychange'), 'must resume polling on visibilitychange');
  assert.ok(html.includes('codegraph_init'), 'must preserve AG Forge engine actions');
});

test('v2.3.3 P2-A: progress parses update_focus and tracks active parallel tool without meta-tool masking', () => {
  const steps = [
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      tool_calls: [{ name: 'default_api:update_focus', args: { focus: '"Analyzing v2.39 compatibility"' } }]
    },
    {
      step_index: 3,
      type: 'PLANNER_RESPONSE',
      tool_calls: [{ name: 'update_focus', args: { focus: 'Running unit tests' } }]
    }
  ];
  assert.equal(parseUpdateFocus(steps, 1), 'Running unit tests');
  assert.equal(parseUpdateFocus(steps, 4), '');

  const dir = mkdtempSync(join(tmpdir(), 'ag-forge-prog-'));
  try {
    const now = 1_700_000_050_000;
    const turns = [{
      turnNumber: 1,
      stepIndexStart: 1,
      stepIndexEnd: 3,
      status: 'running',
      startedAtMs: now - 10_000,
      toolCallCount: 2,
      toolCalls: [
        {
          id: 'step-3-tool-0',
          toolName: 'run_command',
          callId: 'call-cmd-1',
          itemLabel: 'Run npm test',
          detailTitle: 'npm test',
          groupKey: 'command',
          startedAtIso: new Date(now - 4000).toISOString(),
          completedAtIso: null,
          durationMs: null
        },
        {
          id: 'step-3-tool-1',
          toolName: 'update_focus',
          callId: 'call-focus-2',
          itemLabel: 'update_focus',
          detailTitle: 'update_focus',
          groupKey: 'other',
          startedAtIso: new Date(now - 2000).toISOString(),
          completedAtIso: null,
          durationMs: null
        }
      ]
    }];
    const prog = readProgress(dir, 'conv-1', turns, steps, now, null, {
      conversationId: 'conv-1',
      status: 2,
      turnStartStepIndex: 1,
      live: {
        lastCase: 'runCommand',
        lastStatus: 2,
        activeToolName: 'run_command',
        activeToolCallId: 'call-cmd-1',
        toolName: 'run_command'
      }
    });
    assert.equal(prog.focus, 'Running unit tests');
    assert.equal(prog.phase, 'tool');
    assert.equal(prog.phaseDetail, 'Run npm test');
    assert.equal(prog.phaseElapsedMs, 4000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('v2.3.3 P2-B: pricing distinguishes flash vs flash-lite and quota handles partial pricing & 100% reset clamp', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ag-forge-quota-'));
  try {
    const store = createPricingStore(dir);
    const rates = store.get().rates;
    const flashCost = estimateCost({ model: 'Gemini 3.5 Flash', inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }, rates);
    const liteCost = estimateCost({ model: 'Gemini 3.5 Flash Lite', inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }, rates);
    const heliumCost = estimateCost({ model: 'Gemini Helium High', inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }, rates);
    const orchHeliumCost = estimateCost({ model: 'Orchestrator (Helium)', inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }, rates);
    const neonBareCost = estimateCost({ model: 'Gemini Neon Extra High', inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }, rates);
    assert.equal(flashCost, 1.5);
    assert.equal(liteCost, 0.3);
    assert.equal(heliumCost, 2);
    assert.equal(orchHeliumCost, 2);
    assert.equal(neonBareCost, 3);
    assert.deepEqual(modelIdentity('Orchestrator (Gemini 4 Helium)'), { id: 'gemini-pro-orchestrator-helium', effort: '' });
    assert.deepEqual(modelIdentity('Orchestrator (Gemini Helium)'), { id: 'gemini-pro-orchestrator-helium', effort: '' });

    const bundle = collectPackage(fileURLToPath(new URL('../plugins/ag-forge', import.meta.url)));
    const paths = new Set(bundle.files.map(f => f.path));
    assert.ok(paths.has('fast/mcp-server.mjs'), 'collectPackage must include fast/mcp-server.mjs');
    assert.ok(paths.has('scripts/ag-run.cmd'), 'collectPackage must include scripts/ag-run.cmd');
    assert.ok(!paths.has('scripts/hook_host_guard.py'), 'collectPackage must not include retired Python hooks');

    const tracker = createQuotaTracker(dir);
    const t0 = 1_750_000_000_000;
    const resetMs = t0 + 7 * 24 * 60 * 60 * 1000;

    // 1) Observe 100% full cycle marker at t0
    tracker.observe(
      [{ displayName: 'Gemini Models', buckets: [{ bucketId: 'gemini_weekly', window: 'weekly', remainingFraction: 1, resetTimeMs: resetMs }] }],
      [],
      rates,
      t0,
      'user@example.com'
    );

    // 2) Observe usage after t0: 1 old request BEFORE fullMarker (must be clamped out!)
    //    + 4 priced requests + 1 small unpriced request (<10% tokens => partialPricing: true, estimateUsd still computed!)
    const requests = [
      { model: 'Gemini 4 Neon', timestampMs: t0 - 60_000, durationMs: 1000, inputTokens: 9_000_000, cacheReadTokens: 0, outputTokens: 0 },
      { model: 'Gemini 4 Neon', timestampMs: t0 + 10_000, durationMs: 1000, inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 },
      { model: 'Gemini 4 Neon', timestampMs: t0 + 20_000, durationMs: 1000, inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 },
      { model: 'Gemini 4 Neon', timestampMs: t0 + 30_000, durationMs: 1000, inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 },
      { model: 'Gemini 4 Neon', timestampMs: t0 + 40_000, durationMs: 1000, inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 },
      { model: 'Gemini 99 Mystery', timestampMs: t0 + 50_000, durationMs: 1000, inputTokens: 100_000, cacheReadTokens: 0, outputTokens: 0 }
    ];
    const out = tracker.observe(
      [{ displayName: 'Gemini Models', buckets: [{ bucketId: 'gemini_weekly', window: 'weekly', remainingFraction: 0.9, resetTimeMs: resetMs }] }],
      requests,
      rates,
      t0 + 60_000,
      'user@example.com'
    );
    const est = out.estimates.find(e => e.bucketId === 'gemini_weekly');
    assert.ok(est, 'estimate must exist');
    assert.equal(est.cycleStartMs, t0, 'cycleStartMs must clamp to 100% full marker');
    assert.equal(est.observedRequests, 5, 'request before 100% full marker must be excluded');
    assert.equal(est.partialPricing, true, 'minor unpriced request should flag partialPricing');
    // 4 priced requests * 1M * $3 = $12 over 0.1 delta => $120 estimate (not null!)
    assert.ok(Math.abs(est.estimateUsd - 120) < 1e-6, `expected $120, got ${est.estimateUsd}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('v2.3.6: restores AG Forge QuickPopover and titlebarQuickPanel without third-party CSS hacks while keeping idle green aura', () => {
  const uiSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-ui.js', import.meta.url), 'utf8');
  const panelsSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-panels.js', import.meta.url), 'utf8');
  const settingsSrc = readFileSync(new URL('../plugins/ag-forge/lib/settings.mjs', import.meta.url), 'utf8');

  assert.ok(panelsSrc.includes('function QuickPopover('), 'native-panels.js must include QuickPopover');
  assert.ok(panelsSrc.includes('titlebarQuickPanel'), 'native-panels.js must expose titlebarQuickPanel setting');
  assert.ok(uiSrc.includes("renderRoot('titlebar-quick'"), 'native-ui.js must mount titlebar-quick popover');
  assert.ok(settingsSrc.includes('titlebarQuickPanel: true'), 'settings.mjs must default titlebarQuickPanel to true');

  for (const forbidden of [
    'data-agy-forge-clean-chrome',
    '#composer-status-bar',
    '#ag-context-meter',
    '#ag-om-main-capsule-host',
    '#ag-topbar-share-btn',
    '.ag-composer-glow-canvas'
  ]) {
    assert.ok(!uiSrc.includes(forbidden), `native-ui.js must not contain third-party CSS hack ${forbidden}`);
    assert.ok(!panelsSrc.includes(forbidden), `native-panels.js must not contain third-party CSS hack ${forbidden}`);
    assert.ok(!settingsSrc.includes(forbidden), `settings.mjs must not contain ${forbidden}`);
  }

  assert.ok(uiSrc.includes("kind === 'titlebar-quick'") && uiSrc.includes('compareDocumentPosition(before) & 4'), 'titlebar-quick must avoid DOM ping-pong reordering when already placed before anchor');
  assert.ok(
    uiSrc.includes("const auraState = !showAura\n        ? null\n        : isRunningNow\n          ? 'running'\n          : 'completed';")
    || uiSrc.includes("const auraState = !showAura\r\n        ? null\r\n        : isRunningNow\r\n          ? 'running'\r\n          : 'completed';"),
    'composer status aura must stay green (completed) whenever idle/not running'
  );
});

test('v2.40/2.41 compat: isHubTarget and readLocalBundle support loopback http & https while rejecting non-loopback', async () => {
  assert.equal(isHubTarget({ type: 'page', title: 'Workspace - Antigravity', url: 'http://127.0.0.1:55662/c/abc' }), true);
  assert.equal(isHubTarget({ type: 'page', title: 'Workspace - Antigravity', url: 'https://127.0.0.1:42100/c/abc' }), true);
  assert.equal(isHubTarget({ type: 'page', title: 'Workspace - Antigravity', url: 'http://localhost:55662/ag-forge' }), true);
  assert.equal(isHubTarget({ type: 'page', title: 'Evil - Antigravity', url: 'https://example.com/c/abc' }), false);
  assert.equal(isHubTarget({ type: 'page', title: 'File - Antigravity', url: 'file:///C:/index.html' }), false);

  assert.throws(() => readLocalBundle('https://example.com'), /只支持本机界面/);

  const server = http.createServer((req, res) => {
    if (req.url === '/main.js') {
      res.writeHead(200, { 'content-type': 'application/javascript', etag: '"v240"' });
      res.end('function demo(){return 1;}');
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const res = await readLocalBundle(`http://127.0.0.1:${port}`);
    assert.equal(res.status, 200);
    assert.equal(res.source, 'function demo(){return 1;}');
    assert.equal(res.headers.etag, '"v240"');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('v2.41 compat: native-bindings supports CompactTooltip + localized sidebarItems and nativeSource blocks compat re-inject loops', () => {
  const bindingsSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-bindings.js', import.meta.url), 'utf8');
  const buildCtx = ({ tooltipName = 'CompactTooltip', legacySidebar = false, includeBothTooltips = false } = {}) => {
    const tooltip = () => null;
    tooltip.displayName = tooltipName;
    const extras = {};
    if (includeBothTooltips) {
      const legacyTip = () => null;
      legacyTip.displayName = 'CompactTooltipBaseUi';
      extras.LegacyTip = legacyTip;
    }
    const cloneFn = () => ({});
    const sidebarFn = legacySidebar
      ? () => ({ onlyShowFirstFewConvos: 1, key: 'show-more-1', label: 'See all (3)' })
      : () => ({ onlyShowFirstFewConvos: 1, key: 'show-more-1', type:"show-more" });
    const ctx = vm.createContext({
      React: {},
      createFileRoute: () => opts => opts,
      HC: () => ({ defaultOpen: 1, matchTriggerWidth: 1, disableMobileSheet: 1 }),
      IC: () => ({ startDragTracking: 1, tag: 'popover-trigger-element', asChild: 1 }),
      JC: () => ({ arrowNavigable: 1, matchTriggerWidth: 1, scrollContainerClassName: 1 }),
      KC: () => ({ asChild: 1, isMobile: 1, setIsOpen: 1 }),
      GC: () => ({ tooltipPlace: 1, secondaryAction: 1, id: 'main-row-trigger' }),
      Uy: () => ({ paddingClassName: 1, computedAriaLabel: 1, asChild: 1 }),
      XP: () => ({ onCheckedChange: 1, 'aria-describedby': 1, role:"switch" }),
      UP: ({label:l}) => ({ l, rightElement: 1, extraContent: 1, descriptionId: 1 }),
      QJc: ({label:l,placeholder:p,onChange:c}) => ({ l, p, c, rightElement: 1, extraContent: 1, descriptionId: 1 }),
      TP: () => 'agy-card bg-transparent rounded-xl border border-border overflow-hidden divide-y divide-border',
      VP: () => ({ headerRight: 1, defaultCollapsed: 1, forceExpanded: 1 }),
      dq: ({name:n}) => ({ n, cls: 'google-symbols', Icon: 1 }),
      k0: ({trigger:t}) => ({ t, triggerVisible: 1, onCollapseComplete: 1, defaultExpanded: 1 }),
      NewTip: tooltip,
      kT: () => ({ ownsHighlight: 1, onHighlightExit: 1, onSearchQueryChange: 1 }),
      lT: () => ({ asChild: 1, openOnHover: 1, closeDelay: 1, attr: "data-no-drag" }),
      mT: () => ({ collisionBoundary: 1, pad: 1, alignOffset: 1, keepMounted: 1 }),
      nT: () => ({ highlighted: 1, selected: 1, action: 1, description: 1, managedHighlight: 1 }),
      HU: x => x?.sourceTrajectoryStepInfo?.stepIndex,
      cloneFn,
      resolveFn: (a, checkpointConfig=void 0) => { const x=cloneFn(schemaObj.CascadeConfigSchema,a); return [lookupCustomModelInfo, customModelInfoOverride, checkpointConfig, x]; },
      segmentFn: () => ({ getStepRendererConfig: 1, hasBeenCollapsed: 1, leadingSteps: 1 }),
      menuFn: function m(a,{onRenameClick:r,onRestoreClick:s,onCreateGroup:g}){return [a,r,s,g];},
      schemaObj: { CascadeConfigSchema: {} },
      sidebarFn,
      Wb: () => { const o = Object.create(null); o.$typeName='x'; return [o.members, 'oneof']; },
      IJ: s => ({ _dirtyElements: 1, _dirtyLeaves: 1, _parsed: !0, v: JSON.parse(s) }),
      LN: x => JSON.stringify({ version:1, contextScope: x, chunk: { case: 1 } }),
      ...extras
    });
    // Ensure IJ and LN source text matches exact minified markers
    ctx.IJ = new Function('s', 's._dirtyElements;s._dirtyLeaves;s._parsed=!0;return JSON.parse(s);');
    ctx.LN = new Function('x', 'return JSON.stringify({version:1,contextScope:x,chunk:x.chunk.case});');
    ctx.globalThis = ctx;
    vm.runInContext(bindingsSrc, ctx);
    return ctx.__agyResolveNativeBindings();
  };

  const r241 = buildCtx({ tooltipName: 'CompactTooltip', legacySidebar: false });
  assert.equal(r241.names.Sy, 'NewTip');
  assert.equal(r241.names.UP, 'UP');
  assert.equal(r241.names.menu, undefined);
  assert.equal(r241.names.sidebarItems, undefined);

  const rBoth = buildCtx({ tooltipName: 'CompactTooltip', legacySidebar: true, includeBothTooltips: true });
  assert.equal(rBoth.names.Sy, 'LegacyTip');

  const src = nativeSource('http://127.0.0.1:55662', ['HC', 'Uy'], { settingsObj: { enabled: true, language: 'zh-CN' } });
  assert.doesNotThrow(() => new vm.Script(src), 'nativeSource with http loopback origin must compile cleanly');
  assert.ok(src.includes('__agyCompatibilityBlocked'), 'nativeSource must guard against compat error re-inject loops');
  assert.ok(src.includes('recordCompatFailure'), 'nativeSource must record compat failure counts');
});

test('v2.43 native deduplication: removed conflicting theme presets, sidebar monitor, responseBranch, keepTurnOutline, and efficientIO at source', () => {
  const uiSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-ui.js', import.meta.url), 'utf8');
  const panelsSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-panels.js', import.meta.url), 'utf8');
  const settingsSrc = readFileSync(new URL('../plugins/ag-forge/lib/settings.mjs', import.meta.url), 'utf8');
  const hostSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-host.mjs', import.meta.url), 'utf8');

  for (const sym of [
    'uiThemePreset',
    '__agyThemePresets',
    'native-sidebar-monitor',
    'sidebarRunningGroup',
    'sidebarRunningBeam',
    'sidebarProjectLimit',
    'responseBranch',
    'ResponseActions',
    'keepTurnOutline',
    'efficientIO',
    'composerWorkingBeam',
    'composerQuotaHalo',
    'OverviewPinButton',
    'pinOverview'
  ]) {
    assert.ok(!uiSrc.includes(sym), `native-ui.js must not contain ${sym}`);
    assert.ok(!panelsSrc.includes(sym), `native-panels.js must not contain ${sym}`);
    assert.ok(!settingsSrc.includes(sym), `settings.mjs must not contain ${sym}`);
    assert.ok(!hostSrc.includes(sym), `native-host.mjs must not contain ${sym}`);
  }
  assert.ok(uiSrc.includes('const AURA_PALETTES =') && uiSrc.includes('function buildRoundedCardPath('), 'ComposerStatusAura helpers must remain defined');
});

test('v2.43 regression: overviewHostPanel is declared before resolveOverviewHost and Settings() renders all categories without ReferenceError', () => {
  const uiSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-ui.js', import.meta.url), 'utf8');
  const panelsSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-panels.js', import.meta.url), 'utf8');

  const mountCallIdx = uiSrc.indexOf('const { panel: overview, contentHost } = resolveOverviewHost(');
  assert.ok(mountCallIdx > 0, 'resolveOverviewHost call must exist in native-ui.js');
  const beforeCall = uiSrc.slice(Math.max(0, mountCallIdx - 220), mountCallIdx);
  assert.ok(
    beforeCall.includes("const overviewHostPanel = document.querySelector('[data-testid=\"overview-panel\"]');"),
    'overviewHostPanel must be declared right before resolveOverviewHost(...)'
  );

  const runSettings = (opts, initialCat = 'general') => {
    let stateIdx = 0;
    const states = [];
    const el = () => ({
      dataset: {},
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {},
      removeAttribute() {},
      getAttribute: () => null,
      append() {},
      appendChild() {},
      remove() {},
      addEventListener() {},
      removeEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
      contains: () => false,
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 })
    });
    const R = {
      Fragment: Symbol('Fragment'),
      createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
      useState: init => {
        const idx = stateIdx++;
        if (!(idx in states)) {
          states[idx] = typeof init === 'function' ? init() : init;
        }
        return [states[idx], v => { states[idx] = typeof v === 'function' ? v(states[idx]) : v; }];
      },
      useSyncExternalStore: (_sub, getSnap) => getSnap(),
      useEffect: () => {},
      useLayoutEffect: () => {},
      useMemo: fn => fn(),
      useCallback: fn => fn,
      useRef: init => ({ current: init }),
      useId: () => 'test-id',
      createContext: d => ({ Provider: ({ children }) => children, _default: d }),
      useContext: ctx => ctx?._default
    };
    const comp = tag => props => ({ tag, props });
    const ctx = vm.createContext({
      React: R,
      globalThis: null,
      document: { head: el(), body: el(), documentElement: el(), createElement: el, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {} },
      window: { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) },
      location: { pathname: '/ag-forge', origin: 'http://127.0.0.1:0', href: 'http://127.0.0.1:0/ag-forge' },
      navigator: { platform: 'Win32', userAgent: 'Mozilla/5.0 Windows' },
      localStorage: { getItem: k => (k === 'agy_powertools_settings_cat' ? initialCat : null), setItem() {}, removeItem() {} },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      setTimeout: () => 0,
      clearTimeout() {},
      requestAnimationFrame: () => 0,
      cancelAnimationFrame() {},
      console,
      URL,
      Map,
      Set,
      WeakMap,
      Promise,
      Date,
      Math,
      JSON,
      Object,
      Array,
      String,
      Number,
      Boolean,
      RegExp,
      Error,
      Symbol,
      parseInt,
      parseFloat,
      isFinite,
      isNaN,
      Uy: comp('Uy'),
      XP: comp('XP'),
      UP: comp('UP'),
      TP: comp('TP'),
      VP: comp('VP'),
      dq: comp('dq'),
      Sy: comp('Sy'),
      k0: comp('k0'),
      HC: comp('HC'),
      IC: comp('IC'),
      JC: comp('JC'),
      KC: comp('KC'),
      GC: comp('GC'),
      kT: comp('kT'),
      lT: comp('lT'),
      mT: comp('mT'),
      nT: comp('nT'),
      um: comp('um')
    });
    ctx.globalThis = ctx;
    vm.runInContext(panelsSrc, ctx);
    const panels = ctx.__agyPanels({
      options: () => opts,
      subscribe: () => () => {},
      revision: () => 0,
      snapshot: () => null,
      state: () => ({ contextWindow: { maxTokens: 200000 } }),
      settingsError: () => '',
      change: async () => {},
      t: s => s,
      uiText: (zh, en) => (opts.language === 'en' ? en : zh),
      toTw: s => s,
      platform: 'win32',
      adapter: { router: () => ({ navigate: async () => {} }) }
    });
    stateIdx = 0;
    const tree = panels.Settings();
    assert.ok(tree && typeof tree === 'object', 'Settings() must return a valid element tree');
    const visit = node => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const c of node) visit(c); return; }
      if (Array.isArray(node.children)) { for (const c of node.children) visit(c); }
    };
    visit(tree);
    return tree;
  };

  runSettings({ enabled: false, language: 'zh-CN' }, 'general');

  const allOn = {
    enabled: true,
    language: 'zh-CN',
    userBubbleTint: true,
    userBubblePreset: 'slate',
    userBubbleColor: '#2F75C3',
    userBubbleStrength: 25,
    titlebarQuickPanel: true,
    composerStatusAura: true,
    composerEffortBar: true,
    contextRing: true,
    speedStats: true,
    composerQuota: true,
    progress: true,
    progressOrb: true,
    overviewQuota: true,
    overviewCodexQuota: true,
    timing: true,
    toolDetails: true,
    autoAllow: true,
    pasteCollapse: true,
    pasteCollapseThreshold: 2000,
    sidebarFolderDrop: true,
    autoSwitchAccount: true,
    multiAccount: true,
    betaThinkingTranslate: true,
    betaThinkingEngine: 'free',
    betaThinkingDisplay: 'replace',
    betaThinkingTrigger: 'auto',
    betaSidebarTitleTranslate: true,
    betaComposerPredict: true,
    externalSubagents: true
  };
  for (const cat of ['general', 'beams', 'features', 'accounts', 'plugins', 'system', 'beta']) {
    assert.doesNotThrow(() => runSettings(allOn, cat), `Settings() category "${cat}" must render without error`);
  }
});
