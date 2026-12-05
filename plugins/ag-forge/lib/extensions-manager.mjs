import { execFile } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJsonSafe, resolveForgeDataLayout } from './forge-paths.mjs';
import { matchProtectedPath } from './host-guard.mjs';
import { auditSkillDirectory } from './skill-auditor.mjs';

const PLUGIN_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

function normPathKey(rawPath, platform = process.platform) {
  const resolved = resolve(String(rawPath || ''));
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function safePathToFileUri(rawPath) {
  if (!rawPath) return '';
  try {
    return pathToFileURL(resolve(String(rawPath))).href;
  } catch {
    return '';
  }
}

function resolveAgyExe(env = process.env, home = homedir(), customExe = '') {
  if (customExe && existsSync(customExe)) return customExe;
  const localAppData = env?.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const candidate = join(localAppData, 'agy', 'bin', process.platform === 'win32' ? 'agy.exe' : 'agy');
  if (existsSync(candidate)) return candidate;
  return process.platform === 'win32' ? 'agy.exe' : 'agy';
}

function runAgyExec(exePath, args, { env = process.env, cwd = homedir(), timeoutMs = 15_000 } = {}) {
  return new Promise(resolvePromise => {
    const childEnv = {
      ...env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      CODEGRAPH_TELEMETRY: '0'
    };
    execFile(exePath, args, { cwd, env: childEnv, timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolvePromise({
        ok: !err,
        exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
        errorMessage: err ? String(err.message || '') : ''
      });
    });
  });
}

function stripYamlQuotes(value) {
  const s = String(value || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Parse `name` and `description` from SKILL.md YAML frontmatter,
 * supporting single-line strings and multi-line folded/literal blocks.
 */
export function parseSkillFrontmatter(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { name: '', description: '' };

  const lines = match[1].split(/\r?\n/);
  const fields = { name: '', description: '' };

  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const rest = kv[2].trim();
    if (key !== 'name' && key !== 'description') continue;

    if (rest === '>' || rest === '>-' || rest === '|' || rest === '|-') {
      const collected = [];
      let baseIndent = null;
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (nextLine.trim() === '') {
          collected.push('');
          i++;
          continue;
        }
        const indentMatch = nextLine.match(/^(\s+)/);
        if (!indentMatch) break;
        if (baseIndent === null) baseIndent = indentMatch[1].length;
        else if (indentMatch[1].length < baseIndent && /^[A-Za-z0-9_-]+\s*:/.test(nextLine.trim())) break;
        collected.push(nextLine.slice(Math.min(baseIndent, indentMatch[1].length)).trimEnd());
        i++;
      }
      const sep = rest.startsWith('|') ? '\n' : ' ';
      fields[key] = collected.join(sep).replace(/\s+/g, ' ').trim();
    } else {
      fields[key] = stripYamlQuotes(rest);
    }
  }
  return fields;
}

function countDirFiles(dirPath, limit = 200) {
  let count = 0;
  const walk = current => {
    if (count >= limit) return;
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (count >= limit) break;
      if (entry.name === '__pycache__' || entry.name === '.git') continue;
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else count++;
    }
  };
  walk(dirPath);
  return count;
}

function isInsideDir(targetPath, rootDir) {
  if (!targetPath || !rootDir) return false;
  const a = normPathKey(targetPath);
  const b = normPathKey(rootDir);
  if (!a || !b) return false;
  const sep = process.platform === 'win32' ? '\\' : '/';
  return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
}

function readPluginManifest(pluginPath) {
  const primary = readJsonSafe(join(pluginPath, 'plugin.json'), null);
  if (primary && typeof primary === 'object') return primary;
  const alt = readJsonSafe(join(pluginPath, '.antigravity-plugin', 'plugin.json'), null);
  return alt && typeof alt === 'object' ? alt : {};
}

function countPluginSidecars(pluginPath) {
  const sidecarsDir = join(pluginPath, 'sidecars');
  if (!existsSync(sidecarsDir)) return 0;
  try {
    return readdirSync(sidecarsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && existsSync(join(sidecarsDir, entry.name, 'sidecar.json')))
      .length;
  } catch {
    return 0;
  }
}

