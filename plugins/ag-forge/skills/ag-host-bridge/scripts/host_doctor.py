"""Read-only diagnostics for Windows Antigravity host maintenance & ag-forge."""

from __future__ import annotations

import argparse
import json
import os
import re
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any


def get_tools_root() -> Path:
    raw = os.environ.get("AG_TOOLS_ROOT", "").strip()
    return Path(raw if raw else r"C:\Tools")


def read_json(path: Path) -> tuple[dict[str, Any] | None, str | None]:
    if not path.exists():
        return None, f"missing: {path}"
    try:
        text = path.read_text(encoding="utf-8-sig")
        data = json.loads(text)
        if not isinstance(data, dict):
            return None, f"not a JSON object: {path}"
        return data, None
    except Exception as exc:
        return None, f"parse error ({path.name}): {exc}"


def check_tcp(host: str, port: int, timeout: float = 1.5) -> tuple[bool, str | None]:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True, None
    except Exception as exc:
        return False, str(exc)


def parse_proxy_host_port(proxy_url: str | None) -> tuple[str | None, int | None]:
    if not proxy_url or not proxy_url.strip():
        return None, None
    cleaned = proxy_url.strip()
    if "://" in cleaned:
        cleaned = cleaned.split("://", 1)[1]
    cleaned = cleaned.split("/", 1)[0]
    if ":" in cleaned:
        host, port_str = cleaned.rsplit(":", 1)
        try:
            return (host.strip() or None), int(port_str)
        except ValueError:
            return (host.strip() or None), None
    return (cleaned.strip() or None), None


def resolve_fallback_proxy() -> str | None:
    for var in ("AG_PROXY_URL", "HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"):
        val = os.environ.get(var, "").strip()
        if val:
            return val
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
        ) as key:
            enabled, _ = winreg.QueryValueEx(key, "ProxyEnable")
            server, _ = winreg.QueryValueEx(key, "ProxyServer")
            if int(enabled) == 1 and isinstance(server, str) and server.strip():
                raw = server.strip()
                if "=" in raw:
                    for part in raw.split(";"):
                        if part.lower().startswith(("https=", "http=")):
                            raw = part.split("=", 1)[1].strip()
                            break
                if raw and "://" not in raw:
                    raw = "http://" + raw
                return raw
    except Exception:
        pass
    return None


def read_log_warnings(log_path: Path, max_lines: int = 5) -> list[str]:
    if not log_path.exists():
        return []
    try:
        size = log_path.stat().st_size
        with log_path.open("rb") as fh:
            if size > 65536:
                fh.seek(size - 65536)
                fh.readline()
            tail = fh.read().decode("utf-8", errors="replace")
        hits = [
            line.strip()
            for line in tail.splitlines()
            if "[WARN]" in line or "[ERROR]" in line
        ]
        return hits[-max_lines:]
    except Exception as exc:
        return [f"log read error: {exc}"]


def _has_non_ascii(value: str | Path | None) -> bool:
    return any(ord(ch) > 127 for ch in str(value or ""))


def _parse_node_version(raw: str) -> str | None:
    m = re.search(r"v?(\d+\.\d+\.\d+)", str(raw or ""))
    if not m:
        return None
    return "v" + m.group(1)


def _version_at_least(ver: str | None, min_major: int = 22, min_minor: int = 13) -> bool:
    if not ver:
        return False
    m = re.match(r"^v?(\d+)\.(\d+)", ver.strip())
    if not m:
        return False
    maj, minor = int(m.group(1)), int(m.group(2))
    return maj > min_major or (maj == min_major and minor >= min_minor)


