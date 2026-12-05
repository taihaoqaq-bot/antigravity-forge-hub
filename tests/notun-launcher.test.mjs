import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROXY_BYPASS, proxySpecFromSettings, upgradeDefaultProxyBypass } from '../plugins/ag-forge/lib/proxy.mjs';
import { DEFAULT_SETTINGS, exportSettingsPayload } from '../plugins/ag-forge/lib/settings.mjs';
import { validateRelaunchJob } from '../plugins/ag-forge/lib/relaunch-worker.mjs';
import {
  buildWindowsProxyEnv,
  buildWindowsTargetEnv,
  ensureProxyReadyBeforeLaunch,
  filterSafePreservedAppArgs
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