function scanPluginFallback(home, workspace) {
  const cfgPath = join(home, '.gemini', 'config', 'config.json');
  const cfg = readJsonSafe(cfgPath, {});
  const cfgPlugins = cfg?.plugins && typeof cfg.plugins === 'object' ? cfg.plugins : {};
  const roots = [join(home, '.gemini', 'config', 'plugins')];
  if (workspace && existsSync(workspace)) {
    roots.push(join(workspace, '.agents', 'plugins'), join(workspace, '.agent', 'plugins'));
  }

  const out = [];
  const seen = new Set();
  for (const root of roots) {
    if (!existsSync(root)) continue;
    let entries;
    try { entries = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const pluginPath = join(root, entry.name);
      const manifest = readPluginManifest(pluginPath);
      if (!manifest || !Object.keys(manifest).length) continue;
      const key = normPathKey(pluginPath);
      if (seen.has(key)) continue;
      seen.add(key);

      const dirName = entry.name;
      const name = String(manifest.name || dirName);
      const cfgEntry = cfgPlugins[dirName] || cfgPlugins[name] || null;
      const enabled = cfgEntry ? cfgEntry.disabled !== true : manifest.disabled !== true;
      const skillsDir = join(pluginPath, 'skills');
      const skillNames = existsSync(skillsDir)
        ? readdirSync(skillsDir, { withFileTypes: true })
            .filter(d => (d.isDirectory() || d.isSymbolicLink()) && existsSync(join(skillsDir, d.name, 'SKILL.md')))
            .map(d => d.name)
        : [];
      const rulesDir = join(pluginPath, 'rules');
      const rules = existsSync(rulesDir)
        ? readdirSync(rulesDir).filter(f => /\.md$/i.test(f))
        : [];
      const mcpCfg = readJsonSafe(join(pluginPath, 'mcp_config.json'), {});
      const mcpServers = mcpCfg?.mcpServers && typeof mcpCfg.mcpServers === 'object' ? Object.keys(mcpCfg.mcpServers) : [];
      const hooksCfg = readJsonSafe(join(pluginPath, 'hooks.json'), {});
      const hooks = hooksCfg && typeof hooksCfg === 'object' ? Object.keys(hooksCfg).filter(k => k !== '$schema') : [];
      const agentsDir = join(pluginPath, 'agents');
      const agents = existsSync(agentsDir)
        ? readdirSync(agentsDir).filter(f => /\.md$/i.test(f)).map(f => f.replace(/\.md$/i, ''))
        : [];

      out.push({
        name,
        enabled,
        version: String(manifest.version || ''),
        path: pluginPath,
        skills: skillNames,
        rules,
        mcpServers,
        hooks,
        agents
      });
    }
  }
  return out;
}

function enrichPluginRecord(raw, workspace) {
  const pluginPath = String(raw?.path || '').trim();
  const manifest = pluginPath ? readPluginManifest(pluginPath) : {};
  const dirName = pluginPath ? basename(pluginPath) : String(raw?.name || '');
  const name = String(raw?.name || manifest.name || dirName);
  const displayName = String(manifest.displayName || name);
  const isSelf = name === 'ag-forge' || dirName === 'ag-forge';
  const isBuiltin = /[\\/]builtin[\\/]plugins[\\/]/i.test(pluginPath);
  const rawSkills = Array.isArray(raw?.skills) ? raw.skills : [];
  const rawRules = Array.isArray(raw?.rules) ? raw.rules : [];
  const rawMcp = Array.isArray(raw?.mcpServers) ? raw.mcpServers : [];
  const rawHooks = Array.isArray(raw?.hooks) ? raw.hooks : [];
  const rawAgents = Array.isArray(raw?.agents) ? raw.agents : [];

  return {
    name,
    dirName,
    displayName,
    version: String(raw?.version || manifest.version || ''),
    enabled: Boolean(raw?.enabled),
    source: String(raw?.source || (isSelf ? 'local' : '')),
    description: String(manifest.description || ''),
    license: String(manifest.license || ''),
    homepage: String(manifest.homepage || ''),
    repository: typeof manifest.repository === 'string' ? manifest.repository : String(manifest.repository?.url || ''),
    path: pluginPath,
    fileUri: safePathToFileUri(pluginPath),
    scope: workspace && isInsideDir(pluginPath, workspace) ? 'workspace' : 'global',
    isSelf,
    isBuiltin,
    removable: !isSelf && !isBuiltin,
    canToggle: !isSelf && !isBuiltin,
    skills: rawSkills,
    rules: rawRules,
    mcpServers: rawMcp,
    hooks: rawHooks,
    agents: rawAgents,
    sidecarCount: pluginPath ? countPluginSidecars(pluginPath) : 0
  };
}

