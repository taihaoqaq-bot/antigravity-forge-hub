import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  evaluateToolCall,
  expandWinVars,
  inspectCommand,
  inspectFastApplyEdits,
  inspectFastRunChecks,
  matchProtectedPath
} from '../plugins/ag-forge/lib/host-guard.mjs';

const MOCK_HOME = process.platform === 'win32' ? 'C:\\Users\\TestUser' : '/home/testuser';
const MOCK_LOCAL = process.platform === 'win32' ? 'C:\\Users\\TestUser\\AppData\\Local' : '/home/testuser/.local';
const MOCK_CTX = {
  home: MOCK_HOME,
  env: {
    USERPROFILE: MOCK_HOME,
    LOCALAPPDATA: MOCK_LOCAL,
    OneDrive: process.platform === 'win32' ? 'C:\\Users\\TestUser\\OneDrive' : ''
  }
};

test('expandWinVars resolves %VAR%, $env:VAR, and tilde paths', () => {
  assert.equal(expandWinVars('%LOCALAPPDATA%\\Antigravity-maintenance', MOCK_CTX.env, MOCK_HOME), `${MOCK_LOCAL}\\Antigravity-maintenance`);
  assert.equal(expandWinVars('$env:USERPROFILE\\.gemini\\config\\config.json', MOCK_CTX.env, MOCK_HOME), `${MOCK_HOME}\\.gemini\\config\\config.json`);
  assert.equal(expandWinVars('~/.gemini/config/hooks.json', MOCK_CTX.env, MOCK_HOME), `${MOCK_HOME}/.gemini/config/hooks.json`);
});

test('matchProtectedPath catches protected host directories and config files', () => {
  assert.ok(matchProtectedPath(join(MOCK_LOCAL, 'Programs', 'antigravity', 'resources', 'app.asar'), MOCK_CTX));
  assert.ok(matchProtectedPath(join(MOCK_LOCAL, 'Antigravity-maintenance', 'maintain.ps1'), MOCK_CTX));
  assert.ok(matchProtectedPath(join(MOCK_LOCAL, 'AntigravityContextMeter', 'modules.json'), MOCK_CTX));
  assert.ok(matchProtectedPath('~/.gemini/config/config.json', MOCK_CTX));
  assert.ok(matchProtectedPath('~/.gemini/config/hooks.json', MOCK_CTX));
  assert.ok(matchProtectedPath(join(MOCK_HOME, 'Desktop', 'Antigravity\u6c49\u5316\u7ef4\u62a4.bat'), MOCK_CTX));
  assert.equal(matchProtectedPath(join(MOCK_HOME, 'projects', 'demo', 'index.js'), MOCK_CTX), null);
});

test('inspectCommand blocks killing Antigravity, mutating maintain.ps1, and obfuscated PowerShell', () => {
  const killCmd = 'task' + 'kill /F /IM Anti' + 'gravity.exe';
  assert.ok(inspectCommand({ CommandLine: killCmd }));
  assert.ok(inspectCommand({ CommandLine: 'Stop-Process -Name Antigravity -Force' }));
  assert.ok(inspectCommand({ CommandLine: 'powershell -File maintain.ps1 -Once -Restore' }));
  assert.ok(inspectCommand({ CommandLine: 'echo bad > ~/.gemini/config/config.json' }));
  assert.ok(inspectCommand({ CommandLine: 'powershell.exe -enc SQBuAHYAbwBrAGUALQBFAHgAcAByAGUAcwBzAGkAbwBuAA==' }));
  assert.ok(inspectCommand({ CommandLine: 'Start-Process taskkill -ArgumentList "/IM Antigravity.exe"' }));
  assert.ok(inspectCommand({ CommandLine: 'iex (Get-Content C:\\Users\\TestUser\\AppData\\Local\\Antigravity-maintenance\\maintain.ps1)' }));

  // Legitimate read-only / normal dev commands must be allowed
  assert.equal(inspectCommand({ CommandLine: 'git status --short' }), null);
  assert.equal(inspectCommand({ CommandLine: 'py -X utf8 host_doctor.py 2>nul' }), null);
  assert.equal(inspectCommand({ CommandLine: 'node --test tests/*.test.mjs' }), null);
});

test('inspectFastApplyEdits and inspectFastRunChecks protect ag-forge_fast tools', () => {
  assert.ok(
    inspectFastApplyEdits(
      {
        cwd: join(MOCK_HOME, '.gemini', 'config'),
        edits: [{ path: 'config.json', hunks: [{ target: 'a', replacement: 'b' }] }]
      },
      MOCK_CTX
    )
  );
  assert.ok(
    inspectFastApplyEdits(
      {
        cwd: join(MOCK_HOME, '.gemini', 'config'),
        edits: JSON.stringify([{ path: 'hooks.json', create: '{}' }])
      },
      MOCK_CTX
    )
  );
  assert.ok(
    inspectFastApplyEdits(
      {
        cwd: join(MOCK_HOME, 'repo'),
        edits: [{ path: 'a.js', hunks: [{ target: '1', replacement: '2' }] }],
        verify: 'Stop-Process -Name Antigravity'
      },
      MOCK_CTX
    )
  );
  assert.equal(
    inspectFastApplyEdits(
      {
        cwd: join(MOCK_HOME, 'repo'),
        edits: [{ path: 'src/app.js', hunks: [{ target: '1', replacement: '2' }] }],
        verify: 'npm test'
      },
      MOCK_CTX
    ),
    null
  );

  assert.ok(inspectFastRunChecks({ commands: [{ name: 'bad', command: 'Stop-Process -Name Antigravity' }] }));
  assert.equal(inspectFastRunChecks({ commands: [{ name: 'ok', command: 'node --test' }] }), null);
});

test('evaluateToolCall handles direct, eager MCP, and call_mcp_tool wrappers', () => {
  const v1 = evaluateToolCall(
    { toolCall: { name: 'edit_file', args: { Path: '~/.gemini/config/config.json' } } },
    MOCK_CTX
  );
  assert.equal(v1.decision, 'deny');

  const v2 = evaluateToolCall(
    {
      toolCall: {
        name: 'call_mcp_tool',
        args: {
          ServerName: 'ag-forge_fast',
          ToolName: 'apply_edits',
          Arguments: { cwd: MOCK_HOME, edits: [{ path: '.gemini/config/hooks.json', create: '{}' }] }
        }
      }
    },
    MOCK_CTX
  );
  assert.equal(v2.decision, 'deny');

  const v3 = evaluateToolCall(
    { toolCall: { name: 'run_command', args: { CommandLine: 'git diff --stat' } } },
    MOCK_CTX
  );
  assert.equal(v3.decision, 'allow');
});
