"""PreToolUse guardrail for ag-forge: prevents killing Antigravity.exe or mutating host files."""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any


FILE_WRITE_TOOLS = {
    "write_file",
    "edit_file",
    "write_to_file",
    "replace_file_content",
    "multi_replace_file_content",
}

KILL_HOST_RE = re.compile(
    r"(?is)\b(taskkill|stop-process|kill|tskill|closemainwindow)\b.*\bantigravity(?:\.exe)?\b"
    r"|\bantigravity(?:\.exe)?\b.*\b(taskkill|stop-process|tskill|\.kill\s*\(|terminate\b|delete\b)"
    r"|\bwmic\b[^;\r\n]*\bprocess\b[^;\r\n]*\bantigravity\b[^;\r\n]*\b(delete|terminate)\b"
)

MAINTAIN_MUTATE_RE = re.compile(
    r"(?is)\bmaintain\.ps1\b[^;\r\n]*-(Once|ApplyOnly|Restore|ToggleAutoRestart|ToggleLocalizationMode|SyncProxy|UpdatePlugin|PluginOnly|SyncForge|SyncHub|AutoApproveUpdates)\b"
)

PROTECTED_ANCHOR_RE = re.compile(
    r"(?is)(?:programs[/\\]+antigravity(?:\b|[/\\])"
    r"|antigravity-maintenance(?:\b|[/\\])"
    r"|antigravitycontextmeter[/\\]+modules\.json\b"
    r"|\.gemini[/\\]+config[/\\]+(?:config|hooks)\.json\b"
    r"|antigravity汉化维护\.bat\b)"
)

NULL_REDIR_RE = re.compile(r"(?is)(?:1|2)?>>?\s*(?:\$null|nul\b)|2>&1|1>&2")

MUTATION_VERB_RE = re.compile(
    r"(?is)(?:(?<![0-9])>{1,2}\s*[^\s&|]"
    r"|\b(?:set-content|add-content|out-file|remove-item|move-item|copy-item|rename-item|new-item|clear-content)\b"
    r"|\b(?:del|erase|rd|rmdir|ren|rename|move|copy|xcopy|robocopy|rm|mv|cp|touch|tee)\b"
    r"|\bsed\s+-i\b"
    r"|\b(?:writealltext|writeallbytes|writealllines|appendalltext)\b"
    r"|write_text\s*\(|write_bytes\s*\(|unlink\s*\(|os\.(?:remove|replace|rename)\s*\("
    r"|open\([^)]*['\"][wax+][^'\"]*['\"]"
    r"|fs\.(?:writefile|appendfile|rm|unlink|rename|copyfile)\w*\s*\("
    r"|\basar\s+(?:pack|extract)\b)"
)


def allow() -> int:
    print('{"decision": "allow"}')
    return 0


def deny(reason: str) -> int:
    print(json.dumps({"decision": "deny", "reason": reason}, ensure_ascii=False))
    return 0


def expand_win_vars(raw: str) -> str:
    expanded = os.path.expandvars(raw.strip().strip('"').strip("'"))
    if expanded.startswith("~"):
        expanded = str(Path.home()) + expanded[1:]

    def _repl(match: re.Match[str]) -> str:
        val = os.environ.get(match.group(1).upper()) or os.environ.get(match.group(1))
        return val if val else match.group(0)

    return re.sub(r"\$env:([A-Za-z_][A-Za-z0-9_]*)", _repl, expanded, flags=re.I)


def resolve_desktop_dirs() -> list[Path]:
    dirs: list[Path] = [Path.home() / "Desktop"]
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
        ) as key:
            val, _ = winreg.QueryValueEx(key, "Desktop")
            if isinstance(val, str) and val.strip():
                dirs.append(Path(os.path.expandvars(val.strip())))
    except Exception:
        pass
    return dirs


def protected_targets() -> tuple[list[str], list[str]]:
    local_app = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
    home = Path.home()

    prefix_dirs = [
        local_app / "Programs" / "antigravity",
        local_app / "Antigravity-maintenance",
    ]
    exact_files = [
        local_app / "AntigravityContextMeter" / "modules.json",
        home / ".gemini" / "config" / "config.json",
        home / ".gemini" / "config" / "hooks.json",
        *[d / "Antigravity汉化维护.bat" for d in resolve_desktop_dirs()],
    ]

    norm_prefixes: list[str] = []
    for d in prefix_dirs:
        norm_prefixes.append(os.path.normcase(os.path.abspath(str(d))).rstrip("\\/"))
        norm_prefixes.append(os.path.normcase(os.path.realpath(str(d))).rstrip("\\/"))

    norm_files: list[str] = []
    for f in exact_files:
        norm_files.append(os.path.normcase(os.path.abspath(str(f))))
        norm_files.append(os.path.normcase(os.path.realpath(str(f))))

    return list(dict.fromkeys(norm_prefixes)), list(dict.fromkeys(norm_files))


def match_protected_path(candidate: str) -> str | None:
    if not candidate or not isinstance(candidate, str):
        return None
    expanded = expand_win_vars(candidate)
    if not expanded:
        return None

    norm_prefixes, norm_files = protected_targets()
    cands = [
        os.path.normcase(os.path.abspath(expanded)).rstrip("\\/"),
        os.path.normcase(os.path.realpath(expanded)).rstrip("\\/"),
    ]
    for c in cands:
        for pf in norm_files:
            if c == pf:
                return f"Protected host file ({pf})"
        for pd in norm_prefixes:
            if c == pd or c.startswith(pd + os.sep):
                return f"Protected host directory ({pd})"
    return None