function scanSkillDir(rootDir, scope, seenRoots, extra = {}) {
  if (!rootDir || !existsSync(rootDir)) return [];
  const rootKey = normPathKey(rootDir);
  if (seenRoots.has(rootKey)) return [];
  seenRoots.add(rootKey);

  let entries;
  try {
    entries = readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const out = [];
  for (const entry of entries) {
    if (!entry.name || entry.name.startsWith('.')) continue;
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;

    const fullPath = join(rootDir, entry.name);
    let lstat;
    try { lstat = lstatSync(fullPath); } catch { continue; }
    const isSymlink = lstat.isSymbolicLink();
    if (isSymlink) {
      try {
        if (!statSync(fullPath).isDirectory()) continue;
      } catch {
        continue;
      }
    }

    const skillMdPath = join(fullPath, 'SKILL.md');
    if (!existsSync(skillMdPath)) continue;

    let rawMd = '';
    try { rawMd = readFileSync(skillMdPath, 'utf8'); } catch {}
    const parsed = parseSkillFrontmatter(rawMd);
    const skillName = parsed.name || entry.name;

    out.push({
      id: `${scope}:${normPathKey(fullPath)}`,
      name: skillName,
      dirName: entry.name,
      description: parsed.description || '',
      scope,
      path: fullPath,
      fileUri: safePathToFileUri(fullPath),
      rootDir,
      isSymlink,
      fileCount: countDirFiles(fullPath),
      removable: scope === 'user' || scope === 'workspace',
      pluginName: extra.pluginName || '',
      pluginDisplayName: extra.pluginDisplayName || '',
      pluginEnabled: extra.pluginEnabled !== undefined ? Boolean(extra.pluginEnabled) : true
    });
  }
  return out;
}

/**
 * Enumerate all installed Antigravity plugins and skills across user, workspace, plugin, and builtin scopes.
 */
export async function listInstalledExtensions({ home = homedir(), env = process.env, workspace = '', agyExe = '' } = {}) {
  const validWs = workspace && existsSync(workspace) ? resolve(String(workspace)) : '';
  const exePath = resolveAgyExe(env, home, agyExe);
  const userPluginsDir = join(home, '.gemini', 'config', 'plugins');
  const userSkillsDir = join(home, '.gemini', 'config', 'skills');

  let rawPlugins = null;
  let cliError = '';
  const cliRes = await runAgyExec(exePath, ['plugin', 'list', '--json'], { env, cwd: home, timeoutMs: 12_000 });
  if (cliRes.ok && cliRes.stdout) {
    try {
      const parsed = JSON.parse(cliRes.stdout);
      if (Array.isArray(parsed)) rawPlugins = parsed;
    } catch (err) {
      cliError = err.message;
    }
  } else {
    cliError = cliRes.stderr || cliRes.errorMessage || '';
  }

  if (!rawPlugins) {
    rawPlugins = scanPluginFallback(home, validWs);
  }

  const plugins = rawPlugins
    .map(item => enrichPluginRecord(item, validWs))
    .sort((a, b) => {
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });

  const seenRoots = new Set();
  const skills = [];

  skills.push(...scanSkillDir(userSkillsDir, 'user', seenRoots));
  skills.push(...scanSkillDir(join(home, '.gemini', 'antigravity', 'skills'), 'user', seenRoots));

  if (validWs) {
    skills.push(...scanSkillDir(join(validWs, '.agents', 'skills'), 'workspace', seenRoots));
    skills.push(...scanSkillDir(join(validWs, '.agent', 'skills'), 'workspace', seenRoots));
  }

  for (const plugin of plugins) {
    if (!plugin.path) continue;
    const found = scanSkillDir(join(plugin.path, 'skills'), 'plugin', seenRoots, {
      pluginName: plugin.name,
      pluginDisplayName: plugin.displayName,
      pluginEnabled: plugin.enabled
    });
    skills.push(...found);

    const foundNames = new Set(found.map(s => s.name.toLowerCase()));
    const foundDirs = new Set(found.map(s => s.dirName.toLowerCase()));
    for (const declared of plugin.skills) {
      const low = String(declared || '').trim().toLowerCase();
      if (!low || foundNames.has(low) || foundDirs.has(low)) continue;
      skills.push({
        id: `plugin:${plugin.name}:${declared}`,
        name: String(declared),
        dirName: String(declared),
        description: '',
        scope: 'plugin',
        path: plugin.path,
        fileUri: plugin.fileUri,
        rootDir: plugin.path,
        isSymlink: false,
        fileCount: 0,
        removable: false,
        pluginName: plugin.name,
        pluginDisplayName: plugin.displayName,
        pluginEnabled: plugin.enabled
      });
    }
  }

  skills.push(...scanSkillDir(join(home, '.gemini', 'antigravity', 'builtin', 'skills'), 'builtin', seenRoots));

  const activeNameCounts = new Map();
  for (const s of skills) {
    if (s.scope === 'plugin' && !s.pluginEnabled) continue;
    const key = String(s.name || s.dirName).trim().toLowerCase();
    if (!key) continue;
    activeNameCounts.set(key, (activeNameCounts.get(key) || 0) + 1);
  }
  for (const s of skills) {
    const key = String(s.name || s.dirName).trim().toLowerCase();
    const isActive = s.scope !== 'plugin' || s.pluginEnabled;
    s.duplicateCount = isActive && key ? (activeNameCounts.get(key) || 1) : 1;
  }

  const scopeRank = { user: 0, workspace: 1, plugin: 2, builtin: 3 };
  skills.sort((a, b) => (scopeRank[a.scope] ?? 9) - (scopeRank[b.scope] ?? 9) || a.name.localeCompare(b.name));

  const summary = {
    totalPlugins: plugins.length,
    enabledPlugins: plugins.filter(p => p.enabled).length,
    totalSkills: skills.length,
    userSkills: skills.filter(s => s.scope === 'user').length,
    workspaceSkills: skills.filter(s => s.scope === 'workspace').length,
    pluginSkills: skills.filter(s => s.scope === 'plugin').length,
    builtinSkills: skills.filter(s => s.scope === 'builtin').length,
    duplicateSkills: skills.filter(s => s.duplicateCount > 1).length
  };

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    workspace: validWs,
    cliFallback: Boolean(cliError),
    roots: { userSkillsDir, userPluginsDir },
    summary,
    plugins,
    skills
  };
}

