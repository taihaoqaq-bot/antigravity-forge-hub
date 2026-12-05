/**
 * Zero-dependency leaf helpers shared by forge-toolchain.mjs and session-hook.mjs
 * so SessionStart never pays the parse cost of localization/UI modules.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

export function readJsonSafe(filePath, fallback = null) {
  try {
    if (!filePath || !existsSync(filePath)) return fallback;
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function isInsideOrSameDir(parentDir, candidateDir) {
  if (!parentDir || !candidateDir) return false;
  const p = resolve(parentDir);
  const c = resolve(candidateDir);
  const rel = relative(process.platform === 'win32' ? p.toLowerCase() : p, process.platform === 'win32' ? c.toLowerCase() : c);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function resolveForgeDataLayout({ home = homedir(), env = process.env, dataDir = '', sidecarDataDir = '' } = {}) {
  const resolvedHome = resolve(home);
  const defaultPluginData = join(resolvedHome, '.gemini', 'antigravity', 'plugin_data', 'ag-forge');
  const sidecarBase = join(resolvedHome, '.gemini', 'antigravity', 'sidecar_data');
  const defaultSidecarData = join(sidecarBase, 'ag-forge', 'forge-panel', 'data');
  const execDataEnv = String(env?.ANTIGRAVITY_EXECUTABLE_DATA_DIR || '').trim();
  const explicitPluginEnv = String(env?.AG_FORGE_DATA_DIR || '').trim();

  if (dataDir || sidecarDataDir) {
    return {
      pluginDataDir: resolve(dataDir || explicitPluginEnv || defaultPluginData),
      sidecarDataDir: resolve(sidecarDataDir || (execDataEnv || defaultSidecarData))
    };
  }

  if (execDataEnv && !isInsideOrSameDir(sidecarBase, execDataEnv)) {
    const isolatedRoot = resolve(execDataEnv);
    return {
      pluginDataDir: explicitPluginEnv ? resolve(explicitPluginEnv) : isolatedRoot,
      sidecarDataDir: join(isolatedRoot, 'forge-panel-data')
    };
  }

  return {
    pluginDataDir: explicitPluginEnv ? resolve(explicitPluginEnv) : defaultPluginData,
    sidecarDataDir: execDataEnv ? resolve(execDataEnv) : defaultSidecarData
  };
}

export function isLegacyPowertoolsEnabled(home = homedir()) {
  const resolvedHome = resolve(home);
  const configDir = join(resolvedHome, '.gemini', 'config');
  const ptManifest = join(configDir, 'plugins', 'agy-powertools', 'plugin.json');
  if (!existsSync(ptManifest)) return false;
  const config = readJsonSafe(join(configDir, 'config.json'), {});
  return config?.plugins?.['agy-powertools']?.enabled !== false;
}

export function isLegacyFastEnabled(home = homedir()) {
  const resolvedHome = resolve(home);
  const configDir = join(resolvedHome, '.gemini', 'config');
  const fastManifest = join(configDir, 'plugins', 'agy-fast', 'plugin.json');
  if (!existsSync(fastManifest)) return false;
  const config = readJsonSafe(join(configDir, 'config.json'), {});
  return config?.plugins?.['agy-fast']?.enabled !== false;
}
