import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_PROXY_BYPASS, proxySpecFromSettings, upgradeDefaultProxyBypass } from '../plugins/ag-forge/lib/proxy.mjs';
import { DEFAULT_SETTINGS, exportSettingsPayload } from '../plugins/ag-forge/lib/settings.mjs';
import { validateRelaunchJob } from '../plugins/ag-forge/lib/relaunch-worker.mjs';
import { runForgeDoctor } from '../plugins/ag-forge/lib/forge-doctor.mjs';
import {
  appendLauncherTrace,
  BOOT_CHOICE_FILENAME,
  buildWindowsProxyEnv,
  buildWindowsTargetEnv,
  ensureProxyReadyBeforeLaunch,
  estimateBootEpochMs,
  filterSafePreservedAppArgs,
  isSameBootCycle,
  LAUNCHER_TRACE_FILENAME,
  launchWindowsDirectAsync,
  readBootProxyChoice,
  readRecentLauncherTraces
} from '../plugins/ag-forge/scripts/launch-windows.mjs';

test('proxy defaults include private CIDRs and upgrade legacy bypass', () => {
  assert.ok(DEFAULT_PROXY_BYPASS.includes('192.168.0.0/16'));
  assert.equal(upgradeDefaultProxyBypass('localhost,127.0.0.1,::1'), DEFAULT_PROXY_BYPASS);
  assert.equal(upgradeDefaultProxyBypass('localhost,127.0.0.1,::1,corp.internal'), 'localhost,127.0.0.1,::1,corp.internal');
});

test('exportSettingsPayload strips machine-local shortcut flag and proxy auth', () => {
  const exported = exportSettingsPayload({
    ...DEFAULT_SETTINGS,
    proxyManageShortcuts: true,
    proxyUrl: 'http://user:secret@127.0.0.1:7897'
  });
  assert.equal(Object.hasOwn(exported.settings, 'proxyManageShortcuts'), false);
  assert.equal(exported.settings.proxyUrl, 'http://127.0.0.1:7897');
  assert.equal(exported.strippedProxyAuth, true);
});

test('launch-windows injects NODE_USE_ENV_PROXY=1 and filters safe preserved args', () => {
  const spec = proxySpecFromSettings({
    proxyEnabled: true,
    proxyUrl: 'http://127.0.0.1:7897',
    proxyBypass: DEFAULT_PROXY_BYPASS,
    proxyForceHttp1: true
  });
  const env = buildWindowsProxyEnv(spec);
  assert.equal(env.NODE_USE_ENV_PROXY, '1');
  assert.equal(env.GODEBUG, 'http2client=0');

  const cleared = buildWindowsTargetEnv({ ...env, CUSTOM_KEEP: 'ok' }, { enabled: false });
  assert.equal(cleared.NODE_USE_ENV_PROXY, undefined);
  assert.equal(cleared.HTTP_PROXY, undefined);
  assert.equal(cleared.CUSTOM_KEEP, 'ok');

  assert.deepEqual(
    filterSafePreservedAppArgs(['--disable-gpu', '--lang=zh-CN', '--evil-arg=1', '--disable-gpu']),
    ['--disable-gpu', '--lang=zh-CN']
  );
});

test('ensureProxyReadyBeforeLaunch handles ready, delayed, retry, direct, and cancel paths', async () => {
  const spec = proxySpecFromSettings({ proxyEnabled: true, proxyUrl: 'http://127.0.0.1:7897' });
  const noSleep = async () => {};

  const r1 = await ensureProxyReadyBeforeLaunch(spec, { checkPort: async () => ({ ok: true }), sleep: noSleep });
  assert.deepEqual({ action: r1.action, useProxy: r1.useProxy }, { action: 'launch', useProxy: true });

  let tries = 0;
  const r2 = await ensureProxyReadyBeforeLaunch(spec, {
    checkPort: async () => ({ ok: ++tries >= 2 }),
    sleep: noSleep,
    maxWaitMs: 3000,
    pollMs: 5
  });
  assert.equal(r2.reason, 'proxy-ready-after-wait');

  const r3 = await ensureProxyReadyBeforeLaunch(spec, {
    checkPort: async () => ({ ok: false }),
    promptDialog: async () => 'direct',
    sleep: noSleep,
    maxWaitMs: 0
  });
  assert.deepEqual({ action: r3.action, useProxy: r3.useProxy }, { action: 'launch', useProxy: false });

  const r4 = await ensureProxyReadyBeforeLaunch(spec, {
    checkPort: async () => ({ ok: false }),
    promptDialog: async () => 'cancel',
    sleep: noSleep,
    maxWaitMs: 0
  });
  assert.equal(r4.action, 'cancel');
});