function validatePluginNameInput(rawName) {
  const name = String(rawName || '').trim();
  if (!name || !PLUGIN_NAME_RE.test(name) || name === '.' || name === '..') {
    throw new Error('无效的插件标识');
  }
  return name;
}

/**
 * Enable or disable an installed plugin through the official `agy plugin` CLI.
 */
export async function toggleInstalledPlugin({ name: rawName, enable, home = homedir(), env = process.env, agyExe = '' } = {}) {
  const name = validatePluginNameInput(rawName);
  const nextEnable = Boolean(enable);
  if (name === 'ag-forge' && !nextEnable) {
    throw new Error('请使用常规页顶部的“启用 AG Forge”开关或原生插件页停用 AG Forge');
  }

  const exePath = resolveAgyExe(env, home, agyExe);
  const action = nextEnable ? 'enable' : 'disable';
  const res = await runAgyExec(exePath, ['plugin', action, name], { env, cwd: home, timeoutMs: 20_000 });
  if (!res.ok) {
    throw new Error(res.stderr || res.stdout || res.errorMessage || `插件${nextEnable ? '启用' : '停用'}失败`);
  }
  return { ok: true, name, enabled: nextEnable, output: res.stdout || res.stderr };
}

/**
 * Uninstall a non-self, non-builtin plugin through the official `agy plugin uninstall` CLI.
 */
