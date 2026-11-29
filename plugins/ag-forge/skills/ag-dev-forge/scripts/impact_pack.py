"""Assemble compact git diff + CodeGraph/Graphify impact + verification evidence pack."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path


def get_tools_root() -> Path:
    raw = os.environ.get("AG_TOOLS_ROOT", "").strip()
    return Path(raw if raw else r"C:\Tools")


TOOLS_ROOT = get_tools_root()
CG_NODE = TOOLS_ROOT / "codegraph" / "current" / "node.exe"
CG_CLI_JS = TOOLS_ROOT / "codegraph" / "current" / "lib" / "dist" / "bin" / "codegraph.js"
CG_FLAGS = [
    "--liftoff-only",
    "--disable-warning=ExperimentalWarning",
    "--max-semi-space-size=16",
]


def run_proc(
    cmd: list[str] | str,
    cwd: Path,
    stdin_text: str | None = None,
    shell: bool = False,
    timeout: int = 60,
    extra_env: dict[str, str] | None = None,
) -> tuple[int, str, str]:
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["CODEGRAPH_TELEMETRY"] = "0"
    if extra_env:
        env.update(extra_env)
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        input=stdin_text,
        shell=shell,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()


def codegraph_cmd(*args: str) -> list[str]:
    return [str(CG_NODE), *CG_FLAGS, str(CG_CLI_JS), *args]


def collect_git_changes(repo: Path) -> tuple[bool, str, str, list[str]]:
    if not (repo / ".git").exists():
        return False, "", "", []
    rc_st, st_out, _ = run_proc(["git", "status", "--short"], repo)
    rc_df, df_out, _ = run_proc(["git", "diff", "--stat", "HEAD"], repo)
    rc_nm, nm_out, _ = run_proc(["git", "diff", "--name-only", "HEAD"], repo)
    if rc_nm != 0:
        rc_df, df_out, _ = run_proc(["git", "diff", "--stat"], repo)
        rc_nm, nm_out, _ = run_proc(["git", "diff", "--name-only"], repo)
    files = [line.strip() for line in nm_out.splitlines() if line.strip()]
    if not files and st_out:
        for line in st_out.splitlines():
            if len(line) > 3:
                files.append(line[3:].strip())
    return True, st_out if rc_st == 0 else "", df_out if rc_df == 0 else "", files


def trim_tail(text: str, max_chars: int) -> str:
    if len(text) <= max_chars:
        return text
    return f"[...trimmed {len(text) - max_chars} chars...]\n" + text[-max_chars:]


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    parser = argparse.ArgumentParser(description="Build AG Forge review & verification impact pack")
    parser.add_argument("--repo", default=".", help="Target repository path")
    parser.add_argument("--verify", action="store_true", help="Execute tests and cycle checks")
    parser.add_argument("--test-cmd", default="", help="Targeted verification command")
    parser.add_argument("--out", default="", help="Optional path to save Markdown report")
    parser.add_argument("--max-test-chars", type=int, default=4000, help="Max test output chars")
    args = parser.parse_args()

    repo = Path(args.repo).resolve()
    has_git, status_out, diff_stat, changed_files = collect_git_changes(repo)

    lines: list[str] = [
        f"# AG Forge Impact & Verification Pack (`{repo}`)",
        "",
        "## 1. Changed Files & Diff Stat",
    ]
    if not has_git:
        lines.append("- Not a Git repository (`git status` skipped).")
    else:
        lines.append(f"- **Changed files ({len(changed_files)})**: " + (", ".join(f"`{f}`" for f in changed_files[:25]) or "none"))
        if status_out:
            lines.extend(["", "```text", trim_tail(status_out, 1800), "```"])
        if diff_stat:
            lines.extend(["", "```text", trim_tail(diff_stat, 1800), "```"])

    lines.extend(["", "## 2. Knowledge Graph Signals"])
    cg_ready = CG_NODE.exists() and CG_CLI_JS.exists()
    has_cg_index = (repo / ".codegraph").exists()
    cycle_exit = 0

    if has_cg_index and cg_ready:
        if changed_files:
            rc_aff, aff_out, aff_err = run_proc(
                codegraph_cmd("affected", "--stdin", "--quiet"),
                repo,
                stdin_text="\n".join(changed_files) + "\n",
            )
            lines.append(f"- **CodeGraph affected tests** (exit {rc_aff}):")
            lines.append("```text\n" + (aff_out or aff_err or "(none)") + "\n```")
        rc_cyc, cyc_out, cyc_err = run_proc(codegraph_cmd("cycles", "--json", "."), repo)
        cycle_exit = rc_cyc
        lines.append(f"- **CodeGraph circular imports** (`cycles` exit {rc_cyc}):")
        lines.append("```text\n" + trim_tail(cyc_out or cyc_err or "[]", 1500) + "\n```")
    elif has_cg_index:
        lines.append(f"- `.codegraph/` exists, but `{CG_NODE}` is missing (run `.bat` option [9]).")
    else:
        lines.append("- CodeGraph: no `.codegraph/` index in this workspace (optional: `codegraph init`).")

    gr_json = repo / "graphify-out" / "graph.json"
    if gr_json.exists():
        gr_mtime = gr_json.stat().st_mtime
        stale = any(
            g.exists() and g.stat().st_mtime > gr_mtime + 60
            for g in (repo / ".git" / "HEAD", repo / ".git" / "index")
        )
        lines.append(f"- **Graphify**: `graphify-out/graph.json` present (stale=`{stale}`).")
    else:
        lines.append("- Graphify: no `graphify-out/graph.json` in this workspace.")

    verify_exit = 0
    if args.verify:
        lines.extend(["", "## 3. Verification Execution"])
        if args.test_cmd.strip():
            rc_t, t_out, t_err = run_proc(args.test_cmd.strip(), repo, shell=True, timeout=180)
            verify_exit = rc_t
            combined = "\n".join(x for x in (t_out, t_err) if x)
            lines.append(f"- **Command**: `{args.test_cmd.strip()}` -> exit `{rc_t}`")
            if combined:
                lines.extend(["```text", trim_tail(combined, args.max_test_chars), "```"])
        else:
            py_tests = [f for f in changed_files if f.endswith(".py") and ("test_" in Path(f).name or "_test" in Path(f).name)]
            if py_tests:
                rc_t, t_out, t_err = run_proc(["py", "-X", "utf8", "-m", "pytest", *py_tests], repo, timeout=180)
                if rc_t != 0 and "No module named pytest" in t_err:
                    rc_t, t_out, t_err = run_proc(["py", "-X", "utf8", "-m", "unittest", *py_tests], repo, timeout=180)
                verify_exit = rc_t
                combined = "\n".join(x for x in (t_out, t_err) if x)
                lines.append(f"- **Auto Python tests**: `{py_tests}` -> exit `{rc_t}`")
                if combined:
                    lines.extend(["```text", trim_tail(combined, args.max_test_chars), "```"])
            else:
                lines.append("- No `--test-cmd` provided and no auto-detected test files in diff (only cycle check ran).")

    report = "\n".join(lines).rstrip() + "\n"
    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(report, encoding="utf-8")
    print(report, end="")

    if args.verify and (verify_exit != 0 or cycle_exit != 0):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
