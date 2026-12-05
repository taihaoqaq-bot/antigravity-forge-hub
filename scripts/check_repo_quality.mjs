#!/usr/bin/env node
/**
 * Repository quality, syntax, locale coverage, and compliance gate (used locally and in CI).
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const PLUGIN_ROOT = join(REPO_ROOT, 'plugins', 'ag-forge');

function walkFiles(dir, ignoreDirs = new Set(['.git', 'dist', 'node_modules', '__pycache__', '.codegraph'])) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, ignoreDirs));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

// 1. Version consistency across plugin.json, package.json, sidecar.json, marketplace.json
const pluginJson = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'plugin.json'), 'utf8'));
const pkgJson = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'));
const sidecarJson = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'sidecars', 'forge-panel', 'sidecar.json'), 'utf8'));
const marketJson = JSON.parse(readFileSync(join(REPO_ROOT, 'marketplace.json'), 'utf8'));

assert.equal(pluginJson.version, pkgJson.version, 'plugin.json and package.json version mismatch');
assert.equal(sidecarJson.env?.AG_FORGE_VERSION, pluginJson.version, 'sidecar.json AG_FORGE_VERSION mismatch');
assert.equal(marketJson.plugins?.[0]?.version, pluginJson.version, 'marketplace.json version mismatch');

// 2. AGENTS.md strict size <= 1024 UTF-8 bytes, no frontmatter, no middle-dot
const agentsBytes = readFileSync(join(PLUGIN_ROOT, 'rules', 'AGENTS.md'));
assert.ok(agentsBytes.length <= 1024, `AGENTS.md exceeds 1024 bytes: ${agentsBytes.length}`);
assert.equal(agentsBytes.toString('utf8').startsWith('---'), false, 'AGENTS.md must not have frontmatter');
assert.equal(agentsBytes.toString('utf8').includes('\u00b7'), false, 'AGENTS.md must not contain middle-dot');

// 3. Syntax check all JS/MJS under plugins/ag-forge and tests/
const jsFiles = [
  ...walkFiles(PLUGIN_ROOT).filter(f => /\.(?:js|mjs)$/.test(f)),
  ...walkFiles(join(REPO_ROOT, 'tests')).filter(f => /\.(?:js|mjs)$/.test(f))
];
for (const file of jsFiles) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`Syntax check failed for ${relative(REPO_ROOT, file)}: ${res.stderr}`);
  }
}

// 4. Locale coverage report across lib/locales/*.mjs
const localesDir = join(PLUGIN_ROOT, 'lib', 'locales');
const localeFiles = readdirSync(localesDir).filter(name => name.endsWith('.mjs') && name !== 'index.mjs').sort();
const localeReport = {};
let baselineKeys = null;
for (const name of localeFiles) {
  const mod = await import(pathToFileURL(join(localesDir, name)).href);
  const pack = mod.default || Object.values(mod).find(v => v && typeof v === 'object');
  const keys = new Set([
    ...Object.keys(pack?.entries || {}),
    ...Object.keys(pack?.uiEntries || {})
  ]);
  if (!baselineKeys || keys.size > baselineKeys.size) baselineKeys = keys;
  localeReport[name] = keys.size;
}
assert.ok(localeFiles.length >= 10, `Expected >=10 locale files, found ${localeFiles.length}`);

// 5. Compliance: pure ASCII filenames, MIT notices, no duplicate root skills/ag-host-bridge, no personal paths
assert.equal(existsSync(join(REPO_ROOT, 'skills', 'ag-host-bridge')), false, 'Duplicate root skills/ag-host-bridge should not exist');
const notices = readFileSync(join(PLUGIN_ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
assert.ok(notices.includes('WhiteBr1ck') && notices.includes('INK-Q/agy-fast') && notices.includes('MIT License'));
assert.ok(readFileSync(join(REPO_ROOT, 'SECURITY.md'), 'utf8').includes('remote-debugging-port'));

const allRepoFiles = walkFiles(REPO_ROOT);
const nonAscii = allRepoFiles.filter(f => !relative(REPO_ROOT, f).split(/[\\/]/).every(seg => /^[\x20-\x7e]+$/.test(seg)));
assert.deepEqual(nonAscii, [], `Non-ASCII paths found: ${nonAscii.join(', ')}`);

const piiHits = [];
const textExts = new Set(['.md', '.mjs', '.js', '.ps1', '.bat', '.tmpl', '.py', '.json', '.svg', '.txt', '.cmd', '.vbs', '.yml']);
const SECRET_OR_USER_PATH_RES = [
  /ghp_[A-Za-z0-9]{30,}/,
  /github_pat_[A-Za-z0-9_]{30,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /C:\\Users\\(?![%<]|TestUser\b|YourUser\b|user\b|username\b|name\b|Alice\b|Bob\b)[^\s\\"'`<>]+/i
];
for (const file of allRepoFiles) {
  if (!textExts.has(extname(file).toLowerCase())) continue;
  if (relative(REPO_ROOT, file).replace(/\\/g, '/') === 'scripts/check_repo_quality.mjs') continue;
  if (statSync(file).size > 2 * 1024 * 1024) continue;
  const txt = readFileSync(file, 'utf8');
  for (const rx of SECRET_OR_USER_PATH_RES) {
    if (rx.test(txt)) {
      piiHits.push(`${relative(REPO_ROOT, file)}:${rx.source.slice(0, 32)}`);
    }
  }
}
assert.deepEqual(piiHits, [], `Sensitive pattern hits found: ${piiHits.join(', ')}`);

console.log(JSON.stringify({
  ok: true,
  version: pluginJson.version,
  agentsBytes: agentsBytes.length,
  jsChecked: jsFiles.length,
  localeCount: localeFiles.length,
  maxLocaleKeys: baselineKeys?.size || 0,
  localeReport
}, null, 2));
