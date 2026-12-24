import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  ensureWindowsAgyNodeShim,
  resolveWindowsSidecarNodeCommand
} from '../plugins/ag-forge/lib/lifecycle.mjs';
import { inspectAgyNodeRuntime } from '../plugins/ag-forge/lib/forge-doctor.mjs';

const REPO_ROOT = resolve('.');
const PLUGIN_ROOT = join(REPO_ROOT, 'plugins', 'ag-forge');

test('resolveWindowsSidecarNodeCommand discovers AG_TOOLS_ROOT codegraph node.exe on non-ASCII profile', () => {
  const fakeTools = 'C:\\FakeTools';
  const fakeNode = join(fakeTools, 'codegraph', 'current', 'node.exe');
  const fakeHome = 'C:\\FakeRoot\\用户_home';

  const res = resolveWindowsSidecarNodeCommand({
    platform: 'win32',
    home: fakeHome,
    env: {
      USERPROFILE: fakeHome,
      APPDATA: join(fakeHome, 'AppData', 'Roaming'),
      AG_TOOLS_ROOT: fakeTools
    },
    execPath: join(fakeHome, 'Antigravity.exe'),
    findNodeInPath: () => [],
    exists: p => p.toLowerCase() === fakeNode.toLowerCase(),
    probeNode: cmd => (cmd.toLowerCase() === fakeNode.toLowerCase() ? { exit: 0, version: 'v24.22.1' } : { exit: 1, version: '' })
  });

  assert.equal(res.patched, true);
  assert.equal(res.command, fakeNode);
  assert.equal(res.trigger, 'non-ascii-path');
});

test('ensureWindowsAgyNodeShim deploys agy-node.exe atomically and stays idempotent', () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-shim-'));
  try {
    const asciiSource = 'C:\\FakeTools\\codegraph\\current\\node.exe';
    const nonAsciiHome = join(sbx, '中文用户');
    const appData = join(nonAsciiHome, 'AppData', 'Roaming');
    const binDir = join(appData, 'Antigravity', 'bin');
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, 'agy-node.cmd'), '@echo off\nset ELECTRON_RUN_AS_NODE=1\n', 'utf8');

    const env = { USERPROFILE: nonAsciiHome, APPDATA: appData };
    const exists = p => p.toLowerCase() === asciiSource.toLowerCase() || existsSync(p);
    const copyFile = (_src, dst) => writeFileSync(dst, 'fake-node-binary', 'utf8');
    const probeNode = cmd => (
      cmd.toLowerCase().endsWith('agy-node.exe')
        ? { exit: 0, version: 'v24.22.1' }
        : { exit: 1, version: "'ELECTRON_RUN_AS_NODE' is not recognized" }
    );

    const first = ensureWindowsAgyNodeShim({
      platform: 'win32',
      env,
      home: nonAsciiHome,
      sourceCommand: asciiSource,
      exists,
      copyFile,
      probeNode
    });
    assert.equal(first.repaired, true);
    assert.equal(first.reason, 'deployed-agy-node-exe');
    assert.equal(existsSync(join(binDir, 'agy-node.exe')), true);
    assert.equal(readFileSync(join(binDir, 'agy-node.exe'), 'utf8'), 'fake-node-binary');

    const second = ensureWindowsAgyNodeShim({
      platform: 'win32',
      env,
      home: nonAsciiHome,
      sourceCommand: asciiSource,
      exists,
      copyFile,
      probeNode
    });
    assert.equal(second.repaired, false);
    assert.equal(second.reason, 'already-healthy');

    const nonWin = ensureWindowsAgyNodeShim({ platform: 'darwin', env, home: nonAsciiHome, sourceCommand: asciiSource });
    assert.equal(nonWin.repaired, false);
    assert.equal(nonWin.reason, 'non-windows');
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});