export async function uninstallInstalledPlugin({ name: rawName, home = homedir(), env = process.env, agyExe = '' } = {}) {
  const name = validatePluginNameInput(rawName);
  if (name === 'ag-forge') {
    throw new Error('不能在 AG Forge 工作台内卸载正在运行中的自身，请前往原生“自定义 -> 已安装”页面操作');
  }

  const listing = await listInstalledExtensions({ home, env, agyExe });
  const target = listing.plugins.find(p => p.name === name || p.dirName === name);
  if (!target) {
    throw new Error(`未找到已安装的插件: ${name}`);
  }
  if (target.isBuiltin || !target.removable) {
    throw new Error(`插件 ${target.displayName || name} 为系统内置或受保护插件，不允许卸载`);
  }

  const exePath = resolveAgyExe(env, home, agyExe);
  const res = await runAgyExec(exePath, ['plugin', 'uninstall', target.name], { env, cwd: home, timeoutMs: 30_000 });
  if (!res.ok) {
    throw new Error(res.stderr || res.stdout || res.errorMessage || `卸载插件 ${name} 失败`);
  }
  return { ok: true, name: target.name, output: res.stdout || res.stderr };
}

/**
 * Safely delete an independent user/workspace skill directory (or unlink a symlink without touching its source).
 */
export function removeInstalledSkill({ skillPath, scope, home = homedir(), workspace = '' } = {}) {
  if (scope !== 'user' && scope !== 'workspace') {
    throw new Error('系统内置技能或插件自带技能不允许直接删除');
  }
  const rawPath = String(skillPath || '').trim();
  if (!rawPath || rawPath.includes('\0')) {
    throw new Error('无效的技能路径');
  }

  const target = resolve(rawPath);
  if (matchProtectedPath(target, { home })) {
    throw new Error('目标命中受保护的宿主机核心路径，已由共享安全护栏拦截');
  }
  const allowedRoots = scope === 'user'
    ? [resolve(home, '.gemini', 'config', 'skills'), resolve(home, '.gemini', 'antigravity', 'skills')]
    : (() => {
        const ws = String(workspace || '').trim();
        if (!ws || !existsSync(ws)) throw new Error('工作区路径不存在，无法删除工作区技能');
        return [resolve(ws, '.agents', 'skills'), resolve(ws, '.agent', 'skills')];
      })();

  const parentDir = dirname(target);
  const parentKey = normPathKey(parentDir);
  const matchedRoot = allowedRoots.find(root => normPathKey(root) === parentKey);
  if (!matchedRoot || normPathKey(target) === normPathKey(matchedRoot)) {
    throw new Error('拒绝删除越界目录或技能根目录本身');
  }
  // Also ensure the parent directory is not a symlink escaping outside allowed roots.
  if (existsSync(matchedRoot)) {
    try {
      if (normPathKey(realpathSync(parentDir)) !== normPathKey(realpathSync(matchedRoot))) {
        throw new Error('技能父目录解析异常，已拦截删除');
      }
    } catch (err) {
      throw err;
    }
  }

  if (!existsSync(target)) {
    let linkExists = false;
    try { lstatSync(target); linkExists = true; } catch {}
    if (!linkExists) throw new Error('技能目录不存在或已被移除');
  }

  const lstat = lstatSync(target);
  if (lstat.isSymbolicLink()) {
    // Only unlink the symlink itself so the referenced source folder remains untouched.
    try {
      unlinkSync(target);
    } catch (err) {
      if (process.platform === 'win32' && (err?.code === 'EPERM' || err?.code === 'EISDIR' || err?.code === 'EACCES')) {
        rmdirSync(target);
      } else {
        throw err;
      }
    }
    return { ok: true, removedPath: target, wasSymlink: true };
  }

  if (!lstat.isDirectory()) {
    throw new Error('目标不是有效的技能目录');
  }
  if (!existsSync(join(target, 'SKILL.md'))) {
    throw new Error('目标目录缺少 SKILL.md，已拒绝删除');
  }

  rmSync(target, { recursive: true, force: true });
  return { ok: true, removedPath: target, wasSymlink: false };
}

const GITHUB_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const GITHUB_BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const SAFE_SKILL_DIR_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

/**
 * Run static security audit on an installed skill directory.
 */
