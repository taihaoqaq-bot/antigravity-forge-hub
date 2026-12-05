import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function readJsonSafe(filePath) {
  try {
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function isStandaloneAgyFastEnabled(home) {
  const configDir = join(home, '.gemini', 'config');
  if (!existsSync(join(configDir, 'plugins', 'agy-fast', 'plugin.json'))) return false;
  const cfg = readJsonSafe(join(configDir, 'config.json'));
  return cfg?.plugins?.['agy-fast']?.enabled !== false;
}

function isForgeSessionProbeDisabled(home) {
  const pluginSettings = readJsonSafe(join(home, '.gemini', 'antigravity', 'plugin_data', 'ag-forge', 'settings.json'));
  if (pluginSettings && pluginSettings.forgeSessionProbeEnabled === false) return true;
  const sidecarBase = join(home, '.gemini', 'antigravity', 'sidecar_data');
  for (const p of [
    join(sidecarBase, 'ag-forge', 'forge-panel', 'data', 'settings.json'),
    join(sidecarBase, 'forge-panel', 'data', 'settings.json')
  ]) {
    const cfg = readJsonSafe(p);
    if (cfg && cfg.sessionProbeEnabled === false) return true;
  }
  return false;
}

const home = homedir();
process.env.AGY_FAST_AUTO_UPDATE = 'off';

if (isStandaloneAgyFastEnabled(home) || isForgeSessionProbeDisabled(home)) {
  process.stdout.write('{}\n');
  process.exit(0);
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(scriptDir, '..');
if (!process.env.PLUGIN_ROOT) process.env.PLUGIN_ROOT = pluginRoot;
if (!process.env.AGY_PLUGIN_ROOT) process.env.AGY_PLUGIN_ROOT = pluginRoot;

const target = join(pluginRoot, 'fast', 'session-start.mjs');
if (!existsSync(target)) {
  process.stdout.write('{}\n');
  process.exit(0);
}

await import(pathToFileURL(target).href).catch(() => {
  process.stdout.write('{}\n');
  process.exit(0);
});