test('ag-run.cmd skips broken agy-node.cmd and invalidates stale cmd cache once agy-node.exe exists', { skip: process.platform !== 'win32' }, () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-bad-cmd-'));
  try {
    const appData = join(sbx, 'roaming');
    const localApp = join(sbx, 'local');
    const binDir = join(appData, 'Antigravity', 'bin');
    mkdirSync(binDir, { recursive: true });

    // Simulate broken agy-node.cmd producing ELECTRON_RUN_AS_NODE error and non-zero exit
    const brokenCmd = join(binDir, 'agy-node.cmd');
    writeFileSync(
      brokenCmd,
      '@echo off\r\necho \'ELECTRON_RUN_AS_NODE\' is not recognized as an internal or external command, 1>&2\r\nexit /b 1\r\n',
      'utf8'
    );

    const baseEnv = {
      SystemRoot: process.env.SystemRoot || 'C:\\Windows',
      PATH: join(process.env.SystemRoot || 'C:\\Windows', 'System32'),
      LOCALAPPDATA: localApp,
      APPDATA: appData,
      ProgramFiles: join(sbx, 'empty-pf'),
      'ProgramFiles(x86)': join(sbx, 'empty-pf86'),
      AG_TOOLS_ROOT: join(sbx, 'empty-tools'),
      AG_FORGE_GUARD_FAIL_CLOSED: '1'
    };

    // 1) Broken agy-node.cmd must NOT be selected or cached
    const rBroken = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'hook-guard'], {
      cwd: PLUGIN_ROOT,
      input: '{}',
      env: baseEnv,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(rBroken.status, 0);
    assert.equal(JSON.parse(rBroken.stdout.trim()).decision, 'deny');
    assert.equal(existsSync(join(localApp, 'ag-forge', 'runtime.cache')), false, 'Broken agy-node.cmd must not be cached');

    // 2) Stale runtime.cache pointing to agy-node.cmd must auto-upgrade when agy-node.exe appears
    const cacheDir = join(localApp, 'ag-forge');
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(join(cacheDir, 'runtime.cache'), `cmd|${brokenCmd}\r\n`, 'utf8');
    copyFileSync(process.execPath, join(binDir, 'agy-node.exe'));

    const rUpgraded = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'hook-guard'], {
      cwd: PLUGIN_ROOT,
      input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git status' } } }),
      env: baseEnv,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(rUpgraded.status, 0, rUpgraded.stderr);
    assert.equal(JSON.parse(rUpgraded.stdout.trim()).decision, 'allow');
    const refreshedCache = readFileSync(join(cacheDir, 'runtime.cache'), 'utf8').trim();
    assert.ok(refreshedCache.toLowerCase().startsWith('node|') && refreshedCache.toLowerCase().endsWith('agy-node.exe'), `Expected upgraded cache, got: ${refreshedCache}`);
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});

test('forge-doctor and host_doctor.py accurately detect broken agy-node.cmd vs healthy agy-node.exe', { skip: process.platform !== 'win32' }, () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-doctor-agy-'));
  try {
    const appData = join(sbx, 'roaming');
    const binDir = join(appData, 'Antigravity', 'bin');
    mkdirSync(binDir, { recursive: true });
    const cmdPath = join(binDir, 'agy-node.cmd');
    writeFileSync(
      cmdPath,
      '@echo off\r\necho \'ELECTRON_RUN_AS_NODE\' is not recognized as an internal or external command, 1>&2\r\nexit /b 1\r\n',
      'utf8'
    );

    const brokenDoctor = inspectAgyNodeRuntime({
      home: sbx,
      env: { APPDATA: appData, USERPROFILE: sbx, ComSpec: process.env.ComSpec || 'cmd.exe' },
      platform: 'win32'
    });
    assert.equal(brokenDoctor.present, true);
    assert.equal(brokenDoctor.healthy, false);
    assert.equal(brokenDoctor.electronRunAsNodeBug, true);
    assert.equal(brokenDoctor.activeRunner, 'agy-node.cmd');

    const pyBroken = spawnSync('py', [
      '-X', 'utf8', '-c',
      `import json, sys; from pathlib import Path; sys.path.insert(0, r'${join(PLUGIN_ROOT, 'skills', 'ag-host-bridge', 'scripts')}'); import host_doctor as hd; print(json.dumps(hd.check_agy_node_runtime(Path(r'${appData}'), Path(r'${sbx}'))))`
    ], { encoding: 'utf8', windowsHide: true });
    assert.equal(pyBroken.status, 0, pyBroken.stderr);
    const pyBrokenObj = JSON.parse(pyBroken.stdout.trim());
    assert.equal(pyBrokenObj.present, true);
    assert.equal(pyBrokenObj.healthy, false);
    assert.equal(pyBrokenObj.electronRunAsNodeBug, true);

    // Deploy healthy agy-node.exe and verify both doctors turn green
    copyFileSync(process.execPath, join(binDir, 'agy-node.exe'));

    const healthyDoctor = inspectAgyNodeRuntime({
      home: sbx,
      env: { APPDATA: appData, USERPROFILE: sbx, ComSpec: process.env.ComSpec || 'cmd.exe' },
      platform: 'win32'
    });
    assert.equal(healthyDoctor.present, true);
    assert.equal(healthyDoctor.healthy, true);
    assert.equal(healthyDoctor.activeRunner, 'agy-node.exe');
    assert.equal(healthyDoctor.electronRunAsNodeBug, false);

    const pyHealthy = spawnSync('py', [
      '-X', 'utf8', '-c',
      `import json, sys; from pathlib import Path; sys.path.insert(0, r'${join(PLUGIN_ROOT, 'skills', 'ag-host-bridge', 'scripts')}'); import host_doctor as hd; print(json.dumps(hd.check_agy_node_runtime(Path(r'${appData}'), Path(r'${sbx}'))))`
    ], { encoding: 'utf8', windowsHide: true });
    assert.equal(pyHealthy.status, 0, pyHealthy.stderr);
    const pyHealthyObj = JSON.parse(pyHealthy.stdout.trim());
    assert.equal(pyHealthyObj.present, true);
    assert.equal(pyHealthyObj.healthy, true);
    assert.equal(pyHealthyObj.activeRunner, 'agy-node.exe');
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});