def check_agy_node_runtime(app_data: Path, user_home: Path) -> dict[str, Any]:
    if sys.platform != "win32":
        return {
            "present": False,
            "nonAsciiProfile": False,
            "exeExists": False,
            "cmdExists": False,
            "activeRunner": None,
            "version": None,
            "healthy": None,
            "electronRunAsNodeBug": False,
            "error": None,
        }

    bin_dir = app_data / "Antigravity" / "bin"
    exe_path = bin_dir / "agy-node.exe"
    cmd_path = bin_dir / "agy-node.cmd"
    exe_exists = exe_path.exists()
    cmd_exists = cmd_path.exists()
    non_ascii = _has_non_ascii(user_home) or _has_non_ascii(app_data)
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

    if not exe_exists and not cmd_exists:
        return {
            "present": False,
            "nonAsciiProfile": non_ascii,
            "exeExists": False,
            "cmdExists": False,
            "activeRunner": None,
            "version": None,
            "healthy": None,
            "electronRunAsNodeBug": False,
            "error": None,
        }

    if exe_exists:
        try:
            proc = subprocess.run(
                [str(exe_path), "-v"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=creationflags,
                timeout=5,
                check=False,
            )
            combined = f"{proc.stdout or ''}\n{proc.stderr or ''}".strip()
            ver = _parse_node_version(combined)
            ok = proc.returncode == 0 and _version_at_least(ver)
            return {
                "present": True,
                "nonAsciiProfile": non_ascii,
                "exeExists": True,
                "cmdExists": cmd_exists,
                "activeRunner": "agy-node.exe",
                "version": ver,
                "healthy": ok,
                "electronRunAsNodeBug": False,
                "error": None if ok else (combined[:200] or f"exit={proc.returncode}"),
            }
        except Exception as exc:
            return {
                "present": True,
                "nonAsciiProfile": non_ascii,
                "exeExists": True,
                "cmdExists": cmd_exists,
                "activeRunner": "agy-node.exe",
                "version": None,
                "healthy": False,
                "electronRunAsNodeBug": False,
                "error": str(exc)[:200],
            }

    cmd_str = str(cmd_path)
    if '"' in cmd_str or "\r" in cmd_str or "\n" in cmd_str:
        return {
            "present": True,
            "nonAsciiProfile": non_ascii,
            "exeExists": False,
            "cmdExists": True,
            "activeRunner": "agy-node.cmd",
            "version": None,
            "healthy": False,
            "electronRunAsNodeBug": False,
            "error": "invalid characters in agy-node.cmd path",
        }

    try:
        proc = subprocess.run(
            f'cmd.exe /d /s /c ""{cmd_str}" -v"',
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=creationflags,
            timeout=5,
            check=False,
        )
        combined = f"{proc.stdout or ''}\n{proc.stderr or ''}".strip()
        electron_bug = "ELECTRON_RUN_AS_NODE" in combined
        ver = _parse_node_version(combined)
        ok = proc.returncode == 0 and _version_at_least(ver) and not electron_bug and not non_ascii
        err = None
        if not ok:
            if electron_bug:
                err = "ELECTRON_RUN_AS_NODE batch parse failure in agy-node.cmd"
            elif non_ascii:
                err = "non-ASCII user path without agy-node.exe shim"
            elif ver is not None and not _version_at_least(ver):
                err = f"unsupported Node version in agy-node.cmd: {ver}"
            else:
                err = combined[:200] or f"exit={proc.returncode}"
        return {
            "present": True,
            "nonAsciiProfile": non_ascii,
            "exeExists": False,
            "cmdExists": True,
            "activeRunner": "agy-node.cmd",
            "version": ver,
            "healthy": ok,
            "electronRunAsNodeBug": electron_bug,
            "error": err,
        }
    except Exception as exc:
        return {
            "present": True,
            "nonAsciiProfile": non_ascii,
            "exeExists": False,
            "cmdExists": True,
            "activeRunner": "agy-node.cmd",
            "version": None,
            "healthy": False,
            "electronRunAsNodeBug": False,
            "error": str(exc)[:200],
        }


def collect_report() -> dict[str, Any]:
    local_app = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
    app_data = Path(os.environ.get("APPDATA", Path.home() / "AppData/Roaming"))
    user_home = Path.home()
    tools_root = get_tools_root()

    maint_dir = local_app / "Antigravity-maintenance"
    cv_dir = local_app / "AntigravityContextMeter"
    app_dir = local_app / "Programs" / "antigravity"
    gemini_cfg = user_home / ".gemini" / "config"

    state, state_err = read_json(maint_dir / "state.json")
    settings, settings_err = read_json(maint_dir / "settings.json")
    modules, modules_err = read_json(cv_dir / "modules.json")
    inst, inst_err = read_json(cv_dir / "installation.json")
    app_proxy, app_proxy_err = read_json(app_dir / "config.json")
    hooks_cfg, hooks_err = read_json(gemini_cfg / "hooks.json")
    toolchain, toolchain_err = read_json(maint_dir / "toolchain-status.json")

    loc_mode = (settings or {}).get("localizationMode", "plugin")
    auto_restart = (settings or {}).get("autoRestartAfterLocalize")

    mod_tree = (modules or {}).get("modules") or {}
    mod_ch = mod_tree.get("chinese") or {}
    mod_px = mod_tree.get("proxy") or {}
    mod_enh = mod_tree.get("enhance") or {}
    mod_reh = mod_tree.get("rehydrate") or {}

    if "enabled" in mod_px:
        proxy_enabled = bool(mod_px.get("enabled"))
        proxy_url = mod_px.get("proxyUrl") or resolve_fallback_proxy()
    else:
        fallback = resolve_fallback_proxy()
        proxy_enabled = fallback is not None
        proxy_url = fallback

    bypass_list = str(mod_px.get("bypassList") or "")
    has_loopback_bypass = "<-loopback>" in bypass_list
    px_host, px_port = parse_proxy_host_port(proxy_url)
    if proxy_enabled and px_host and px_port:
        proxy_reachable, proxy_tcp_err = check_tcp(px_host, px_port)
    elif proxy_enabled:
        proxy_reachable, proxy_tcp_err = False, "proxyUrl missing host/port"
    else:
        proxy_reachable, proxy_tcp_err = False, "disabled"

    rehydrate_hook_ok = False
    if hooks_cfg and isinstance(hooks_cfg.get("post-compact-rehydrate"), dict):
        rehydrate_hook_ok = bool(hooks_cfg["post-compact-rehydrate"].get("enabled", True))

    cg_node = tools_root / "codegraph" / "current" / "node.exe"
    gr_exe = tools_root / "uv-tools" / "graphifyy" / "Scripts" / "graphify.exe"
    forge_manifest = gemini_cfg / "plugins" / "ag-forge" / "plugin.json"
    agy_node = check_agy_node_runtime(app_data, user_home)

    available_updates: list[dict[str, Any]] = []
    if toolchain:
        for key, display_name in (
            ("forgeHub", "Antigravity Forge Hub"),
            ("contextViewer", "antigravity-context-viewer"),
            ("codegraph", "CodeGraph"),
            ("graphify", "Graphify"),
        ):
            comp = toolchain.get(key)
            if isinstance(comp, dict) and comp.get("updateAvailable"):
                available_updates.append(
                    {
                        "component": key,
                        "name": display_name,
                        "currentVersion": comp.get("version"),
                        "latestVersion": comp.get("latestVersion"),
                        "userSkipped": bool(comp.get("userSkipped")),
                        "releaseUrl": comp.get("releaseUrl"),
                    }
                )

    warnings = read_log_warnings(maint_dir / "maintain.log")
    recommendations: list[str] = []

    if state and state.get("waitingHash"):
        recommendations.append(
            "Staged localization waitingHash is pending: exit Antigravity (including tray) or run .bat option [2]."
        )
    if state and isinstance(state.get("failed"), dict) and state["failed"]:
        recommendations.append(
            f"state.json has {len(state['failed'])} failed hash record(s): inspect maintain.log (.bat [4]) or run .bat [1]."
        )
    if loc_mode == "community" and mod_ch.get("enabled") is True:
        recommendations.append(
            "localizationMode=community but modules.json chinese.enabled=true (duplicate translation): run .bat [1] or [6]."
        )
    if proxy_enabled and not proxy_reachable:
        target = f"{px_host}:{px_port}" if px_host and px_port else "(unconfigured)"
        recommendations.append(
            f"Proxy {target} is unreachable ({proxy_tcp_err}): start proxy client then run .bat [8]."
        )
    if proxy_enabled and modules is not None and not has_loopback_bypass:
        recommendations.append(
            "modules.json proxy.bypassList lacks <-loopback>: run .bat [8] to sync bypassList."
        )
    if not (app_dir / "version.dll").exists() and proxy_enabled:
        recommendations.append(
            "Programs\\antigravity\\version.dll missing while No-TUN enabled: run .bat [8]."
        )
    if not rehydrate_hook_ok:
        recommendations.append(
            "Global ~/.gemini/config/hooks.json lacks enabled post-compact-rehydrate: run .bat [6] or [1]."
        )
    if agy_node.get("present") and agy_node.get("healthy") is False:
        recommendations.append(
            "Antigravity agy-node runtime is broken (non-ASCII path / LF agy-node.cmd breaks chrome_devtools MCP): run .bat option [9] (or [1]) to deploy agy-node.exe."
        )
    if (
        not cg_node.exists()
        or not gr_exe.exists()
        or not forge_manifest.exists()
        or not toolchain
        or not ((toolchain.get("agForge") or {}).get("strictValid"))
    ):
        recommendations.append(
            "ag-forge / CodeGraph / Graphify toolchain incomplete or unvalidated: run .bat option [9]."
        )
    if available_updates:
        summary_items = [
            f"{u['name']} ({u.get('currentVersion') or '?'} -> {u.get('latestVersion') or '?'})"
            for u in available_updates
        ]
        recommendations.append(
            "GitHub updates available (manual CLI confirmation required): "
            + ", ".join(summary_items)
            + " — run Desktop .bat [1], [6], or [9] and choose [y/N]."
        )

    return {
        "toolsRoot": str(tools_root),
        "maintenance": {
            "appliedVersion": (state or {}).get("appliedVersion"),
            "waitingHash": (state or {}).get("waitingHash"),
            "failedCount": len((state or {}).get("failed") or {}),
            "updatedAt": (state or {}).get("updatedAt"),
            "autoRestartAfterLocalize": auto_restart,
            "localizationMode": loc_mode,
            "errors": [e for e in (state_err, settings_err) if e],
        },
        "contextViewer": {
            "meterVersion": (inst or {}).get("meterVersion"),
            "latestVersion": ((toolchain or {}).get("contextViewer") or {}).get("latestVersion"),
            "updateAvailable": bool(((toolchain or {}).get("contextViewer") or {}).get("updateAvailable")),
            "chineseEnabled": mod_ch.get("enabled"),
            "chineseBrandTitle": mod_ch.get("brandTitle"),
            "enhancePromptTier": mod_enh.get("promptTier"),
            "rehydrateModuleEnabled": mod_reh.get("enabled"),
            "globalRehydrateHookEnabled": rehydrate_hook_ok,
            "errors": [e for e in (modules_err, inst_err, hooks_err) if e],
        },
        "proxyNoTun": {
            "enabled": proxy_enabled,
            "proxyUrl": proxy_url,
            "hasLoopbackBypass": has_loopback_bypass,
            "tcpReachable": proxy_reachable,
            "tcpError": proxy_tcp_err,
            "versionDllPresent": (app_dir / "version.dll").exists(),
            "nativeConfigProxy": (app_proxy or {}).get("proxy"),
            "agyInTargetProcesses": "agy.exe" in ((app_proxy or {}).get("target_processes") or []),
            "errors": [e for e in (app_proxy_err,) if e],
        },
        "agyNode": agy_node,
        "forgeToolchain": {
            "codegraphNodeExists": cg_node.exists(),
            "graphifyExeExists": gr_exe.exists(),
            "agForgePluginExists": forge_manifest.exists(),
            "statusFilePresent": toolchain is not None,
            "forgeHub": (toolchain or {}).get("forgeHub"),
            "contextViewer": (toolchain or {}).get("contextViewer"),
            "codegraph": (toolchain or {}).get("codegraph"),
            "graphify": (toolchain or {}).get("graphify"),
            "agForge": (toolchain or {}).get("agForge"),
            "updatePolicy": (toolchain or {}).get("updatePolicy"),
            "errors": [e for e in (toolchain_err,) if e],
        },
        "availableUpdates": available_updates,
        "recentLogWarnings": warnings,
        "recommendations": recommendations,
    }


def render_markdown(report: dict[str, Any]) -> str:
    m = report["maintenance"]
    c = report["contextViewer"]
    p = report["proxyNoTun"]
    a = report.get("agyNode") or {}
    f = report["forgeToolchain"]

    lines = [
        "### Antigravity Host Health Report (Read-Only)",
        f"- **Tools Root (`AG_TOOLS_ROOT`)**: `{report['toolsRoot']}`",
        f"- **Localization & Guard**: applied `{m['appliedVersion']}`, mode=`{m['localizationMode']}`, autoRestart=`{m['autoRestartAfterLocalize']}`, waitingHash=`{m['waitingHash']}`, failed=`{m['failedCount']}`",
        f"- **Context Viewer**: v`{c['meterVersion']}`, pluginChinese=`{c['chineseEnabled']}`, promptTier=`{c['enhancePromptTier']}`, rehydrateModule=`{c['rehydrateModuleEnabled']}`, globalRehydrateHook=`{c['globalRehydrateHookEnabled']}`",
        f"- **No-TUN Proxy**: enabled=`{p['enabled']}`, url=`{p['proxyUrl']}`, tcpReachable=`{p['tcpReachable']}`, loopbackBypass=`{p['hasLoopbackBypass']}`, version.dll=`{p['versionDllPresent']}`, agyTargeted=`{p['agyInTargetProcesses']}`",
        f"- **agy-node Runtime**: healthy=`{a.get('healthy')}`, runner=`{a.get('activeRunner')}`, version=`{a.get('version')}`, exeExists=`{a.get('exeExists')}`, nonAsciiProfile=`{a.get('nonAsciiProfile')}`",
        f"- **AI Forge Toolchain**: codegraphNode=`{f['codegraphNodeExists']}`, graphifyExe=`{f['graphifyExeExists']}`, agForgePlugin=`{f['agForgePluginExists']}`, strictValid=`{(f.get('agForge') or {}).get('strictValid')}`",
    ]
    if report.get("availableUpdates"):
        upd_texts = [
            f"`{u['name']}` v`{u.get('currentVersion') or '?'}` -> v`{u.get('latestVersion') or '?'}`"
            for u in report["availableUpdates"]
        ]
        lines.append(f"- **GitHub Updates Available (CLI Confirm Required)**: {'; '.join(upd_texts)}")
    if report["recentLogWarnings"]:
        lines.append("- **Recent `maintain.log` WARN/ERROR**:")
        for w in report["recentLogWarnings"]:
            lines.append(f"  - `{w}`")
    if report["recommendations"]:
        lines.append("- **Recommended Actions (`.bat` or UI)**:")
        for r in report["recommendations"]:
            lines.append(f"  - {r}")
    else:
        lines.append("- **Status**: All host maintenance & AI forge checks are green.")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Read-only Antigravity host doctor")
    parser.add_argument("--json", action="store_true", help="Print JSON report")
    args = parser.parse_args()
    report = collect_report()
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(render_markdown(report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
