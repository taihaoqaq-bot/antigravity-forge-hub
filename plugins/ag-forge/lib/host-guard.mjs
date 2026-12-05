/**
 * Zero-dependency pure-Node PreToolUse guardrail & shared protected-path core for AG Forge.
 * Eliminates Python cold-start latency and works even on Windows hosts without Python installed.
 */
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILE_WRITE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content'
]);

const KILL_HOST_RE = /\b(taskkill|stop-process|kill|tskill|closemainwindow)\b[\s\S]*\bantigravity(?:\.exe)?\b|\bantigravity(?:\.exe)?\b[\s\S]*\b(taskkill|stop-process|tskill|\.kill\s*\(|terminate\b|delete\b)|\bwmic\b[^;\r\n]*\bprocess\b[^;\r\n]*\bantigravity\b[^;\r\n]*\b(delete|terminate)\b/i;

const MAINTAIN_MUTATE_RE = /\bmaintain\.ps1\b[^;\r\n]*-(Once|ApplyOnly|Restore|ToggleAutoRestart|ToggleLocalizationMode|SyncProxy|UpdatePlugin|PluginOnly|SyncForge|SyncHub|AutoApproveUpdates)\b/i;

const PROTECTED_ANCHOR_RE = /(?:programs[/\\]+antigravity(?:\b|[/\\])|antigravity-maintenance(?:\b|[/\\])|antigravitycontextmeter[/\\]+modules\.json\b|\.gemini[/\\]+config[/\\]+(?:config|hooks)\.json\b|antigravity\u6c49\u5316\u7ef4\u62a4\.bat\b)/i;

const NULL_REDIR_RE = /(?:1|2)?>>?\s*(?:\$null|nul\b)|2>&1|1>&2/gi;

const MUTATION_VERB_RE = /(?:(?<![0-9])>{1,2}\s*[^\s&|]|\b(?:set-content|add-content|out-file|remove-item|move-item|copy-item|rename-item|new-item|clear-content)\b|\b(?:del|erase|rd|rmdir|ren|rename|move|copy|xcopy|robocopy|rm|mv|cp|touch|tee)\b|\bsed\s+-i\b|\b(?:writealltext|writeallbytes|writealllines|appendalltext)\b|write_text\s*\(|write_bytes\s*\(|unlink\s*\(|os\.(?:remove|replace|rename)\s*\(|open\([^)]*['"][wax+][^'"]*['"]|fs\.(?:writefile|appendfile|rm|unlink|rename|copyfile)\w*\s*\(|\basar\s+(?:pack|extract)\b)/i;

const ENCODED_PS_RE = /\b(?:powershell(?:\.exe)?|pwsh(?:\.exe)?)\b[^;\r\n]*\s-(?:e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand)\s+['"]?[A-Za-z0-9+/=]{16,}['"]?/i;

const INDIRECT_EXEC_RE = /\b(?:invoke-expression|iex|start-process|saps)\b/i;

const INDIRECT_KILL_HINT_RE = /\b(?:taskkill|stop-process|tskill|kill|terminate|antigravity(?:\.exe)?)\b/i;

const MAINTENANCE_BAT_NAME = 'Antigravity\u6c49\u5316\u7ef4\u62a4.bat';

function normPath(p) {
  const abs = resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

function realNormPath(p) {
  try {
    const rp = typeof realpathSync.native === 'function' ? realpathSync.native(p) : realpathSync(p);
    const clean = rp.replace(/[\\/]+$/, '');
    return process.platform === 'win32' ? clean.toLowerCase() : clean;
  } catch {
    return normPath(p);
  }
}

export function expandWinVars(raw, env = process.env, home = homedir()) {
  if (typeof raw !== 'string') return '';
  let out = raw.trim().replace(/^["']|["']$/g, '');
  if (!out) return '';
  out = out.replace(/%([A-Za-z_][A-Za-z0-9_()]*)%/g, (m, name) => {
    const val = env?.[name] ?? env?.[name.toUpperCase()];
    return typeof val === 'string' && val ? val : m;
  });
  out = out.replace(/\$env:([A-Za-z_][A-Za-z0-9_]*)/gi, (m, name) => {
    const val = env?.[name] ?? env?.[name.toUpperCase()];
    return typeof val === 'string' && val ? val : m;
  });
  if (out.startsWith('~')) {
    out = home + out.slice(1);
  }
  return out;
}

function resolveDesktopDirs(env = process.env, home = homedir()) {
  const dirs = [join(home, 'Desktop')];
  if (env?.OneDrive) dirs.push(join(env.OneDrive, 'Desktop'));
  if (env?.OneDriveCommercial) dirs.push(join(env.OneDriveCommercial, 'Desktop'));
  return [...new Set(dirs)];
}

export function protectedTargets(env = process.env, home = homedir()) {
  const localApp = env?.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const prefixDirs = [
    join(localApp, 'Programs', 'antigravity'),
    join(localApp, 'Antigravity-maintenance')
  ];
  const exactFiles = [
    join(localApp, 'AntigravityContextMeter', 'modules.json'),
    join(home, '.gemini', 'config', 'config.json'),
    join(home, '.gemini', 'config', 'hooks.json'),
    ...resolveDesktopDirs(env, home).map(d => join(d, MAINTENANCE_BAT_NAME))
  ];
  const normPrefixes = [...new Set(prefixDirs.flatMap(d => [normPath(d), realNormPath(d)]))];
  const normFiles = [...new Set(exactFiles.flatMap(f => [normPath(f), realNormPath(f)]))];
  return { normPrefixes, normFiles };
}

export function matchProtectedPath(candidate, { env = process.env, home = homedir() } = {}) {
  if (!candidate || typeof candidate !== 'string') return null;
  const expanded = expandWinVars(candidate, env, home);
  if (!expanded) return null;
  const { normPrefixes, normFiles } = protectedTargets(env, home);
  const cands = [...new Set([normPath(expanded), realNormPath(expanded)])];
  for (const c of cands) {
    for (const pf of normFiles) {
      if (c === pf) return `Protected host file (${pf})`;
    }
    for (const pd of normPrefixes) {
      if (c === pd || c.startsWith(pd + sep)) {
        return `Protected host directory (${pd})`;
      }
    }
  }
  return null;
}

export function inspectFileTool(args, ctx) {
  for (const key of ['Path', 'TargetFile', 'path', 'filePath', 'target_file']) {
    const val = args?.[key];
    if (typeof val === 'string') {
      const hit = matchProtectedPath(val, ctx);
      if (hit) {
        return `${hit} is managed out-of-session. Use Desktop ${MAINTENANCE_BAT_NAME} or Antigravity UI instead.`;
      }
    }
  }
  return null;
}

export function inspectCommand(args) {
  const cmd = args?.CommandLine || args?.command || '';
  if (typeof cmd !== 'string' || !cmd.trim()) return null;
  if (KILL_HOST_RE.test(cmd)) {
    return 'Session guardrail: never kill or restart Antigravity.exe from an agent session. Ask the user to exit and reopen.';
  }
  if (MAINTAIN_MUTATE_RE.test(cmd)) {
    return `Session guardrail: do not run mutating maintain.ps1 switches inside an agent session. Instruct the user to run ${MAINTENANCE_BAT_NAME}.`;
  }
  if (ENCODED_PS_RE.test(cmd)) {
    return 'Session guardrail: blocked obfuscated PowerShell -EncodedCommand execution. Run readable commands directly.';
  }
  const cleaned = cmd.replace(NULL_REDIR_RE, ' ');
  if (PROTECTED_ANCHOR_RE.test(cleaned) && (MUTATION_VERB_RE.test(cleaned) || INDIRECT_EXEC_RE.test(cleaned))) {
    return `Session guardrail: blocked mutating or indirect command targeting protected Antigravity host/config/maintenance files. Use ag-host-bridge (read-only) or Desktop ${MAINTENANCE_BAT_NAME}.`;
  }
  if (INDIRECT_EXEC_RE.test(cleaned) && /\bantigravity(?:\.exe)?\b/i.test(cleaned) && INDIRECT_KILL_HINT_RE.test(cleaned)) {
    return 'Session guardrail: blocked indirect process command targeting Antigravity.exe.';
  }
  return null;
}

export function inspectFastApplyEdits(args, ctx) {
  const baseDir = typeof args?.cwd === 'string' && args.cwd.trim()
    ? expandWinVars(args.cwd, ctx?.env, ctx?.home)
    : '';
  let rawEdits = args?.edits;
  if (typeof rawEdits === 'string' && rawEdits.trim()) {
    try { rawEdits = JSON.parse(rawEdits); } catch { rawEdits = []; }
  }
  if (Array.isArray(rawEdits)) {
    for (const item of rawEdits) {
      if (!item || typeof item !== 'object') continue;
      const p = item.path;
      if (typeof p !== 'string' || !p.trim()) continue;
      let candidate = expandWinVars(p, ctx?.env, ctx?.home);
      if (baseDir && !isAbsolute(candidate)) {
        candidate = join(baseDir, candidate);
      }
      const hit = matchProtectedPath(candidate, ctx);
      if (hit) {
        return `${hit} is managed out-of-session. Blocked batched edit via ag-forge_fast apply_edits.`;
      }
    }
  }
  if (typeof args?.verify === 'string' && args.verify.trim()) {
    return inspectCommand({ CommandLine: args.verify });
  }
  return null;
}

export function inspectFastRunChecks(args) {
  let rawCmds = args?.commands;
  if (typeof rawCmds === 'string' && rawCmds.trim()) {
    try { rawCmds = JSON.parse(rawCmds); } catch { rawCmds = []; }
  }
  if (Array.isArray(rawCmds)) {
    for (const item of rawCmds) {
      const cmdStr = typeof item === 'string' ? item : (item && typeof item === 'object' ? item.command : '');
      if (typeof cmdStr === 'string' && cmdStr.trim()) {
        const reason = inspectCommand({ CommandLine: cmdStr });
        if (reason) return reason;
      }
    }
  }
  return null;
}

export function evaluateToolCall(payload, ctx = {}) {
  const toolCall = payload?.toolCall;
  if (!toolCall || typeof toolCall !== 'object') return { decision: 'allow' };
  const toolName = String(toolCall.name || '').trim();
  const args = toolCall.args;
  if (!args || typeof args !== 'object') return { decision: 'allow' };

  let reason = null;
  if (FILE_WRITE_TOOLS.has(toolName)) {
    reason = inspectFileTool(args, ctx);
  } else if (toolName === 'run_command') {
    reason = inspectCommand(args);
  } else if (toolName === 'apply_edits' || toolName === 'mcp_ag-forge_fast_apply_edits' || toolName.endsWith('_apply_edits')) {
    reason = inspectFastApplyEdits(args, ctx);
  } else if (toolName === 'run_checks' || toolName === 'mcp_ag-forge_fast_run_checks' || toolName.endsWith('_run_checks')) {
    reason = inspectFastRunChecks(args);
  } else if (toolName === 'call_mcp_tool') {
    const innerTool = String(args.ToolName || args.toolName || '').trim();
    let innerArgs = args.Arguments ?? args.arguments ?? {};
    if (typeof innerArgs === 'string' && innerArgs.trim()) {
      try { innerArgs = JSON.parse(innerArgs); } catch { innerArgs = {}; }
    }
    if (innerArgs && typeof innerArgs === 'object') {
      if (innerTool === 'apply_edits' || innerTool.endsWith('_apply_edits')) {
        reason = inspectFastApplyEdits(innerArgs, ctx);
      } else if (innerTool === 'run_checks' || innerTool.endsWith('_run_checks')) {
        reason = inspectFastRunChecks(innerArgs);
      }
    }
  }
  return reason ? { decision: 'deny', reason } : { decision: 'allow' };
}

function readStdinJsonFast(timeoutMs = 1200) {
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

function isDirectEntry() {
  try {
    const selfPath = fileURLToPath(import.meta.url);
    const arg1 = process.argv[1];
    if (!arg1) return false;
    return realNormPath(selfPath) === realNormPath(arg1);
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  readStdinJsonFast()
    .then(raw => {
      const trimmed = String(raw || '').trim();
      if (!trimmed) {
        process.stdout.write('{"decision":"allow"}\n');
        return;
      }
      let payload = null;
      try { payload = JSON.parse(trimmed); } catch {}
      const verdict = payload && typeof payload === 'object' ? evaluateToolCall(payload) : { decision: 'allow' };
      process.stdout.write(`${JSON.stringify(verdict)}\n`);
    })
    .catch(() => {
      process.stdout.write('{"decision":"allow"}\n');
    });
}