export function auditInstalledSkill({ skillPath } = {}) {
  const rawPath = String(skillPath || '').trim();
  if (!rawPath || rawPath.includes('\0')) {
    throw new Error('无效的技能路径');
  }
  const target = resolve(rawPath);
  if (!existsSync(target)) {
    throw new Error('技能目录不存在');
  }
  return auditSkillDirectory(target);
}

/**
 * Parse and validate a GitHub repository / tree URL for safe Skill installation.
 */
export function parseGitHubSkillSource(rawUrl, explicitSubdir = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('请输入 GitHub 仓库链接');
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('GitHub 链接格式无效，请输入 https://github.com/<owner>/<repo> 形式');
  }
  if (parsed.protocol !== 'https:' || (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com')) {
    throw new Error('出于安全限制，仅允许从 https://github.com/ 仓库安装技能');
  }
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new Error('GitHub 链接缺少仓库所有者或仓库名');
  }
  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!GITHUB_SLUG_RE.test(owner) || !GITHUB_SLUG_RE.test(repo) || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    throw new Error('GitHub 仓库名称包含非法字符');
  }

  let branch = '';
  let urlSubdir = '';
  if (segments.length >= 4 && (segments[2] === 'tree' || segments[2] === 'blob')) {
    branch = decodeURIComponent(segments[3]);
    if (!GITHUB_BRANCH_RE.test(branch) || branch.includes('..')) {
      throw new Error('GitHub 分支名称无效');
    }
    const rest = segments.slice(4).map(s => decodeURIComponent(s));
    if (segments[2] === 'blob' && rest.length > 0 && /^SKILL\.md$/i.test(rest[rest.length - 1])) {
      rest.pop();
    }
    urlSubdir = rest.join('/');
  }

  const rawSubdir = String(explicitSubdir || urlSubdir || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (rawSubdir) {
    const parts = rawSubdir.split('/').filter(Boolean);
    if (parts.some(p => p === '.' || p === '..' || p.includes('\0'))) {
      throw new Error('子目录路径包含越界片段，已拒绝');
    }
  }

  return {
    owner,
    repo,
    branch,
    subdir: rawSubdir,
    cloneUrl: `https://github.com/${owner}/${repo}.git`
  };
}

function runGitClone(cloneUrl, destDir, { branch = '', env = process.env, timeoutMs = 45_000 } = {}) {
  return new Promise(resolvePromise => {
    const args = ['clone', '--depth', '1'];
    if (branch) args.push('--branch', branch);
    args.push('--', cloneUrl, destDir);
    execFile('git', args, { env, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolvePromise({
        ok: !err,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
        errorMessage: err ? String(err.message || '') : ''
      });
    });
  });
}

function sanitizeSkillDirName(rawName, fallback = 'skill') {
  const clean = String(rawName || '').trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (clean && SAFE_SKILL_DIR_RE.test(clean) && clean !== '.' && clean !== '..') return clean;
  const fb = String(fallback || 'skill').trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return (fb && SAFE_SKILL_DIR_RE.test(fb)) ? fb : 'custom-skill';
}

/**
 * Safely clone a GitHub Skill repository into an isolated temp stage,
 * run mandatory static security audit (reusing host-guard rules), and install on pass.
 */
