import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { computeCacheTtlState, DEFAULT_CACHE_TTL_MS, estimateSessionQuotaShare, formatCountdownMmSs } from '../plugins/ag-forge/lib/cache-ttl.mjs';
import { searchSpillFile, searchSpillText } from '../plugins/ag-forge/lib/spill-index.mjs';
import { runForgeDoctor } from '../plugins/ag-forge/lib/forge-doctor.mjs';
import { normalizeSettings } from '../plugins/ag-forge/lib/settings.mjs';
import { parseCodexRolloutQuota } from '../plugins/ag-forge/lib/codex-bridge.mjs';

test('cache-ttl: computes warm, cooling, cold, and unknown states accurately', () => {
  const base = 1_700_000_000_000;
  assert.equal(formatCountdownMmSs(125_000), '2:05');
  assert.equal(formatCountdownMmSs(0), '0:00');

  const warm = computeCacheTtlState({ lastActivityMs: base, nowMs: base + 60_000 });
  assert.equal(warm.status, 'warm');
  assert.equal(warm.countdown, '4:00');
  assert.ok(warm.ratio > 0.7 && warm.ratio < 0.9);

  const cooling = computeCacheTtlState({ lastActivityMs: base, nowMs: base + DEFAULT_CACHE_TTL_MS - 45_000 });
  assert.equal(cooling.status, 'cooling');
  assert.equal(cooling.countdown, '0:45');

  const cold = computeCacheTtlState({ lastActivityMs: base, nowMs: base + DEFAULT_CACHE_TTL_MS + 10_000 });
  assert.equal(cold.status, 'cold');
  assert.equal(cold.countdown, '0:00');
  assert.equal(cold.remainingMs, 0);

  const unknown = computeCacheTtlState({ lastActivityMs: base, nowMs: base + 5000, hasCachedContext: false });
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.countdown, '--:--');
});

test('cache-ttl: estimates session quota share with and without calibrated checkpoints', () => {
  const fallback = estimateSessionQuotaShare({ sessionCostUsd: 1.2, fallbackWeeklyBudgetUsd: 120 });
  assert.equal(fallback.calibrated, false);
  assert.equal(fallback.pct, 1);

  const calibrated = estimateSessionQuotaShare({
    sessionCostUsd: 2.5,
    quotaCheckpoints: [
      { fraction: 0.90, observedCost: 10 },
      { fraction: 0.80, observedCost: 15 }
    ]
  });
  assert.equal(calibrated.calibrated, true);
  assert.equal(calibrated.budgetUsd, 50);
  assert.equal(calibrated.pct, 5);
});

test('spill-index: BM25 ranks matching log snippets and respects maxChars budget', () => {
  const lines = [
    'INFO server starting on port 8080',
    'INFO loading workspace configuration',
    'WARN slow query detected in user_profile table',
    'ERROR TypeError: cannot read properties of undefined (reading socketTimeout)',
    '    at handleProxyConnect (proxy.mjs:142:9)',
    '    at processTicksAndRejections (internal:105:5)',
    'INFO retrying connection after backoff',
    'INFO health check passed'
  ].join('\n');

  const res = searchSpillText(lines, 'socketTimeout TypeError', { maxResults: 3, contextLines: 1, maxChars: 1200 });
  assert.ok(res.totalHits >= 1);
  assert.equal(res.matches[0].matchLine, 4);
  assert.match(res.rendered, /socketTimeout/);

  const tmp = mkdtempSync(join(tmpdir(), 'ag-forge-spill-test-'));
  try {
    const f = join(tmp, 'build.log');
    writeFileSync(f, lines, 'utf8');
    const fileRes = searchSpillFile(f, 'handleProxyConnect', { maxChars: 600 });
    assert.equal(fileRes.matches[0].matchLine, 5);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('codex-bridge: parses local rollout rate_limits without spawning subprocesses', () => {
  const sample = [
    '{"timestamp":"2026-12-25T04:00:00Z","payload":{"rate_limits":{"limit_id":"codex","primary":{"window_minutes":300,"used_percent":25,"resets_at":1800000000},"secondary":{"window_minutes":10080,"used_percent":10,"resets_at":1800500000}}}}',
    'not-json-tail'
  ].join('\n');
  const parsed = parseCodexRolloutQuota(sample);
  assert.ok(parsed, 'must parse valid rollout rate_limits');
  assert.equal(parsed.quota.fiveHour.remainingFraction, 0.75);
  assert.equal(parsed.quota.weekly.remainingFraction, 0.9);
});

test('settings: ignores retired native-duplicate keys and maps legacy zh-TW to zh-CN', () => {
  const norm = normalizeSettings({
    language: 'zh-TW',
    uiThemePreset: 'warm-paper',
    responseBranch: true,
    sidebarRunningGroup: true,
    sidebarRunningBeam: true,
    sidebarProjectLimit: 5,
    keepTurnOutline: true,
    efficientIO: true,
    timing: true,
    toolDetails: true,
    stageUpdates: true,
    sessionSearch: true,
    autoAllow: true,
    customFont: 'Inter',
    customCssEnabled: true,
    pasteCollapse: true,
    keepOverviewOpen: true,
    taskbarBadge: true,
    betaThinkingTranslate: true,
    externalSubagents: true
  });
  assert.equal(norm.language, 'zh-CN');
  for (const retired of [
    'uiThemePreset', 'responseBranch', 'sidebarRunningGroup', 'sidebarRunningBeam',
    'sidebarProjectLimit', 'keepTurnOutline', 'efficientIO', 'timing', 'toolDetails',
    'stageUpdates', 'sessionSearch', 'autoAllow', 'customFont', 'customCssEnabled',
    'pasteCollapse', 'keepOverviewOpen', 'taskbarBadge', 'betaThinkingTranslate', 'externalSubagents'
  ]) {
    assert.equal(retired in norm, false, `Retired setting ${retired} must not be kept`);
  }
});

test('forge-doctor: returns structured pure-Node diagnostics report', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ag-forge-doctor-test-'));
  try {
    const report = await runForgeDoctor({
      home: tmp,
      env: { LOCALAPPDATA: join(tmp, 'AppData', 'Local'), AG_TOOLS_ROOT: join(tmp, 'Tools') },
      pluginRoot: resolve('plugins', 'ag-forge')
    });
    assert.equal(report.ok, true);
    assert.equal(report.node.supported, true);
    assert.equal(report.coreModules.fastMcpReady, true);
    assert.equal(report.coreModules.hostGuardReady, true);
    assert.equal(report.coreModules.sessionHookReady, true);
    assert.equal(report.optionalToolchain.codegraphReady, false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
