import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const PLUGIN_ROOT = resolve('plugins', 'ag-forge');

test('ag-run.cmd caches verified Node runtime, supports fail-closed, and forwards >9 args', { skip: process.platform !== 'win32' }, () => {
  const sbxLocal = mkdtempSync(join(tmpdir(), 'ag-forge-bus-cache-'));
  try {
    const env = { ...process.env, LOCALAPPDATA: sbxLocal };
    const danger = JSON.stringify({
      toolCall: { name: 'run_command', args: { CommandLine: 'Stop-Process -Name Antigravity -Force' } }
    });

    // 1. First run probes and writes runtime.cache
    const r1 = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'hook-guard'], {
      cwd: PLUGIN_ROOT,
      input: danger,
      env,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(JSON.parse(r1.stdout.trim()).decision, 'deny');

    const cacheFile = join(sbxLocal, 'ag-forge', 'runtime.cache');
    assert.equal(existsSync(cacheFile), true, 'Expected runtime.cache to be created');
    const cachedText = readFileSync(cacheFile, 'utf8').trim();
    assert.match(cachedText, /^(?:node|cmd|electron)\|.+$/);

    // 2. Second run hits runtime.cache directly
    const r2 = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'hook-guard'], {
      cwd: PLUGIN_ROOT,
      input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git status' } } }),
      env,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(r2.status, 0);
    assert.equal(JSON.parse(r2.stdout.trim()).decision, 'allow');

    // 3. Hot-upgrade compat shim forwards to ag-run.cmd hook-guard
    const rShim = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\run-python-hook.cmd', 'hook_host_guard.py', 'allow'], {
      cwd: PLUGIN_ROOT,
      input: danger,
      env,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(rShim.status, 0);
    assert.equal(JSON.parse(rShim.stdout.trim()).decision, 'deny');

    // 4. Unlimited (>9) argument forwarding via fast-mcp --cli search
    const cliArgs = [
      '/d', '/s', '/c', 'scripts\\ag-run.cmd', 'fast-mcp',
      '--cli', 'search', '--path', 'rules', '--text', 'AG Forge', '--text', 'batch_search', '--text', 'apply_edits', '--text', 'run_checks'
    ];
    const rMany = spawnSync('cmd.exe', cliArgs, {
      cwd: PLUGIN_ROOT,
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000
    });
    assert.equal(rMany.status, 0, rMany.stderr);
    assert.ok(rMany.stdout.includes('run_checks'), `Expected 12th arg query result in output: ${rMany.stdout.slice(0, 300)}`);

    // 5. Pure-Node doctor & BM25 search-log CLI modes via unified bus
    const rDoc = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'doctor', '--json'], {
      cwd: PLUGIN_ROOT,
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000
    });
    assert.equal(rDoc.status, 0, rDoc.stderr);
    const docReport = JSON.parse(rDoc.stdout);
    assert.equal(docReport.ok, true);
    assert.equal(docReport.node.supported, true);

    const sampleLog = join(sbxLocal, 'sample-spill.log');
    writeFileSync(sampleLog, 'INFO start\nERROR FatalConnectionReset on upstream\nINFO end\n', 'utf8');
    const rSearch = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'search-log', sampleLog, 'FatalConnectionReset', '--json'], {
      cwd: PLUGIN_ROOT,
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000
    });
    assert.equal(rSearch.status, 0, rSearch.stderr);
    const searchReport = JSON.parse(rSearch.stdout);
    assert.equal(searchReport.matches[0].matchLine, 2);

    // 6. Fail-closed mode when runtime is unavailable
    const noNodeEnv = {
      SystemRoot: process.env.SystemRoot || 'C:\\Windows',
      PATH: join(process.env.SystemRoot || 'C:\\Windows', 'System32'),
      LOCALAPPDATA: join(sbxLocal, 'empty-local'),
      APPDATA: join(sbxLocal, 'empty-roaming'),
      ProgramFiles: join(sbxLocal, 'empty-pf'),
      'ProgramFiles(x86)': join(sbxLocal, 'empty-pf86'),
      AG_TOOLS_ROOT: join(sbxLocal, 'empty-tools'),
      AG_FORGE_GUARD_FAIL_CLOSED: '1'
    };
    const rClosed = spawnSync('cmd.exe', ['/d', '/s', '/c', 'scripts\\ag-run.cmd', 'hook-guard'], {
      cwd: PLUGIN_ROOT,
      input: '{}',
      env: noNodeEnv,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(rClosed.status, 0);
    assert.equal(JSON.parse(rClosed.stdout.trim()).decision, 'deny');
  } finally {
    rmSync(sbxLocal, { recursive: true, force: true });
  }
});