test('validateRelaunchJob accepts preserved GPU/lang args and NODE_USE_ENV_PROXY=1 only', () => {
  const baseJob = {
    format: 1,
    nonce: '1234567890abcdef1234567890abcdef',
    requestedAt: Date.now(),
    target: 'C:\\Apps\\Antigravity.exe',
    args: ['--remote-debugging-port=0', '--disable-gpu', '--disable-gpu-compositing', '--lang=zh-CN'],
    proxyEnabled: true,
    forceHttp1: true,
    proxyEnv: { HTTP_PROXY: 'http://127.0.0.1:7897', NODE_USE_ENV_PROXY: '1', GODEBUG: 'http2client=0' },
    ackPath: 'C:\\Temp\\relaunch-ack.json'
  };
  assert.equal(validateRelaunchJob(baseJob, { exists: () => true }).valid, true);
  assert.equal(
    validateRelaunchJob({ ...baseJob, proxyEnv: { ...baseJob.proxyEnv, NODE_USE_ENV_PROXY: '0' } }, { exists: () => true }).reason,
    'disallowed-node-env-proxy'
  );
  assert.equal(
    validateRelaunchJob({ ...baseJob, args: [...baseJob.args, '--remote-allow-origins=*'] }, { exists: () => true }).reason,
    'disallowed-arg'
  );
});

test('boot-cycle detection recognizes same boot vs reboot cleanly', () => {
  const boot1 = 1_750_000_000_000;
  const saved = { bootEpochMs: estimateBootEpochMs({ nowMs: boot1 + 90_000, uptimeSec: 90 }), uptimeSec: 90 };
  assert.equal(isSameBootCycle(saved, { nowMs: boot1 + 3_600_000, uptimeSec: 3600 }), true);
  assert.equal(isSameBootCycle(saved, { nowMs: boot1 + 3_604_000, uptimeSec: 3600 }), true);
  // Reboot 45s later resets uptime and shifts bootEpochMs
  const boot2 = boot1 + 3_645_000;
  assert.equal(isSameBootCycle(saved, { nowMs: boot2 + 60_000, uptimeSec: 60 }), false);
  // Uptime regression alone also invalidates
  assert.equal(isSameBootCycle(saved, { nowMs: boot1 + 100_000, uptimeSec: 10 }), false);
});

