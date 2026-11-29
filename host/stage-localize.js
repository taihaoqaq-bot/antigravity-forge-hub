'use strict';

// Electron's patched fs treats the archive path itself as an "inside-archive"
// path and throws ENOENT when we try to read/hash app.asar. Disable asar
// support so plain fs operations behave like real Node.
process.noAsar = true;

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const MAINT_DIR = __dirname;
const REPO_DIR = path.join(MAINT_DIR, 'repo');
const ASAR_LIB_PATH = path.join(MAINT_DIR, 'node_modules', '@electron', 'asar', 'lib', 'asar.js');
const RELEASES_API = 'https://api.github.com/repos/antigravity-cn-community/Antigravity-Chinese-Localization/releases?per_page=10';
const GIT_EXE = fs.existsSync('C:\\Program Files\\Git\\cmd\\git.exe')
  ? 'C:\\Program Files\\Git\\cmd\\git.exe'
  : 'git';
const CURL_EXE = fs.existsSync('C:\\Windows\\System32\\curl.exe')
  ? 'C:\\Windows\\System32\\curl.exe'
  : 'curl.exe';

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex').toLowerCase();
}

function normalizeVersion(v) {
  if (!v || typeof v !== 'string') return '';
  return v.trim().replace(/^v/i, '');
}

function parseProxyUrlToObj(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
    if (u.hostname && u.port) {
      return {
        url: `${u.protocol}//${u.hostname}:${u.port}`,
        host: u.hostname,
        port: Number(u.port),
        type: u.protocol.replace(':', '').toLowerCase(),
      };
    }
  } catch (_) {}
  return null;
}

function detectProxyConfig() {
  const localApp = process.env.LOCALAPPDATA || '';
  const modPath = path.join(localApp, 'AntigravityContextMeter', 'modules.json');
  try {
    if (fs.existsSync(modPath)) {
      const m = JSON.parse(fs.readFileSync(modPath, 'utf8'));
      const px = m && m.modules && m.modules.proxy;
      if (px) {
        if (px.enabled === false) return null;
        const parsed = parseProxyUrlToObj(px.proxyUrl || px.httpProxy || '');
        if (parsed) return parsed;
      }
    }
  } catch (_) {}

  const candidates = [
    path.join(localApp, 'Programs', 'antigravity', 'config.json'),
    path.join(MAINT_DIR, 'proxy-backup', 'config.json'),
  ];
  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (cfg && cfg.proxy && cfg.proxy.host && cfg.proxy.port) {
          return {
            host: String(cfg.proxy.host),
            port: Number(cfg.proxy.port),
            type: String(cfg.proxy.type || 'socks5').toLowerCase(),
          };
        }
      }
    } catch (_) {}
  }

  for (const k of ['AG_PROXY_URL', 'HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) {
    const parsed = parseProxyUrlToObj(process.env[k] || '');
    if (parsed) return parsed;
  }
  return null;
}

function buildProxyUrls() {
  const p = detectProxyConfig();
  const list = [];
  if (p && p.url) {
    list.push(p.url);
    if (p.host && p.port && !p.url.startsWith('socks')) {
      list.push(`socks5h://${p.host}:${p.port}`);
    }
  } else if (p && p.host && p.port) {
    list.push(`http://${p.host}:${p.port}`);
    list.push(`socks5h://${p.host}:${p.port}`);
  }
  list.push(null); // direct fallback
  return list;
}

