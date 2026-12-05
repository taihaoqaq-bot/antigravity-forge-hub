/**
 * Unified single-process SessionStart engine for AG Forge.
 * Combines the lightweight AG Forge health/graph probe with the built-in agy-fast
 * workspace snapshot in a single pure-Node process and merges them into one compact message.
 */
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isLegacyFastEnabled, readJsonSafe, resolveForgeDataLayout } from './forge-paths.mjs';

const MAX_COMBINED_BYTES = 1500;

function realNorm(p) {
  const abs = resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

export function isSessionProbeDisabled({ home = homedir(), env = process.env } = {}) {
  const layout = resolveForgeDataLayout({ home, env });
  const pluginSettings = readJsonSafe(join(layout.pluginDataDir, 'settings.json'), null);
  if (pluginSettings && pluginSettings.forgeSessionProbeEnabled === false) return true;
  const sidecarBase = join(home, '.gemini', 'antigravity', 'sidecar_data');
  for (const p of [
    join(layout.sidecarDataDir, 'settings.json'),
    join(sidecarBase, 'ag-forge', 'forge-panel', 'data', 'settings.json'),
    join(sidecarBase, 'forge-panel', 'data', 'settings.json')
  ]) {
    const cfg = readJsonSafe(p, null);
    if (cfg && cfg.sessionProbeEnabled === false) return true;
  }
  return false;
}

export function collectForgeProbeNotices(payload = {}, { home = homedir(), env = process.env } = {}) {
  const notices = [];
  const localApp = env?.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const maintDir = join(localApp, 'Antigravity-maintenance');
  const toolsRoot = String(env?.AG_TOOLS_ROOT || 'C:\\Tools').trim().replace(/[\\/]+$/, '') || 'C:\\Tools';

  const state = readJsonSafe(join(maintDir, 'state.json'), null);
  if (state && state.waitingHash) {
    notices.push('waitingHash pending (.bat [2] or restart client)');
  }

  const toolchain = readJsonSafe(join(maintDir, 'toolchain-status.json'), null);
  if (existsSync(maintDir)) {
    const cgOk = existsSync(join(toolsRoot, 'codegraph', 'current', 'node.exe'));
    const grOk = existsSync(join(toolsRoot, 'uv-tools', 'graphifyy', 'Scripts', 'graphify.exe'));
    if (!(cgOk && grOk)) {
      notices.push('toolchain incomplete (.bat [9])');
    } else if (toolchain?.agForge?.exists && !toolchain.agForge.strictValid) {
      notices.push('ag-forge validation stale (.bat [9])');
    }
  }

  if (toolchain && typeof toolchain === 'object') {
    const pendingUpdates = [];
    for (const [key, label] of [
      ['forgeHub', 'forgeHub'],
      ['contextViewer', 'CV'],
      ['codegraph', 'CG'],
      ['graphify', 'Graphify']
    ]) {
      const comp = toolchain[key];
      if (comp && typeof comp === 'object' && comp.updateAvailable) {
        const ver = String(comp.latestVersion || '').trim().replace(/^v/i, '');
        pendingUpdates.push(ver ? `${label} v${ver}` : label);
      }
    }
    if (pendingUpdates.length) {
      notices.push(`GitHub updates pending: ${pendingUpdates.join(', ')} (.bat [1]/[6]/[9] to confirm)`);
    }
  }

  const wsCandidates = [];
  for (const listKey of ['workspacePaths', 'workspace_paths', 'workspaceRoots', 'workspace_roots']) {
    const arr = payload?.[listKey];
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item === 'string' && item.trim()) wsCandidates.push(item.trim());
      }
    }
  }
  if (typeof payload?.cwd === 'string' && payload.cwd.trim()) {
    wsCandidates.push(payload.cwd.trim());
  }

  if (wsCandidates.length) {
    const root = wsCandidates[0];
    const graphFile = join(root, 'graphify-out', 'graph.json');
    if (existsSync(graphFile)) {
      try {
        const graphMtime = statSync(graphFile).mtimeMs;
        for (const gitRef of [join(root, '.git', 'HEAD'), join(root, '.git', 'index')]) {
          if (existsSync(gitRef) && statSync(gitRef).mtimeMs > graphMtime + 60_000) {
            notices.push('graphify-out stale (run graphify_cli.py update)');
            break;
          }
        }
      } catch {}
    }
  }

  return notices.slice(0, 3);
}

