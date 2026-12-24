import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { createNativeBindingHintCache, declaredNativeNames } from '../plugins/ag-forge/lib/native-cache.mjs';
import {
  bridgeAndHookClosedBundleScope,
  exportClosedBundleScope,
  installClosedBundleHooks
} from '../plugins/ag-forge/lib/native-scope-bridge.mjs';
import { nativeSource } from '../plugins/ag-forge/lib/native-host.mjs';

function createMockCdpClient(handlers = {}) {
  const listeners = new Set();
  const calls = [];
  return {
    calls,
    onEvent(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    emit(event) {
      for (const fn of [...listeners]) fn(event);
    },
    async send(method, params = {}) {
      calls.push({ method, params });
      if (typeof handlers[method] === 'function') {
        return handlers[method](params, this);
      }
      return {};
    }
  };
}

test('declaredNativeNames extracts var/const/let assignments and function declarations', () => {
  const src = '(function(){var a=1,b=2;const c=3;let d=4;function foo(){}function* gen(){}})();';
  const names = declaredNativeNames(src);
  for (const expected of ['a', 'b', 'c', 'd', 'foo', 'gen']) {
    assert.ok(names.includes(expected), `Expected ${expected} in ${names.join(',')}`);
  }
});

test('createNativeBindingHintCache persists, validates hashes, sanitizes names, and clears cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ag-forge-hints-'));
  try {
    const cache = createNativeBindingHintCache({ directory: dir });
    const sourceHash = 'a'.repeat(64);
    const bindingsHash = '1234567890abcdef';

    assert.equal(cache.write({
      cacheScope: 'win32',
      version: '2.39.0',
      sourceHash,
      bindingsHash,
      closedScope: true,
      resolvedNames: ['HC', 'Uy', '__agySecret', 'HC', 'bad name'],
      hookNames: ['sjc', 'Yyc', 'lHc']
    }), true);

    const hit = cache.read({ cacheScope: 'win32', version: '2.39.0', sourceHash, bindingsHash });
    assert.deepEqual(hit, {
      closedScope: true,
      resolvedNames: ['HC', 'Uy'],
      hookNames: ['sjc', 'Yyc', 'lHc']
    });

    // Different sourceHash or bindingsHash invalidates cache
    assert.equal(cache.read({ cacheScope: 'win32', version: '2.39.0', sourceHash: 'b'.repeat(64), bindingsHash }), null);
    assert.equal(cache.read({ cacheScope: 'win32', version: '2.39.0', sourceHash, bindingsHash: 'ffffffff00000000' }), null);

    cache.clear({ cacheScope: 'win32', version: '2.39.0' });
    assert.equal(cache.read({ cacheScope: 'win32', version: '2.39.0', sourceHash, bindingsHash }), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('exportClosedBundleScope uses callFrame fast path and cleans up breakpoint & debugger', async () => {
  const client = createMockCdpClient({
    'Runtime.evaluate': (params, c) => {
      if (params.expression.includes('createFileRoute("/__agy_scope_export_probe")')) {
        queueMicrotask(() => {
          c.emit({
            method: 'Debugger.paused',
            params: {
              hitBreakpoints: ['bp-1'],
              callFrames: [{ callFrameId: 'cf-1', location: { scriptId: '42', lineNumber: 1, columnNumber: 0 }, scopeChain: [{ type: 'closure' }] }]
            }
          });
        });
        return { result: { type: 'undefined' } };
      }
      return { result: { objectId: 'obj-cfr', type: 'function' } };
    },
    'Runtime.getProperties': () => ({
      internalProperties: [{ name: '[[FunctionLocation]]', value: { value: { scriptId: '42', lineNumber: 1, columnNumber: 0 } } }]
    }),
    'Debugger.setBreakpoint': () => ({ breakpointId: 'bp-1', actualLocation: { scriptId: '42', lineNumber: 1, columnNumber: 0 } }),
    'Debugger.evaluateOnCallFrame': () => ({ result: { type: 'number', value: 128 } })
  });

  const res = await exportClosedBundleScope(client, { declaredNames: ['HC', 'Uy', 'return', '__agyInternal'] });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'callFrame');
  assert.equal(res.exported, 128);
  assert.ok(client.calls.some(c => c.method === 'Debugger.removeBreakpoint'));
  assert.ok(client.calls.some(c => c.method === 'Debugger.disable'));
  assert.ok(client.calls.some(c => c.method === 'Runtime.releaseObjectGroup'));
});

test('bridgeAndHookClosedBundleScope exports cached symbols and binds trampolines in one pause', async () => {
  const boundVars = [];
  const client = createMockCdpClient({
    'Runtime.evaluate': (params, c) => {
      if (params.expression.includes('createFileRoute("/__agy_scope_fast_probe")')) {
        queueMicrotask(() => {
          c.emit({
            method: 'Debugger.paused',
            params: {
              hitBreakpoints: ['bp-fast'],
              callFrames: [{ callFrameId: 'cf-fast', location: { scriptId: '99', lineNumber: 5, columnNumber: 2 }, scopeChain: [{ type: 'local' }, { type: 'closure' }] }]
            }
          });
        });
        return { result: { type: 'undefined' } };
      }
      return { result: { objectId: 'obj-cfr', type: 'function' } };
    },
    'Runtime.getProperties': () => ({
      internalProperties: [{ name: '[[FunctionLocation]]', value: { value: { scriptId: '99', lineNumber: 5, columnNumber: 2 } } }]
    }),
    'Debugger.setBreakpoint': () => ({ breakpointId: 'bp-fast', actualLocation: { scriptId: '99', lineNumber: 5, columnNumber: 2 } }),
    'Debugger.evaluateOnCallFrame': params => {
      if (params.returnByValue) {
        return { result: { type: 'object', value: { exported: 28, toInstall: ['sjc', 'lHc'], reused: [] } } };
      }
      return { result: { objectId: 'tramp-obj', type: 'function' } };
    },
    'Debugger.setVariableValue': params => {
      boundVars.push({ scope: params.scopeNumber, name: params.variableName });
      return {};
    }
  });

  const res = await bridgeAndHookClosedBundleScope(client, {
    exportNames: ['HC', 'Uy', 'sjc', 'lHc'],
    hookNames: ['sjc', 'lHc']
  });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'callFrameFast');
  assert.equal(res.exported, 28);
  assert.deepEqual(res.hooked, ['sjc', 'lHc']);
  assert.deepEqual(res.failed, []);
  assert.deepEqual(boundVars, [
    { scope: 1, name: 'sjc' },
    { scope: 1, name: 'lHc' }
  ]);
});

