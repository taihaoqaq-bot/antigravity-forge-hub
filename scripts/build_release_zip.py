"""Package plugins/ag-forge into a clean release zip and update marketplace.json SHA-256."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import tempfile
import zipfile
from pathlib import Path

EXCLUDED_DIRS = {"__pycache__", ".git", ".codegraph", "node_modules", "dist"}
EXCLUDED_SUFFIXES = (".pyc", ".pyo", ".bak")
EXCLUDED_FILES = {".DS_Store", "Thumbs.db"}


def should_exclude(rel_path: Path) -> bool:
    """Return True if a relative path inside the plugin directory should be skipped."""
    if any(part in EXCLUDED_DIRS for part in rel_path.parts):
        return True
    name = rel_path.name
    if name in EXCLUDED_FILES or name.endswith(EXCLUDED_SUFFIXES):
        return True
    return False


def collect_plugin_files(plugin_dir: Path) -> list[tuple[Path, str]]:
    """Collect sorted (absolute_path, posix_archive_name) pairs for plugins/ag-forge."""
    entries: list[tuple[Path, str]] = []
    for path in sorted(plugin_dir.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(plugin_dir)
        if should_exclude(rel):
            continue
        entries.append((path, rel.as_posix()))
    return entries


def build_zip(plugin_dir: Path, output_zip: Path) -> tuple[int, str]:
    """Create a deterministic zip archive with plugin.json at archive root and return (count, sha256)."""
    if not (plugin_dir / "plugin.json").is_file():
        raise FileNotFoundError(f"Missing plugin.json under {plugin_dir}")

    files = collect_plugin_files(plugin_dir)
    if not files:
        raise RuntimeError(f"No files found to package in {plugin_dir}")

    output_zip.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".ag-forge-", suffix=".zip.tmp", dir=str(output_zip.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)

    try:
        with zipfile.ZipFile(tmp_path, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
            for src_path, arcname in files:
                zi = zipfile.ZipInfo(filename=arcname, date_time=(2026, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o100644 << 16
                zf.writestr(zi, src_path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        os.replace(tmp_path, output_zip)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)

    digest = hashlib.sha256()
    with output_zip.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return len(files), digest.hexdigest()


def update_marketplace_sha256(marketplace_path: Path, plugin_name: str, sha256_hex: str, version: str) -> None:
    """Atomically update sha256 (and release asset url version) for the target plugin in marketplace.json."""
    data = json.loads(marketplace_path.read_text(encoding="utf-8"))
    plugins = data.get("plugins")
    if not isinstance(plugins, list) or not plugins:
        raise ValueError(f"Invalid or empty plugins array in {marketplace_path}")

    matched = False
    for entry in plugins:
        if isinstance(entry, dict) and entry.get("name") == plugin_name:
            entry["version"] = version
            src = entry.get("source")
            if not isinstance(src, dict):
                src = {"type": "archive"}
                entry["source"] = src
            src["type"] = "archive"
            src["url"] = (
                f"https://github.com/taihaoqaq-bot/antigravity-forge-hub/"
                f"releases/download/v{version}/ag-forge-v{version}.zip"
            )
            src["sha256"] = sha256_hex
            matched = True
            break

    if not matched:
        raise KeyError(f"Plugin {plugin_name!r} not found in {marketplace_path}")

    rendered = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(prefix=".marketplace-", suffix=".json.tmp", dir=str(marketplace_path.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        tmp_path.write_text(rendered, encoding="utf-8")
        os.replace(tmp_path, marketplace_path)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    plugin_dir = repo_root / "plugins" / "ag-forge"
    manifest = json.loads((plugin_dir / "plugin.json").read_text(encoding="utf-8"))
    default_version = str(manifest.get("version") or "2.0.0").strip().lstrip("vV")

    parser = argparse.ArgumentParser(description="Package plugins/ag-forge release zip and sync marketplace.json.")
    parser.add_argument("--plugin-dir", type=Path, default=plugin_dir, help="Path to plugins/ag-forge directory.")
    parser.add_argument("--version", default=default_version, help="Semantic version without leading v.")
    parser.add_argument("--output", type=Path, default=None, help="Output zip path (default: dist/ag-forge-v<version>.zip).")
    parser.add_argument("--marketplace", type=Path, default=repo_root / "marketplace.json", help="Path to marketplace.json.")
    parser.add_argument("--no-update-marketplace", action="store_true", help="Skip updating marketplace.json.")
    args = parser.parse_args()

    version = str(args.version).strip().lstrip("vV")
    output_zip = args.output or (repo_root / "dist" / f"ag-forge-v{version}.zip")

    file_count, sha256_hex = build_zip(args.plugin_dir.resolve(), output_zip.resolve())
    if not args.no_update_marketplace:
        update_marketplace_sha256(args.marketplace.resolve(), "ag-forge", sha256_hex, version)

    print(json.dumps({
        "ok": True,
        "version": version,
        "output": str(output_zip),
        "files": file_count,
        "sha256": sha256_hex,
        "marketplaceUpdated": not args.no_update_marketplace,
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
