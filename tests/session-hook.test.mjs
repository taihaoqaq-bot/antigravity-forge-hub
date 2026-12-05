import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertNodeVersion, isNodeVersionSupported, parseNodeVersion } from '../plugins/ag-forge/lib/forge-paths.mjs';
import { collectForgeProbeNotices, mergeSnapshotAndProbe } from '../plugins/ag-forge/lib/session-hook.mjs';

test('Node version checks enforce >= 22.13 cleanly', () => {
  assert.deepEqual(parseNodeVersion('v24.22.1'), [24, 22, 1]);
  assert.equal(isNodeVersionSupported('22.13.0'), true);
  assert.equal(isNodeVersionSupported('24.0.0'), true);
  assert.equal(isNodeVersionSupported('22.12.9'), false);
  assert.equal(isNodeVersionSupported('20.19.0'), false);
  assert.equal(isNodeVersionSupported('18.20.4'), false);
  assert.throws(() => assertNodeVersion('20.11.0'), /22\.13/);
  assert.equal(assertNodeVersion('22.13.0'), true);
});

test('collectForgeProbeNotices stays silent on fresh PC without Antigravity-maintenance', () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-probe-fresh-'));
  try {
    const notices = collectForgeProbeNotices(
      { cwd: sbx },
      { home: sbx, env: { LOCALAPPDATA: join(sbx, 'AppData', 'Local'), AG_TOOLS_ROOT: join(sbx, 'Tools') } }
    );
    assert.deepEqual(notices, []);
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});

test('collectForgeProbeNotices detects waitingHash and stale graphify-out', () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-probe-stale-'));
  try {
    const localApp = join(sbx, 'AppData', 'Local');
    const maint = join(localApp, 'Antigravity-maintenance');
    const ws = join(sbx, 'ws');
    mkdirSync(maint, { recursive: true });
    mkdirSync(join(ws, 'graphify-out'), { recursive: true });
    mkdirSync(join(ws, '.git'), { recursive: true });

    writeFileSync(join(maint, 'state.json'), JSON.stringify({ waitingHash: 'abc123' }));
    const graphFile = join(ws, 'graphify-out', 'graph.json');
    const gitHead = join(ws, '.git', 'HEAD');
    writeFileSync(graphFile, '{}');
    writeFileSync(gitHead, 'ref: refs/heads/main\n');
    const oldDate = new Date(Date.now() - 300_000);
    utimesSync(graphFile, oldDate, oldDate);

    const notices = collectForgeProbeNotices(
      { cwd: ws },
      { home: sbx, env: { LOCALAPPDATA: localApp, AG_TOOLS_ROOT: join(sbx, 'Tools') } }
    );
    assert.ok(notices.some(n => n.includes('waitingHash')));
    assert.ok(notices.some(n => n.includes('graphify-out stale')));
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});

test('mergeSnapshotAndProbe combines cleanly and enforces max byte budget', () => {
  const merged = mergeSnapshotAndProbe('Workspace: demo\nBranch: main', ['waitingHash pending']);
  assert.ok(merged.includes('Workspace: demo'));
  assert.ok(merged.includes('[ag-forge] waitingHash pending'));

  const hugeSnap = 'A'.repeat(2400);
  const clipped = mergeSnapshotAndProbe(hugeSnap, ['waitingHash pending'], 1500);
  assert.ok(Buffer.byteLength(clipped, 'utf8') <= 1500);
  assert.ok(clipped.endsWith('[ag-forge] waitingHash pending'));
});
