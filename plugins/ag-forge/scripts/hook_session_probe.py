"""SessionStart probe for ag-forge: silent {} when healthy, <=50 tok on actionable issues."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path


def get_tools_root() -> Path:
    raw = os.environ.get("AG_TOOLS_ROOT", "").strip()
    return Path(raw if raw else r"C:\Tools")


def load_json_silent(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def main() -> int:
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
        if not isinstance(payload, dict):
            payload = {}
    except Exception:
        payload = {}

    sidecar_base = Path.home() / ".gemini" / "antigravity" / "sidecar_data"
    for settings_path in (
        sidecar_base / "ag-forge" / "forge-panel" / "data" / "settings.json",
        sidecar_base / "forge-panel" / "data" / "settings.json",
    ):
        panel_cfg = load_json_silent(settings_path)
        if panel_cfg and panel_cfg.get("sessionProbeEnabled") is False:
            print("{}")
            return 0

    notices: list[str] = []
    local_app = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
    maint_dir = local_app / "Antigravity-maintenance"
    tools_root = get_tools_root()

    state = load_json_silent(maint_dir / "state.json")
    if state and state.get("waitingHash"):
        notices.append("waitingHash pending (.bat [2] or restart client)")

    toolchain = load_json_silent(maint_dir / "toolchain-status.json")
    if maint_dir.exists():
        cg_ok = (tools_root / "codegraph" / "current" / "node.exe").exists()
        gr_ok = (tools_root / "uv-tools" / "graphifyy" / "Scripts" / "graphify.exe").exists()
        if not (cg_ok and gr_ok):
            notices.append("toolchain incomplete (.bat [9])")
        elif toolchain and toolchain.get("agForge", {}).get("exists") and not toolchain.get("agForge", {}).get("strictValid"):
            notices.append("ag-forge validation stale (.bat [9])")

    if toolchain:
        pending_updates: list[str] = []
        for key, label in (
            ("forgeHub", "forgeHub"),
            ("contextViewer", "CV"),
            ("codegraph", "CG"),
            ("graphify", "Graphify"),
        ):
            comp = toolchain.get(key)
            if isinstance(comp, dict) and comp.get("updateAvailable"):
                ver = str(comp.get("latestVersion") or "").strip().lstrip("vV")
                pending_updates.append(f"{label} v{ver}" if ver else label)
        if pending_updates:
            notices.append(
                f"GitHub updates pending: {', '.join(pending_updates)} (.bat [1]/[6]/[9] to confirm)"
            )

    ws_candidates: list[Path] = []
    for p in payload.get("workspacePaths") or []:
        if isinstance(p, str) and p.strip():
            ws_candidates.append(Path(p.strip()))
    cwd_val = payload.get("cwd")
    if isinstance(cwd_val, str) and cwd_val.strip():
        ws_candidates.append(Path(cwd_val.strip()))

    if ws_candidates:
        root = ws_candidates[0]
        graph_file = root / "graphify-out" / "graph.json"
        if graph_file.exists():
            try:
                graph_mtime = graph_file.stat().st_mtime
                git_refs = [root / ".git" / "HEAD", root / ".git" / "index"]
                if any(g.exists() and g.stat().st_mtime > graph_mtime + 60 for g in git_refs):
                    notices.append("graphify-out stale (run graphify_cli.py update)")
            except Exception:
                pass

    if not notices:
        print("{}")
        return 0

    msg = "[ag-forge] " + " | ".join(notices[:3])
    print(json.dumps({"injectSteps": [{"systemMessage": {"systemMessage": msg}}]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