test('ensureProxyReadyBeforeLaunch remembers direct choice within same boot, auto-restores when proxy opens, and resets after reboot', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ag-forge-boot-choice-'));
  try {
    const spec = proxySpecFromSettings({ proxyEnabled: true, proxyUrl: 'http://user:pass@127.0.0.1:7897' });
    const noSleep = async () => {};
    const boot1 = 1_760_000_000_000;

    // 1. Cancel does NOT persist direct choice
    let promptCalls = 0;
    const c1 = await ensureProxyReadyBeforeLaunch(spec, {
      dataDir: dir,
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => { promptCalls++; return 'cancel'; },
      sleep: noSleep,
      maxWaitMs: 0,
      nowMs: () => boot1 + 80_000,
      getUptimeSec: () => 80
    });
    assert.equal(c1.action, 'cancel');
    assert.equal(promptCalls, 1);
    assert.equal(existsSync(join(dir, BOOT_CHOICE_FILENAME)), false);

    // 2. First unreachable prompt -> user chooses direct -> persisted (credentials masked)
    const d1 = await ensureProxyReadyBeforeLaunch(spec, {
      dataDir: dir,
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => { promptCalls++; return 'direct'; },
      sleep: noSleep,
      maxWaitMs: 0,
      nowMs: () => boot1 + 100_000,
      getUptimeSec: () => 100
    });
    assert.equal(d1.action, 'launch');
    assert.equal(d1.useProxy, false);
    assert.equal(d1.reason, 'user-direct-fallback');
    assert.equal(promptCalls, 2);
    const saved = readBootProxyChoice(dir, { nowMs: boot1 + 200_000, uptimeSec: 200, proxyUrl: spec.url });
    assert.ok(saved && saved.mode === 'direct');
    assert.equal(saved.proxyUrl.includes('pass'), false);

    // 3. Same boot cycle, proxy still closed -> silent direct launch with 0 prompts and 0 waits
    let sleepCalls = 0;
    const d2 = await ensureProxyReadyBeforeLaunch(spec, {
      dataDir: dir,
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => { promptCalls++; return 'cancel'; },
      sleep: async () => { sleepCalls++; },
      maxWaitMs: 3500,
      nowMs: () => boot1 + 1_800_000,
      getUptimeSec: () => 1800
    });
    assert.equal(d2.action, 'launch');
    assert.equal(d2.useProxy, false);
    assert.equal(d2.reason, 'boot-direct-remembered');
    assert.equal(promptCalls, 2);
    assert.equal(sleepCalls, 0);

    // 4. Proxy URL changed -> stale choice ignored and prompts again
    const otherSpec = proxySpecFromSettings({ proxyEnabled: true, proxyUrl: 'http://127.0.0.1:7898' });
    const dOther = await ensureProxyReadyBeforeLaunch(otherSpec, {
      dataDir: dir,
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => { promptCalls++; return 'cancel'; },
      sleep: noSleep,
      maxWaitMs: 0,
      nowMs: () => boot1 + 1_900_000,
      getUptimeSec: () => 1900
    });
    assert.equal(dOther.action, 'cancel');
    assert.equal(promptCalls, 3);

    // 5. Same boot cycle, user opens Clash Verge (port ready) -> auto-restores no-TUN and clears file
    const rReady = await ensureProxyReadyBeforeLaunch(spec, {
      dataDir: dir,
      checkPort: async () => ({ ok: true }),
      promptDialog: async () => { promptCalls++; return 'cancel'; },
      sleep: noSleep,
      maxWaitMs: 0,
      nowMs: () => boot1 + 2_000_000,
      getUptimeSec: () => 2000
    });
    assert.equal(rReady.action, 'launch');
    assert.equal(rReady.useProxy, true);
    assert.equal(rReady.reason, 'proxy-ready');
    assert.equal(existsSync(join(dir, BOOT_CHOICE_FILENAME)), false);

    // 6. Persist direct choice again, then simulate reboot -> prompts once again on new boot
    await ensureProxyReadyBeforeLaunch(spec, {
      dataDir: dir,
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => 'direct',
      sleep: noSleep,
      maxWaitMs: 0,
      nowMs: () => boot1 + 2_100_000,
      getUptimeSec: () => 2100
    });
    const boot2 = boot1 + 5_000_000;
    let newBootPrompts = 0;
    const afterReboot = await ensureProxyReadyBeforeLaunch(spec, {
      dataDir: dir,
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => { newBootPrompts++; return 'cancel'; },
      sleep: noSleep,
      maxWaitMs: 0,
      nowMs: () => boot2 + 65_000,
      getUptimeSec: () => 65
    });
    assert.equal(afterReboot.action, 'cancel');
    assert.equal(newBootPrompts, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('launchWindowsDirectAsync writes bounded masked launcher-trace.log and respects dryRun', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ag-forge-trace-'));
  try {
    const settings = {
      ...DEFAULT_SETTINGS,
      proxyEnabled: true,
      proxyUrl: 'http://alice:secret@127.0.0.1:7897',
      proxyBypass: DEFAULT_PROXY_BYPASS,
      proxyForceHttp1: true
    };
    const fakeSpawn = () => ({ pid: 4242, on() {}, unref() {} });
    const bootMs = 1_760_000_000_000;

    // dryRun must not create trace or boot choice files
    const dry = await launchWindowsDirectAsync({
      platform: 'win32',
      dataDir: dir,
      settings,
      targetExe: 'C:\\Apps\\Antigravity.exe',
      dryRun: true,
      spawnProcess: fakeSpawn
    });
    assert.equal(dry.dryRun, true);
    assert.equal(existsSync(join(dir, LAUNCHER_TRACE_FILENAME)), false);

    // Live launch records trace + boot choice + doctor sees both
    const live1 = await launchWindowsDirectAsync({
      platform: 'win32',
      dataDir: dir,
      settings,
      targetExe: 'C:\\Apps\\Antigravity.exe',
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => 'direct',
      sleep: async () => {},
      maxWaitMs: 0,
      nowMs: () => bootMs + 120_000,
      getUptimeSec: () => 120,
      spawnProcess: fakeSpawn
    });
    assert.equal(live1.launched, true);
    assert.equal(live1.proxyProbe.reason, 'user-direct-fallback');
    assert.equal(live1.plan.proxy.enabled, false);

    // Second launch in same boot skips prompt and records boot-direct-remembered
    let secondPrompted = false;
    const live2 = await launchWindowsDirectAsync({
      platform: 'win32',
      dataDir: dir,
      settings,
      targetExe: 'C:\\Apps\\Antigravity.exe',
      checkPort: async () => ({ ok: false }),
      promptDialog: async () => { secondPrompted = true; return 'cancel'; },
      sleep: async () => {},
      maxWaitMs: 3500,
      nowMs: () => bootMs + 300_000,
      getUptimeSec: () => 300,
      spawnProcess: fakeSpawn
    });
    assert.equal(secondPrompted, false);
    assert.equal(live2.launched, true);
    assert.equal(live2.proxyProbe.reason, 'boot-direct-remembered');

    const traces = readRecentLauncherTraces(dir, 10);
    assert.equal(traces.length, 2);
    assert.equal(traces[0].decision, 'user-direct-fallback');
    assert.equal(traces[1].decision, 'boot-direct-remembered');
    assert.equal(traces[0].proxyUrl.includes('secret'), false);

    // Bounding check
    for (let i = 0; i < 40; i++) {
      appendLauncherTrace(dir, { at: new Date().toISOString(), decision: `item-${i}` }, { maxLines: 10 });
    }
    const trimmed = readRecentLauncherTraces(dir, 20);
    assert.equal(trimmed.length, 10);
    assert.equal(trimmed[9].decision, 'item-39');

    // Doctor surfaces lastLaunchTrace cleanly
    const homeDir = mkdtempSync(join(tmpdir(), 'ag-forge-doc-home-'));
    try {
      const report = await runForgeDoctor({ home: homeDir });
      assert.equal(report.proxy.bootDirectOverride.active, false);
      assert.equal(report.proxy.lastLaunchTrace, null);
    } finally {
      rmSync(homeDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