function curlFetchToFile(url, destFile, timeoutSec = 60) {
  const proxies = buildProxyUrls();
  let lastErr = null;
  for (const proxyUrl of proxies) {
    const args = [
      '-fsSL',
      '--connect-timeout', '10',
      '--max-time', String(timeoutSec),
      '-A', 'Antigravity-Auto-Localizer/1.0',
      '-o', destFile,
    ];
    if (proxyUrl) {
      args.push('--proxy', proxyUrl);
    }
    args.push(url);
    try {
      execFileSync(CURL_EXE, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      if (fs.existsSync(destFile) && fs.statSync(destFile).size > 0) {
        return { ok: true, proxyUsed: proxyUrl || 'direct' };
      }
    } catch (err) {
      lastErr = err;
      try { if (fs.existsSync(destFile)) fs.unlinkSync(destFile); } catch (_) {}
    }
  }
  return { ok: false, error: lastErr ? String(lastErr.message || lastErr) : 'curl failed' };
}

function curlFetchJson(url, timeoutSec = 20) {
  const tmpFile = path.join(os.tmpdir(), `ag-json-${process.pid}-${Date.now()}.json`);
  try {
    const res = curlFetchToFile(url, tmpFile, timeoutSec);
    if (!res.ok) return { ok: false, error: res.error };
    const text = fs.readFileSync(tmpFile, 'utf8');
    return { ok: true, data: JSON.parse(text), proxyUsed: res.proxyUsed };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  } finally {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

function updateGitRepo() {
  if (!fs.existsSync(path.join(REPO_DIR, '.git'))) {
    return { updated: false, reason: 'no-git-repo' };
  }
  const proxies = buildProxyUrls();
  for (const proxyUrl of proxies) {
    const env = { ...process.env };
    if (proxyUrl) {
      env.HTTP_PROXY = proxyUrl;
      env.HTTPS_PROXY = proxyUrl;
    } else {
      delete env.HTTP_PROXY;
      delete env.HTTPS_PROXY;
    }
    try {
      execFileSync(GIT_EXE, ['-C', REPO_DIR, 'fetch', '--depth', '1', 'origin', 'master'], {
        env,
        timeout: 30000,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      execFileSync(GIT_EXE, ['-C', REPO_DIR, 'reset', '--hard', 'origin/master'], {
        env,
        timeout: 15000,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      const rev = execFileSync(GIT_EXE, ['-C', REPO_DIR, 'rev-parse', '--short', 'HEAD'], {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
      }).trim();
      return { updated: true, commit: rev, proxyUsed: proxyUrl || 'direct' };
    } catch (_) {}
  }
  let rev = 'unknown';
  try {
    rev = execFileSync(GIT_EXE, ['-C', REPO_DIR, 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
    }).trim();
  } catch (_) {}
  return { updated: false, commit: rev, reason: 'fetch-failed-using-local-cache' };
}

function parseSha256Sums(content, filename) {
  const lines = String(content || '').split(/\r?\n/);
  for (const line of lines) {
    const m = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (m && path.basename(m[2].trim()) === filename) {
      return m[1].toLowerCase();
    }
  }
  return null;
}

function verifyDistJsSyntax(extractDir) {
  const distDir = path.join(extractDir, 'dist');
  if (!fs.existsSync(distDir)) {
    throw new Error('Extracted app.asar missing dist directory');
  }
  let checkedCount = 0;
  const stack = [distDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.js')) {
        const code = fs.readFileSync(fullPath, 'utf8');
        try {
          new vm.Script(code, { filename: fullPath });
        } catch (err) {
          throw new Error(`Syntax check failed in ${path.relative(extractDir, fullPath)}: ${err.message}`);
        }
        checkedCount++;
      }
    }
  }
  if (checkedCount === 0) {
    throw new Error('No dist/*.js files found to verify');
  }
  return checkedCount;
}

function hasExtractedLocalizationMarkers(extractDir) {
  const candidates = [
    path.join(extractDir, 'dist', 'preload.js'),
    path.join(extractDir, 'dist', 'menu.js'),
  ];
  for (const f of candidates) {
    if (fs.existsSync(f)) {
      const content = fs.readFileSync(f, 'utf8');
      if (
        content.includes('DOM_TRANSLATOR_INJECTION') ||
        content.includes('Antigravity 2.0 Chinese Localization Engine') ||
        content.includes('menuTranslationMap')
      ) {
        return true;
      }
    }
  }
  return false;
}

function atomicPromote(tempFile, destFile, meta) {
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  const stageTmp = `${destFile}.tmp-${process.pid}-${Date.now()}`;
  fs.copyFileSync(tempFile, stageTmp);
  fs.renameSync(stageTmp, destFile);
  const metaPath = `${destFile}.meta.json`;
  const metaTmp = `${metaPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(metaTmp, JSON.stringify(meta, null, 2), 'utf8');
  fs.renameSync(metaTmp, metaPath);
}

function loadRepoHelpers() {
  const { readAsarPackageVersion } = require(path.join(REPO_DIR, 'asar-version.js'));
  const { isLocalizedAsar } = require(path.join(REPO_DIR, 'auto-restore.js'));
  return { readAsarPackageVersion, isLocalizedAsar };
}

function cmdInspect(asarPath) {
  const { readAsarPackageVersion, isLocalizedAsar } = loadRepoHelpers();
  if (!asarPath || !fs.existsSync(asarPath)) {
    return { ok: true, exists: false, path: asarPath || null };
  }
  const stat = fs.statSync(asarPath);
  const version = readAsarPackageVersion(asarPath);
  const localized = isLocalizedAsar(asarPath);
  const sha256 = sha256File(asarPath);
  return {
    ok: true,
    exists: true,
    path: path.resolve(asarPath),
    version,
    isLocalized: localized,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    sha256,
  };
}

function tryStrategy1GitHubRelease(targetVersion, workDir, helpers) {
  const relRes = curlFetchJson(RELEASES_API, 20);
  if (!relRes.ok || !Array.isArray(relRes.data)) {
    console.error(`[Strategy1] Failed to query GitHub Releases: ${relRes.error || 'invalid response'}`);
    return null;
  }

  const normTarget = normalizeVersion(targetVersion);
  const matchingReleases = relRes.data.filter((r) => {
    if (!r || r.draft || r.prerelease || !r.tag_name) return false;
    const normTag = normalizeVersion(r.tag_name);
    return normTag === normTarget || normTag.startsWith(`${normTarget}.`);
  });

  if (matchingReleases.length === 0) {
    console.error(`[Strategy1] No exact GitHub Release found for v${normTarget} (latest tag: ${relRes.data[0]?.tag_name || 'none'})`);
    return null;
  }

  const release = matchingReleases[0];
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const asarAsset =
    assets.find((a) => a.name === 'app.asar') ||
    assets.find((a) => a.name === 'app.asar.ready');
  if (!asarAsset || !asarAsset.browser_download_url) {
    console.error(`[Strategy1] Matching release ${release.tag_name} has no app.asar asset`);
    return null;
  }

  const dlAsar = path.join(workDir, 'release-app.asar');
  console.error(`[Strategy1] Downloading ${release.tag_name}/${asarAsset.name}...`);
  const dlRes = curlFetchToFile(asarAsset.browser_download_url, dlAsar, 90);
  if (!dlRes.ok) {
    console.error(`[Strategy1] Download failed: ${dlRes.error}`);
    return null;
  }

  const actualSha = sha256File(dlAsar);
  let expectedSha = null;
  if (typeof asarAsset.digest === 'string' && asarAsset.digest.toLowerCase().startsWith('sha256:')) {
    expectedSha = asarAsset.digest.slice(7).toLowerCase();
  }
  const sumsAsset = assets.find((a) => a.name === 'SHA256SUMS.txt');
  if (!expectedSha && sumsAsset && sumsAsset.browser_download_url) {
    const dlSums = path.join(workDir, 'SHA256SUMS.txt');
    const sumsRes = curlFetchToFile(sumsAsset.browser_download_url, dlSums, 20);
    if (sumsRes.ok) {
      expectedSha = parseSha256Sums(fs.readFileSync(dlSums, 'utf8'), asarAsset.name);
    }
  }
  if (expectedSha && actualSha !== expectedSha) {
    console.error(`[Strategy1] SHA-256 mismatch! expected=${expectedSha} actual=${actualSha}`);
    return null;
  }

  const pkgVer = normalizeVersion(helpers.readAsarPackageVersion(dlAsar));
  if (pkgVer !== normTarget) {
    console.error(`[Strategy1] Downloaded archive internal version (${pkgVer}) != target (${normTarget}), rejecting!`);
    return null;
  }
  if (!helpers.isLocalizedAsar(dlAsar)) {
    console.error(`[Strategy1] Downloaded archive missing localization fingerprint, rejecting!`);
    return null;
  }

  return {
    asarFile: dlAsar,
    sha256: actualSha,
    method: 'github-release',
    releaseTag: release.tag_name,
    assetName: asarAsset.name,
  };
}

async function tryStrategy2DynamicInject(sourceAsarPath, targetVersion, workDir, helpers, noNetwork) {
  let repoStatus = { updated: false, commit: 'local' };
  if (!noNetwork) {
    repoStatus = updateGitRepo();
    console.error(`[Strategy2] Repo sync: ${JSON.stringify(repoStatus)}`);
  }

  const asarMod = await import(pathToFileURL(ASAR_LIB_PATH).href);
  const extractDir = path.join(workDir, 'extracted');
  const packedAsar = path.join(workDir, 'dynamic-app.asar');

  console.error(`[Strategy2] Extracting ${sourceAsarPath}...`);
  asarMod.extractAll(sourceAsarPath, extractDir);

  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(REPO_DIR)) {
      delete require.cache[key];
    }
  }

  const origLog = console.log;
  console.log = (...args) => console.error('[localize]', ...args);
  const savedArgv = process.argv;
  try {
    process.argv = [process.execPath, path.join(REPO_DIR, 'localize.js')];
    const locMod = require(path.join(REPO_DIR, 'localize.js'));
    if (typeof locMod.applyTranslations !== 'function') {
      throw new Error('repo/localize.js does not export applyTranslations');
    }
    locMod.applyTranslations(extractDir);
  } finally {
    process.argv = savedArgv;
    console.log = origLog;
  }

  const pkgJsonPath = path.join(extractDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const extractedVer = normalizeVersion(pkg.version);
  const normTarget = normalizeVersion(targetVersion);
  if (extractedVer !== normTarget) {
    throw new Error(`Extracted package.json version mismatch: ${extractedVer} !== ${normTarget}`);
  }

  const checkedJsCount = verifyDistJsSyntax(extractDir);
  console.error(`[Strategy2] Verified syntax of ${checkedJsCount} dist/*.js files.`);

  if (!hasExtractedLocalizationMarkers(extractDir)) {
    throw new Error('Localization markers not found after applyTranslations');
  }

  console.error(`[Strategy2] Packing localized app.asar...`);
  await asarMod.createPackageWithOptions(extractDir, packedAsar, {
    unpackDir: '**/chrome-devtools-mcp/**',
  });

  const packedStat = fs.statSync(packedAsar);
  if (packedStat.size < 1024 * 1024) {
    throw new Error(`Packed app.asar unexpectedly small: ${packedStat.size} bytes`);
  }
  const packedVer = normalizeVersion(helpers.readAsarPackageVersion(packedAsar));
  if (packedVer !== normTarget) {
    throw new Error(`Packed app.asar version mismatch: ${packedVer} !== ${normTarget}`);
  }
  if (!helpers.isLocalizedAsar(packedAsar)) {
    throw new Error('Packed app.asar missing localization fingerprint');
  }

  return {
    asarFile: packedAsar,
    sha256: sha256File(packedAsar),
    method: 'dynamic-inject',
    repoCommit: repoStatus.commit || 'unknown',
    checkedJsCount,
  };
}

async function cmdPrepare(sourceAsarPath, outputStagedPath, options) {
  if (!sourceAsarPath || !outputStagedPath) {
    throw new Error('Usage: prepare <sourceAsarPath> <outputStagedPath> [--no-network]');
  }
  if (!fs.existsSync(sourceAsarPath)) {
    throw new Error(`Source app.asar not found: ${sourceAsarPath}`);
  }

  const helpers = loadRepoHelpers();
  const sourceSha256 = sha256File(sourceAsarPath);
  const targetVersion = normalizeVersion(helpers.readAsarPackageVersion(sourceAsarPath));
  if (!targetVersion) {
    throw new Error('Unable to read version from source app.asar');
  }
  if (helpers.isLocalizedAsar(sourceAsarPath)) {
    return {
      ok: true,
      status: 'ALREADY_LOCALIZED',
      targetVersion,
      sourceSha256,
    };
  }

  const metaPath = `${outputStagedPath}.meta.json`;
  if (fs.existsSync(outputStagedPath) && fs.existsSync(metaPath) && !options.force) {
    try {
      const existingMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (
        existingMeta.targetVersion === targetVersion &&
        existingMeta.sourceSha256 === sourceSha256 &&
        existingMeta.stagedSha256 === sha256File(outputStagedPath) &&
        normalizeVersion(helpers.readAsarPackageVersion(outputStagedPath)) === targetVersion &&
        helpers.isLocalizedAsar(outputStagedPath)
      ) {
        return {
          ok: true,
          status: 'STAGED_CACHE_HIT',
          ...existingMeta,
        };
      }
    } catch (_) {}
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-stage-'));
  try {
    let result = null;
    if (!options.noNetwork) {
      console.error('[Strategy1] Skipped: upstream Release app.asar may lack community patch; using dynamic inject.');
    }
    if (!result) {
      result = await tryStrategy2DynamicInject(
        sourceAsarPath,
        targetVersion,
        workDir,
        helpers,
        options.noNetwork
      );
    }

    const meta = {
      targetVersion,
      sourceSha256,
      stagedSha256: result.sha256,
      method: result.method,
      releaseTag: result.releaseTag || null,
      repoCommit: result.repoCommit || null,
      checkedJsCount: result.checkedJsCount || null,
      stagedSize: fs.statSync(result.asarFile).size,
      createdAt: new Date().toISOString(),
    };
    atomicPromote(result.asarFile, outputStagedPath, meta);
    return {
      ok: true,
      status: 'STAGED',
      outputStagedPath: path.resolve(outputStagedPath),
      ...meta,
    };
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch (_) {}
  }
}

function cmdVerifyStaged(sourceAsarPath, stagedAsarPath) {
  const helpers = loadRepoHelpers();
  const metaPath = `${stagedAsarPath}.meta.json`;
  if (!fs.existsSync(sourceAsarPath) || !fs.existsSync(stagedAsarPath) || !fs.existsSync(metaPath)) {
    return { ok: false, reason: 'missing-files' };
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const sourceVer = normalizeVersion(helpers.readAsarPackageVersion(sourceAsarPath));
  const stagedVer = normalizeVersion(helpers.readAsarPackageVersion(stagedAsarPath));
  const sourceLoc = helpers.isLocalizedAsar(sourceAsarPath);
  const stagedLoc = helpers.isLocalizedAsar(stagedAsarPath);
  const sourceSha = sha256File(sourceAsarPath);
  const stagedSha = sha256File(stagedAsarPath);

  if (sourceLoc) return { ok: false, reason: 'source-already-localized', sourceVer };
  if (!stagedLoc) return { ok: false, reason: 'staged-not-localized', stagedVer };
  if (!sourceVer || sourceVer !== stagedVer) {
    return { ok: false, reason: 'version-mismatch', sourceVer, stagedVer };
  }
  if (meta.sourceSha256 !== sourceSha) {
    return { ok: false, reason: 'source-changed', expected: meta.sourceSha256, actual: sourceSha };
  }
  if (meta.stagedSha256 !== stagedSha) {
    return { ok: false, reason: 'staged-corrupted', expected: meta.stagedSha256, actual: stagedSha };
  }
  return { ok: true, sourceVer, stagedVer, sourceSha, stagedSha, method: meta.method };
}

(async () => {
  const args = process.argv.slice(2);
  const cmd = args[0];
  try {
    let out;
    if (cmd === 'inspect') {
      out = cmdInspect(args[1]);
    } else if (cmd === 'prepare') {
      const noNetwork = args.includes('--no-network');
      const force = args.includes('--force');
      const pos = args.slice(1).filter((a) => !a.startsWith('--'));
      out = await cmdPrepare(pos[0], pos[1], { noNetwork, force });
    } else if (cmd === 'verify-staged') {
      out = cmdVerifyStaged(args[1], args[2]);
    } else {
      throw new Error(`Unknown command: ${cmd || '(none)'}. Supported: inspect | prepare | verify-staged`);
    }
    process.stdout.write(JSON.stringify(out) + '\n');
    process.exit(out && out.ok === false ? 2 : 0);
  } catch (err) {
    process.stdout.write(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) }) + '\n');
    process.exit(1);
  }
})();
