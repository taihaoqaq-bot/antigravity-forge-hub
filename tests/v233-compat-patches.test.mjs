import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

import { nativeSource } from '../plugins/ag-forge/lib/native-host.mjs';
import { getLocalePack, SUPPORTED_LANGUAGES } from '../plugins/ag-forge/lib/locales/index.mjs';
import { buildCleanTargetEnv, runRelaunchWorkerCli } from '../plugins/ag-forge/lib/relaunch-worker.mjs';
import { renderAuxPaneHtml } from '../plugins/ag-forge/lib/sidecar-ui.mjs';
import { parseUpdateFocus, readProgress } from '../plugins/ag-forge/lib/progress.mjs';
import { createPricingStore, estimateCost } from '../plugins/ag-forge/lib/pricing.mjs';
import { createQuotaTracker } from '../plugins/ag-forge/lib/quota.mjs';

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

test('v2.3.3 P1-B: i18n localizes v2.38/2.39 start-screen greetings, personas, and Fork menu across all 13 languages', () => {
  const i18nSrc = readFileSync(new URL('../plugins/ag-forge/lib/native-i18n.js', import.meta.url), 'utf8');
  const sandbox = {
    globalThis: {},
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

  assert.equal(sandbox.__agyI18n.t('Fork in Current Folder', 'zh-CN'), '在当前文件夹创建分支');
  assert.equal(sandbox.__agyI18n.t('Fork in New Git Worktree', 'zh-CN'), '在新 Git 工作树创建分支');

  // Verify 10 foreign locale packs all carry homeScreen & Fork & partialPricing translations
  const foreignLangs = SUPPORTED_LANGUAGES.filter(l => !['zh-CN', 'zh-TW', 'en'].includes(l));
  assert.equal(foreignLangs.length, 10);
  for (const lang of foreignLangs) {
    const pack = getLocalePack(lang);
    assert.ok(pack?.entries?.['Build me a web app'], `${lang} missing Build me a web app`);
    assert.ok(pack?.entries?.['Welcome back. Where should we pick up?'], `${lang} missing static greeting`);
    assert.ok(pack?.entries?.["Good to see you, $1. What's next?"], `${lang} missing personalized greeting`);
    assert.ok(pack?.entries?.['Fork in Current Folder'], `${lang} missing Fork in Current Folder`);
    assert.ok(pack?.entries?.['Fork in New Git Worktree'], `${lang} missing Fork in New Git Worktree`);
    assert.ok(pack?.uiEntries?.['The estimate excludes a few unpriced requests.'], `${lang} missing partial pricing note`);
  }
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
    assert.equal(flashCost, 1.5);
    assert.equal(liteCost, 0.3);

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
