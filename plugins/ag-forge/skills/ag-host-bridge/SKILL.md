---
name: ag-host-bridge
description: 只读诊断 Windows Antigravity 维护中心状态（社区汉化去重、antigravity-context-viewer、免 TUN 代理、ag-forge 工具链与 maintain.log），并映射对应桌面 Antigravity汉化维护.bat 菜单项。
---

# Antigravity 宿主维护诊断桥（纯只读）

用于快速排查汉化状态、`antigravity-context-viewer`、本地免 TUN 代理与 `ag-forge` 工具链健康度，并告诉用户应该点击桌面 `Antigravity汉化维护.bat` 的第几项。

## 安全红线（绝不越界）

- **严禁**强杀、关闭或重启 `Antigravity.exe`。
- **严禁**直接修改 `%LOCALAPPDATA%\Programs\antigravity\*`、`%LOCALAPPDATA%\Antigravity-maintenance\*`、`%LOCALAPPDATA%\AntigravityContextMeter\modules.json`、`~/.gemini/config/config.json`、`~/.gemini/config/hooks.json` 或桌面 `.bat`。

## 诊断步骤

1. 执行只读体检脚本（加 `--json` 可输出结构化 JSON）：
   ```powershell
   py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-host-bridge\scripts\host_doctor.py"
   ```
   （源码仓库对应路径：`plugins\ag-forge\skills\ag-host-bridge\scripts\host_doctor.py`）
2. 按体检结论给出明确的桌面 `.bat` 指引：
   - `waitingHash` 待应用 -> 提示用户完全退出 Antigravity（含托盘）或执行 `.bat` **[2]**
   - 汉化或监控插件未生效 / 出现双语重叠 -> 执行 `.bat` **[1]**（全量同步）或 **[6]**（仅插件与优化）
   - 免 TUN 代理未连通或规则缺失 -> 确认本地代理已开启后执行 `.bat` **[8]**
   - `CodeGraph`/`Graphify` 缺失或 `ag-forge` 校验异常 -> 执行 `.bat` **[9]**（或 **[1]**）
   - 检测到 GitHub 有新版本（`availableUpdates` 非空）-> 提示用户运行桌面 `.bat` **[1]**、**[6]** 或 **[9]**，并在命令行输入 `[y/N]` 自行决定是否更新

## 桌面 `.bat` 菜单速查

| 选项 | 功能说明 |
| :---: | :--- |
| `1` | 一键检查全部（汉化 + 监控插件 + 去重 + 免 TUN + `-SyncForge` 联动，新版交互确认） |
| `2` | 立即应用已暂存更新与插件（需先关闭客户端） |
| `3` | 从 `app.asar.bak` 还原官方英文原版 |
| `4` | 打开维护日志 `maintain.log` |
| `5` | 切换“更新后自动重启生效” |
| `6` | 仅检查 `context-viewer` GitHub 新版（交互确认更新）并执行汉化去重/免 TUN 优化 |
| `7` | 切换汉化引擎（社区最新去重 vs 纯插件内置） |
| `8` | 同步免 TUN 代理配置并测试连通 |
| `9` | 检查并校验 `Forge Hub` + `CodeGraph` + `Graphify` + `ag-forge`（新版需确认） |
| `0` | 退出 |
