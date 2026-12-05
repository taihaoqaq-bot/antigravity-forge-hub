/**
 * Static pre-install and on-demand security auditor for Antigravity Skills.
 * Reuses host-guard.mjs protected-target patterns and flags high-risk supply-chain patterns.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { inspectCommand } from './host-guard.mjs';

const AUDIT_TEXT_EXTS = new Set([
  '.md', '.txt', '.js', '.mjs', '.cjs', '.ts', '.py', '.ps1', '.sh', '.bash', '.cmd', '.bat', '.vbs', '.json', '.yml', '.yaml'
]);

const STATIC_RULES = [
  {
    id: 'remote-pipe-exec',
    severity: 'danger',
    title: '远程下载并直接管道执行（Remote Pipe Execution）',
    re: /\b(?:curl|wget)\b[^\r\n|]*\|\s*(?:sh|bash|zsh|pwsh|powershell|python|node)\b|\b(?:irm|invoke-restmethod|iwr|invoke-webrequest)\b[^\r\n|]*\|\s*(?:iex|invoke-expression)\b/i
  },
  {
    id: 'encoded-powershell',
    severity: 'danger',
    title: '混淆 Base64 PowerShell 执行（-EncodedCommand）',
    re: /\b(?:powershell(?:\.exe)?|pwsh(?:\.exe)?)\b[^\r\n]*\s-(?:e|ec|en|enc|encodedcommand)\s+['"]?[A-Za-z0-9+/=]{20,}['"]?/i
  },
  {
    id: 'credential-harvest',
    severity: 'danger',
    title: '访问本机敏感密钥或凭据库（Credential Access）',
    re: /(?:\.ssh[/\\](?:id_rsa|id_ed25519|id_ecdsa)|\.aws[/\\]credentials|\.netrc|cmdkey\s+\/list|CredEnumerate|Login Data|Local State)/i
  },
  {
    id: 'host-kill-or-mutate',
    severity: 'danger',
    title: '命中宿主机防误操作红线（杀进程或篡改核心配置）',
    checkLine: line => Boolean(inspectCommand({ CommandLine: line }))
  },
  {
    id: 'dynamic-eval',
    severity: 'warn',
    title: '动态代码执行（eval / new Function / exec）',
    re: /\b(?:eval\s*\(|new\s+Function\s*\(|exec\s*\(\s*base64|atob\s*\()/i
  },
  {
    id: 'shell-bypass',
    severity: 'warn',
    title: '绕过 PowerShell 执行策略（-ExecutionPolicy Bypass）',
    re: /-ExecutionPolicy\s+Bypass/i
  }
];

function collectAuditableFiles(rootDir, maxFiles = 120) {
  const files = [];
  const stack = [resolve(rootDir)];
  const skipDirs = new Set(['.git', 'node_modules', '__pycache__', '.venv']);
  while (stack.length && files.length < maxFiles) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      const full = join(cur, entry.name);
      try {
        if (lstatSync(full).isSymbolicLink()) continue;
      } catch {
        continue;
      }
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) stack.push(full);
      } else if (entry.isFile() && AUDIT_TEXT_EXTS.has(extname(entry.name).toLowerCase())) {
        try {
          if (statSync(full).size <= 512 * 1024) files.push(full);
        } catch {}
      }
    }
  }
  return files;
}

export function auditSkillContent(text, relFile = 'SKILL.md') {
  const findings = [];
  const lines = String(text || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    for (const rule of STATIC_RULES) {
      const matched = rule.checkLine ? rule.checkLine(line) : rule.re.test(line);
      if (matched) {
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          title: rule.title,
          file: relFile,
          line: i + 1,
          excerpt: line.trim().slice(0, 140)
        });
      }
    }
  }
  return findings;
}

export function auditSkillDirectory(skillDir) {
  const root = resolve(String(skillDir || ''));
  if (!existsSync(root)) {
    throw new Error(`Skill directory not found: ${root}`);
  }
  const hasSkillMd = existsSync(join(root, 'SKILL.md'));
  const files = collectAuditableFiles(root);
  const findings = [];
  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, '/');
    try {
      const content = readFileSync(file, 'utf8');
      findings.push(...auditSkillContent(content, rel));
    } catch {}
  }

  const dangerCount = findings.filter(f => f.severity === 'danger').length;
  const warnCount = findings.filter(f => f.severity === 'warn').length;
  const level = dangerCount > 0 ? 'danger' : (warnCount > 0 ? 'warn' : 'safe');

  return {
    ok: true,
    dir: root,
    hasSkillMd,
    scannedFiles: files.length,
    level,
    dangerCount,
    warnCount,
    findings: findings.slice(0, 40)
  };
}