export async function installSkillFromGitHub({
  repoUrl,
  subdir = '',
  scope = 'user',
  home = homedir(),
  workspace = '',
  forceDanger = false,
  overwrite = false,
  env = process.env,
  fetcher = null
} = {}) {
  if (scope !== 'user' && scope !== 'workspace') {
    throw new Error('仅支持安装到用户全局（user）或当前工作区（workspace）作用域');
  }
  const source = parseGitHubSkillSource(repoUrl, subdir);
  let targetRoot = resolve(home, '.gemini', 'config', 'skills');
  if (scope === 'workspace') {
    const ws = String(workspace || '').trim();
    if (!ws || !existsSync(ws)) {
      throw new Error('当前未检测到有效工作区目录，请改为安装到用户全局');
    }
    targetRoot = resolve(ws, '.agents', 'skills');
  }

  const stageRoot = mkdtempSync(join(tmpdir(), 'ag-forge-skill-install-'));
  const cloneDir = join(stageRoot, 'repo');

  try {
    if (typeof fetcher === 'function') {
      await fetcher({ ...source, destDir: cloneDir });
    } else {
      const gitEnv = { ...env, GIT_TERMINAL_PROMPT: '0' };
      try {
        const layout = resolveForgeDataLayout({ home, env });
        const settings = readJsonSafe(join(layout.pluginDataDir, 'settings.json'), {}) || {};
        if (settings.proxyEnabled && settings.proxyUrl && !gitEnv.HTTPS_PROXY && !gitEnv.https_proxy) {
          gitEnv.HTTPS_PROXY = settings.proxyUrl;
          gitEnv.HTTP_PROXY = settings.proxyUrl;
        }
      } catch {}
      const cloneRes = await runGitClone(source.cloneUrl, cloneDir, { branch: source.branch, env: gitEnv });
      if (!cloneRes.ok) {
        throw new Error(cloneRes.stderr || cloneRes.errorMessage || 'GitHub 仓库拉取失败，请检查链接或网络代理设置');
      }
    }

    let sourceDir = cloneDir;
    if (source.subdir) {
      sourceDir = resolve(cloneDir, source.subdir);
      if (!isInsideDir(sourceDir, cloneDir) || !existsSync(sourceDir)) {
        throw new Error(`仓库中未找到指定子目录: ${source.subdir}`);
      }
    } else if (!existsSync(join(cloneDir, 'SKILL.md'))) {
      const skillsSub = join(cloneDir, 'skills');
      let autoMatch = '';
      if (existsSync(skillsSub)) {
        const cands = readdirSync(skillsSub, { withFileTypes: true })
          .filter(d => d.isDirectory() && existsSync(join(skillsSub, d.name, 'SKILL.md')))
          .map(d => join(skillsSub, d.name));
        if (cands.length === 1) autoMatch = cands[0];
        else if (cands.length > 1) {
          const names = cands.slice(0, 6).map(p => basename(p)).join(', ');
          throw new Error(`该仓库包含多个技能（${names}），请复制具体技能目录的 GitHub /tree/... 链接再安装`);
        }
      }
      if (autoMatch) sourceDir = autoMatch;
    }

    const skillMdPath = join(sourceDir, 'SKILL.md');
    if (!existsSync(skillMdPath)) {
      throw new Error('目标目录缺少 SKILL.md，不是合法的 Antigravity Skill');
    }

    const rawMd = readFileSync(skillMdPath, 'utf8');
    const parsedMeta = parseSkillFrontmatter(rawMd);
    const fallbackName = sourceDir !== cloneDir ? basename(sourceDir) : source.repo;
    const dirName = sanitizeSkillDirName(parsedMeta.name || fallbackName, fallbackName);
    const skillName = parsedMeta.name || dirName;

    const audit = auditSkillDirectory(sourceDir);
    if (audit.level === 'danger' && !forceDanger) {
      return {
        ok: false,
        blockedByAudit: true,
        skillName,
        dirName,
        scope,
        source,
        audit
      };
    }

    const destDir = join(targetRoot, dirName);
    if (!isInsideDir(destDir, targetRoot) || normPathKey(destDir) === normPathKey(targetRoot)) {
      throw new Error('目标安装目录越界，已拒绝');
    }
    if (matchProtectedPath(destDir, { home })) {
      throw new Error('目标命中受保护宿主机路径，已由安全护栏拦截');
    }

    if (existsSync(destDir)) {
      if (!overwrite) {
        throw new Error(`已存在同名技能 "${dirName}"，如需覆盖安装请勾选或确认覆盖`);
      }
      rmSync(destDir, { recursive: true, force: true });
    }

    mkdirSync(targetRoot, { recursive: true });
    cpSync(sourceDir, destDir, {
      recursive: true,
      filter: src => basename(src) !== '.git'
    });

    return {
      ok: true,
      blockedByAudit: false,
      skillName,
      dirName,
      scope,
      installedPath: destDir,
      fileUri: safePathToFileUri(destDir),
      source,
      audit
    };
  } finally {
    try { rmSync(stageRoot, { recursive: true, force: true }); } catch {}
  }
}