test('host_doctor.py handles GBK Chinese stderr under py -X utf8 without UnicodeDecodeError', { skip: process.platform !== 'win32' }, () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-gbk-'));
  try {
    const appData = join(sbx, 'roaming');
    const binDir = join(appData, 'Antigravity', 'bin');
    mkdirSync(binDir, { recursive: true });
    // Emit raw GBK bytes (0xB2 0xBB 0xCA 0xC7 = "不是") alongside ELECTRON_RUN_AS_NODE
    const cmdPath = join(binDir, 'agy-node.cmd');
    const gbkBytes = Buffer.concat([
      Buffer.from("@echo off\r\necho 'ELECTRON_RUN_AS_NODE' ", 'ascii'),
      Buffer.from([0xb2, 0xbb, 0xca, 0xc7, 0xc4, 0xda, 0xb2, 0xbf]),
      Buffer.from(" 1>&2\r\nexit /b 1\r\n", 'ascii')
    ]);
    writeFileSync(cmdPath, gbkBytes);

    const pyRes = spawnSync('py', [
      '-X', 'utf8', '-c',
      `import json, sys; from pathlib import Path; sys.path.insert(0, r'${join(PLUGIN_ROOT, 'skills', 'ag-host-bridge', 'scripts')}'); import host_doctor as hd; print(json.dumps(hd.check_agy_node_runtime(Path(r'${appData}'), Path(r'${sbx}'))))`
    ], { encoding: 'utf8', windowsHide: true });
    assert.equal(pyRes.status, 0, pyRes.stderr);
    const parsed = JSON.parse(pyRes.stdout.trim());
    assert.equal(parsed.healthy, false);
    assert.equal(parsed.electronRunAsNodeBug, true);
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});

