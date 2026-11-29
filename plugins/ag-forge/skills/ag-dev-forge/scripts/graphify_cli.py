"""UTF-8 safe wrapper around <AG_TOOLS_ROOT>\\uv-tools\\graphifyy\\Scripts\\graphify.exe."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


def get_tools_root() -> Path:
    raw = os.environ.get("AG_TOOLS_ROOT", "").strip()
    return Path(raw if raw else r"C:\Tools")


TOOLS_ROOT = get_tools_root()
GRAPHIFY_EXE = TOOLS_ROOT / "uv-tools" / "graphifyy" / "Scripts" / "graphify.exe"
SITE_PACKAGES = TOOLS_ROOT / "uv-tools" / "graphifyy" / "Lib" / "site-packages"


def read_installed_version() -> str | None:
    if not SITE_PACKAGES.exists():
        return None
    for meta in SITE_PACKAGES.glob("graphifyy-*.dist-info/METADATA"):
        try:
            for line in meta.read_text(encoding="utf-8", errors="replace").splitlines():
                if line.startswith("Version:"):
                    return line.split(":", 1)[1].strip()
        except Exception:
            pass
    return None


def truncate_utf8(text: str, max_bytes: int) -> str:
    data = text.encode("utf-8", errors="replace")
    if max_bytes <= 0 or len(data) <= max_bytes:
        return text
    clipped = data[:max_bytes].decode("utf-8", errors="ignore")
    return clipped + f"\n\n[truncated output to {max_bytes} bytes; original {len(data)} bytes]"


def parse_wrapper_args(argv: list[str]) -> tuple[Path, int, list[str]]:
    cwd = Path.cwd()
    max_bytes = 8000
    passthrough: list[str] = []
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--":
            passthrough.extend(argv[i + 1 :])
            break
        if arg == "--cwd" and i + 1 < len(argv):
            cwd = Path(argv[i + 1])
            i += 2
            continue
        if arg.startswith("--cwd="):
            cwd = Path(arg.split("=", 1)[1])
            i += 1
            continue
        if arg == "--max-bytes" and i + 1 < len(argv):
            max_bytes = max(512, int(argv[i + 1]))
            i += 2
            continue
        if arg.startswith("--max-bytes="):
            max_bytes = max(512, int(arg.split("=", 1)[1]))
            i += 1
            continue
        passthrough.append(arg)
        i += 1
    return cwd, max_bytes, passthrough


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    cwd, max_bytes, args = parse_wrapper_args(sys.argv[1:])

    if not GRAPHIFY_EXE.exists():
        print(
            f"[ag-forge] Graphify not installed at {GRAPHIFY_EXE}. "
            "Run Desktop Antigravity汉化维护.bat option [9] (maintain.ps1 -SyncForge).",
            file=sys.stderr,
        )
        return 2

    if args in (["--version"], ["version"]):
        ver = read_installed_version() or "unknown"
        print(f"graphifyy {ver} ({GRAPHIFY_EXE})")
        return 0

    if not args:
        args = ["--help"]

    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"

    proc = subprocess.run(
        [str(GRAPHIFY_EXE), *args],
        cwd=str(cwd),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.stdout:
        print(truncate_utf8(proc.stdout.rstrip(), max_bytes))
    if proc.stderr:
        print(truncate_utf8(proc.stderr.rstrip(), max_bytes), file=sys.stderr)
    return proc.returncode


if __name__ == "__main__":
    sys.exit(main())