export function mergeSnapshotAndProbe(snapshotText, notices, maxBytes = MAX_COMBINED_BYTES) {
  const cleanSnap = String(snapshotText || '').trim();
  const probeLine = Array.isArray(notices) && notices.length ? `[ag-forge] ${notices.join(' | ')}` : '';
  if (!cleanSnap && !probeLine) return '';
  if (!probeLine) return cleanSnap;
  if (!cleanSnap) return probeLine;

  const combined = `${cleanSnap}\n${probeLine}`;
  if (Buffer.byteLength(combined, 'utf8') <= maxBytes) return combined;

  const probeBytes = Buffer.byteLength(probeLine, 'utf8') + 1;
  const budget = maxBytes - probeBytes;
  if (budget < 64) return probeLine;

  let trimmed = cleanSnap;
  while (trimmed.length > 0 && Buffer.byteLength(`${trimmed}\n...`, 'utf8') > budget) {
    trimmed = trimmed.slice(0, Math.max(0, trimmed.length - 48));
  }
  return `${trimmed.trimEnd()}\n...\n${probeLine}`;
}

function readStdinRaw(timeoutMs = 1500) {
  return new Promise(resolvePromise => {
    const chunks = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.off('data', onData);
      process.stdin.off('end', finish);
      process.stdin.off('close', finish);
      process.stdin.off('error', finish);
      process.stdin.pause();
      process.stdin.unref?.();
      resolvePromise(Buffer.concat(chunks).toString('utf8'));
    };
    const onData = chunk => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
      const txt = Buffer.concat(chunks).toString('utf8').trim();
      if (txt.startsWith('{') && txt.endsWith('}')) {
        try { JSON.parse(txt); finish(); } catch {}
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    timer.unref?.();
    process.stdin.on('data', onData);
    process.stdin.on('end', finish);
    process.stdin.on('close', finish);
    process.stdin.on('error', finish);
  });
}

async function runEmbeddedFastSnapshot(rawPayload, pluginRoot) {
  const target = join(pluginRoot, 'fast', 'session-start.mjs');
  if (!existsSync(target)) return '';

  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const origExit = process.exit.bind(process);
  const origStdinDesc = Object.getOwnPropertyDescriptor(process, 'stdin');

  let captured = '';
  let resolved = false;

  return new Promise(resolvePromise => {
    const finish = () => {
      if (resolved) return;
      resolved = true;
      clearTimeout(failsafe);
      process.stdout.write = origStdoutWrite;
      process.exit = origExit;
      if (origStdinDesc) {
        try { Object.defineProperty(process, 'stdin', origStdinDesc); } catch {}
      }
      try {
        const parsed = JSON.parse(captured.trim() || '{}');
        resolvePromise(parsed?.injectSteps?.[0]?.systemMessage?.systemMessage || '');
      } catch {
        resolvePromise('');
      }
    };

    const failsafe = setTimeout(finish, 3000);
    failsafe.unref?.();

    const replay = new Readable({ read() {} });
    replay.unref = () => {};
    replay.push(Buffer.from(rawPayload, 'utf8'));
    replay.push(null);

    try {
      Object.defineProperty(process, 'stdin', { value: replay, configurable: true });
    } catch {
      finish();
      return;
    }

    process.stdout.write = (chunk, encoding, cb) => {
      captured += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk ?? '');
      const callback = typeof encoding === 'function' ? encoding : cb;
      if (typeof callback === 'function') queueMicrotask(callback);
      return true;
    };
    process.exit = () => {
      finish();
    };

    import(pathToFileURL(target).href).catch(() => finish());
  });
}

function writeOutAndExit(text) {
  let done = false;
  const quit = () => {
    if (done) return;
    done = true;
    process.exit(0);
  };
  const timer = setTimeout(quit, 120);
  timer.unref?.();
  try {
    process.stdout.write(text, quit);
  } catch {
    quit();
  }
}

async function runCli() {
  const home = homedir();
  const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  process.env.AGY_FAST_AUTO_UPDATE = 'off';
  if (!process.env.PLUGIN_ROOT) process.env.PLUGIN_ROOT = pluginRoot;
  if (!process.env.AGY_PLUGIN_ROOT) process.env.AGY_PLUGIN_ROOT = pluginRoot;

  if (isSessionProbeDisabled({ home, env: process.env })) {
    writeOutAndExit('{}\n');
    return;
  }

  const raw = (await readStdinRaw()).trim();
  let payload = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed;
    } catch {}
  }

  const probeNotices = collectForgeProbeNotices(payload, { home, env: process.env });
  let fastSnapshot = '';
  if (raw && !isLegacyFastEnabled(home)) {
    fastSnapshot = await runEmbeddedFastSnapshot(raw, pluginRoot);
  }

  const merged = mergeSnapshotAndProbe(fastSnapshot, probeNotices);
  if (!merged) {
    writeOutAndExit('{}\n');
    return;
  }

  const response = {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: merged
        }
      }
    ]
  };
  writeOutAndExit(`${JSON.stringify(response)}\n`);
}

function isDirectEntry() {
  try {
    const selfPath = fileURLToPath(import.meta.url);
    const arg1 = process.argv[1];
    if (!arg1) return false;
    return realNorm(selfPath) === realNorm(arg1);
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  runCli().catch(() => writeOutAndExit('{}\n'));
}