test('ag-run.cmd & run-python-hook.cmd use strict CRLF and self-heal stale legacy cmd| cache without agy-node.exe', { skip: process.platform !== 'win32' }, () => {
  for (const rel of ['ag-run.cmd', 'run-python-hook.cmd', 'relaunch-antigravity.cmd']) {
    const raw = readFileSync(join(PLUGIN_ROOT, 'scripts', rel), 'utf8');
    const lfOnly = (raw.match(/(?<!\r)\n/g) || []).length;
    assert.equal(lfOnly, 0, `${rel} must use strict CRLF line endings`);
  }

  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-stale-cmd-'));
  try {
    const appData = join(sbx, 'roaming');
    const localApp = join(sbx, 'local');
    const toolsRoot = join(sbx, 'tools');
    const binDir = join(appData, 'Antigravity', 'bin');
    const cgNodeDir = join(toolsRoot, 'codegraph', 'current');
    mkdirSync(binDir, { recursive: true });
    mkdirSync(cgNodeDir, { recursive: true });

    const brokenCmd = join(binDir, 'agy-node.cmd');
    writeFileSync(brokenCmd, "@echo off\r\necho 'ELECTRON_RUN_AS_NODE' is not recognized 1>&2\r\nexit /b 1\r\n", 'utf8');
    // Deploy valid tools node.exe while agy-node.exe is NOT present
    copyFileSync(process.execPath, join(cgNodeDir, 'node.exe'));

    const cacheDir = join(localApp, 'ag-forge');
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(join(cacheDir, 'runtime.cache'), `cmd|${brokenCmd}\r\n`, 'utf8');

    const res = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'hook-guard'], {
      cwd: PLUGIN_ROOT,
      input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git status' } } }),
      env: {
        SystemRoot: process.env.SystemRoot || 'C:\\Windows',
        PATH: join(process.env.SystemRoot || 'C:\\Windows', 'System32'),
        LOCALAPPDATA: localApp,
        APPDATA: appData,
        ProgramFiles: join(sbx, 'empty-pf'),
        'ProgramFiles(x86)': join(sbx, 'empty-pf86'),
        AG_TOOLS_ROOT: toolsRoot
      },
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(JSON.parse(res.stdout.trim()).decision, 'allow');
    const refreshed = readFileSync(join(cacheDir, 'runtime.cache'), 'utf8').trim();
    assert.ok(refreshed.toLowerCase().startsWith('node|') && refreshed.toLowerCase().endsWith('node.exe'), `Expected healed cache, got: ${refreshed}`);
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});

test('lifecycle.mjs repairs broken agy-node.exe even on ASCII profile when agy-node.cmd is healthy', () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-broken-exe-'));
  try {
    const asciiSource = 'C:\\FakeTools\\codegraph\\current\\node.exe';
    const appData = join(sbx, 'AppData', 'Roaming');
    const binDir = join(appData, 'Antigravity', 'bin');
    mkdirSync(binDir, { recursive: true });
    const exePath = join(binDir, 'agy-node.exe');
    const cmdPath = join(binDir, 'agy-node.cmd');
    writeFileSync(exePath, 'corrupt', 'utf8');
    writeFileSync(cmdPath, '@echo off\r\necho v24.22.1\r\n', 'utf8');

    let repairedBytes = false;
    const probeNode = cmd => {
      const lower = cmd.toLowerCase();
      if (lower.endsWith('agy-node.exe')) return repairedBytes ? { exit: 0, version: 'v24.22.1' } : { exit: 1, version: '' };
      if (lower.endsWith('agy-node.cmd')) return { exit: 0, version: 'v24.22.1' };
      return { exit: 0, version: 'v24.22.1' };
    };

    const asciiHome = 'C:\\FakeAsciiUser';
    const asciiAppData = join(asciiHome, 'AppData', 'Roaming');
    const asciiExe = join(asciiAppData, 'Antigravity', 'bin', 'agy-node.exe');
    const asciiCmd = join(asciiAppData, 'Antigravity', 'bin', 'agy-node.cmd');
    const resolved = resolveWindowsSidecarNodeCommand({
      platform: 'win32',
      home: asciiHome,
      env: { USERPROFILE: asciiHome, APPDATA: asciiAppData, AG_TOOLS_ROOT: 'C:\\FakeTools' },
      execPath: asciiSource,
      exists: p => [asciiSource, asciiExe, asciiCmd].some(x => x.toLowerCase() === p.toLowerCase()),
      probeNode
    });
    assert.equal(resolved.patched, true);
    assert.equal(resolved.trigger, 'broken-agy-node');

    const shim = ensureWindowsAgyNodeShim({
      platform: 'win32',
      home: sbx,
      env: { USERPROFILE: sbx, APPDATA: appData },
      sourceCommand: asciiSource,
      exists: p => p.toLowerCase() === asciiSource.toLowerCase() || existsSync(p),
      copyFile: (_src, dst) => { repairedBytes = true; writeFileSync(dst, 'fixed-node', 'utf8'); },
      probeNode
    });
    assert.equal(shim.repaired, true);
    assert.equal(shim.trigger, 'broken-agy-node-exe');
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});