def inspect_file_tool(args: dict[str, Any]) -> str | None:
    for key in ("Path", "TargetFile", "path", "filePath", "target_file"):
        val = args.get(key)
        if isinstance(val, str):
            hit = match_protected_path(val)
            if hit:
                return f"{hit} is managed out-of-session. Use Desktop Antigravity汉化维护.bat or Antigravity UI instead."
    return None


def inspect_command(args: dict[str, Any]) -> str | None:
    cmd = args.get("CommandLine") or args.get("command") or ""
    if not isinstance(cmd, str) or not cmd.strip():
        return None

    if KILL_HOST_RE.search(cmd):
        return "Session guardrail: never kill or restart Antigravity.exe from an agent session. Ask the user to exit and reopen."

    if MAINTAIN_MUTATE_RE.search(cmd):
        return "Session guardrail: do not run mutating maintain.ps1 switches inside an agent session. Instruct the user to run Antigravity汉化维护.bat."

    cleaned = NULL_REDIR_RE.sub(" ", cmd)
    if PROTECTED_ANCHOR_RE.search(cleaned) and MUTATION_VERB_RE.search(cleaned):
        return "Session guardrail: blocked mutating command targeting protected Antigravity host/config/maintenance files. Use ag-host-bridge (read-only) or Desktop Antigravity汉化维护.bat."

    return None


def inspect_fast_apply_edits(args: dict[str, Any]) -> str | None:
    cwd_raw = args.get("cwd")
    base_dir = expand_win_vars(cwd_raw) if isinstance(cwd_raw, str) and cwd_raw.strip() else ""

    raw_edits = args.get("edits")
    if isinstance(raw_edits, str) and raw_edits.strip():
        try:
            raw_edits = json.loads(raw_edits)
        except Exception:
            raw_edits = []

    if isinstance(raw_edits, list):
        for item in raw_edits:
            if not isinstance(item, dict):
                continue
            p = item.get("path")
            if not isinstance(p, str) or not p.strip():
                continue
            candidate = expand_win_vars(p)
            if base_dir and not os.path.isabs(candidate):
                candidate = os.path.join(base_dir, candidate)
            hit = match_protected_path(candidate)
            if hit:
                return f"{hit} is managed out-of-session. Blocked batched edit via ag-forge_fast apply_edits."

    verify_cmd = args.get("verify")
    if isinstance(verify_cmd, str) and verify_cmd.strip():
        return inspect_command({"CommandLine": verify_cmd})
    return None


def inspect_fast_run_checks(args: dict[str, Any]) -> str | None:
    raw_cmds = args.get("commands")
    if isinstance(raw_cmds, str) and raw_cmds.strip():
        try:
            raw_cmds = json.loads(raw_cmds)
        except Exception:
            raw_cmds = []
    if isinstance(raw_cmds, list):
        for item in raw_cmds:
            cmd_str = item if isinstance(item, str) else (item.get("command") if isinstance(item, dict) else "")
            if isinstance(cmd_str, str) and cmd_str.strip():
                reason = inspect_command({"CommandLine": cmd_str})
                if reason:
                    return reason
    return None


def main() -> int:
    try:
        raw = sys.stdin.read()
        if not raw.strip():
            return allow()
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            return allow()
    except Exception:
        return allow()

    tool_call = payload.get("toolCall") or {}
    if not isinstance(tool_call, dict):
        return allow()

    tool_name = str(tool_call.get("name") or "").strip()
    args = tool_call.get("args") or {}
    if not isinstance(args, dict):
        return allow()

    if tool_name in FILE_WRITE_TOOLS:
        reason = inspect_file_tool(args)
        if reason:
            return deny(reason)
    elif tool_name == "run_command":
        reason = inspect_command(args)
        if reason:
            return deny(reason)
    elif tool_name in ("apply_edits", "mcp_ag-forge_fast_apply_edits") or tool_name.endswith("_apply_edits"):
        reason = inspect_fast_apply_edits(args)
        if reason:
            return deny(reason)
    elif tool_name in ("run_checks", "mcp_ag-forge_fast_run_checks") or tool_name.endswith("_run_checks"):
        reason = inspect_fast_run_checks(args)
        if reason:
            return deny(reason)
    elif tool_name == "call_mcp_tool":
        inner_tool = str(args.get("ToolName") or args.get("toolName") or "").strip()
        inner_args = args.get("Arguments") or args.get("arguments") or {}
        if isinstance(inner_args, str) and inner_args.strip():
            try:
                inner_args = json.loads(inner_args)
            except Exception:
                inner_args = {}
        if isinstance(inner_args, dict):
            if inner_tool == "apply_edits" or inner_tool.endswith("_apply_edits"):
                reason = inspect_fast_apply_edits(inner_args)
                if reason:
                    return deny(reason)
            elif inner_tool == "run_checks" or inner_tool.endswith("_run_checks"):
                reason = inspect_fast_run_checks(inner_args)
                if reason:
                    return deny(reason)

    return allow()


if __name__ == "__main__":
    sys.exit(main())