test('installClosedBundleHooks rolls back trampoline state if pause times out', async () => {
  const rolledBack = [];
  const client = createMockCdpClient({
    'Runtime.evaluate': params => {
      if (params.expression.includes('const toInstall = []')) {
        return { result: { type: 'object', value: { toInstall: ['sjc'], reused: [] } } };
      }
      if (params.expression.includes('__agyScopeTrampolines["sjc"]')) {
        return { result: { objectId: 'tramp-1', type: 'function' } };
      }
      if (params.expression.includes('delete globalThis.__agyScopeTrampolines')) {
        rolledBack.push(params.expression);
        return { result: { type: 'undefined' } };
      }
      return { result: { objectId: 'obj-cfr', type: 'function' } };
    },
    'Runtime.getProperties': () => ({
      internalProperties: [{ name: '[[FunctionLocation]]', value: { value: { scriptId: '7', lineNumber: 1, columnNumber: 0 } } }]
    }),
    'Debugger.setBreakpoint': () => ({ breakpointId: 'bp-to' })
  });

  const res = await installClosedBundleHooks(client, ['sjc'], { pauseTimeoutMs: 210 });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'pause_timeout');
  assert.deepEqual(res.failed, ['sjc']);
  assert.equal(rolledBack.length, 1);
});

test('nativeSource compiles cleanly with 2.39.0 bridge and preserves AG Forge /ag-forge route & modules', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ag-forge-src-'));
  try {
    const src = nativeSource('https://127.0.0.1:50000', ['HC', 'Uy'], {
      dataDir: dir,
      readBindingHints: true
    });
    // Syntax-validate entire emitted injection bundle via vm.Script
    assert.doesNotThrow(() => new vm.Script(src, { filename: 'ag-forge-injected.js' }));
    assert.ok(src.includes('native.bridgeAndHookFast'));
    assert.ok(src.includes('native.bridgeScope'));
    assert.ok(src.includes('native.installScopeHooks'));
    assert.ok(src.includes('__agyCacheTtl'));
    assert.ok(!src.includes('__agyThemePresets'));
    assert.ok(src.includes("options?.path||'/ag-forge'"));
    assert.ok(src.includes('cloudCodeService'));
    assert.ok(src.includes('modelQuotaApi'));

    // Also verify native-bindings.js honors candidateNames & __agyScopeExports in isolated VM
    const bindingsCode = readFileSync(new URL('../plugins/ag-forge/lib/native-bindings.js', import.meta.url), 'utf8');
    const sandbox = {
      React: {},
      createFileRoute: path => opts => ({ path, opts }),
      __agyScopeExports: Object.assign(Object.create(null), {
        mySchema: { CascadeConfigSchema: { type: 'cfg' } }
      })
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(bindingsCode, sandbox);
    assert.equal(typeof sandbox.__agyResolveNativeBindings, 'function');
    assert.throws(
      () => sandbox.__agyResolveNativeBindings([], { candidateNames: ['mySchema'], skipGlobalEval: true }),
      err => {
        // Confirms mySchema from __agyScopeExports was matched (so 'protobuf schemas' is NOT in missing)
        return String(err.message).startsWith('Antigravity compatibility:') && !String(err.message).includes('protobuf schemas');
      }
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
