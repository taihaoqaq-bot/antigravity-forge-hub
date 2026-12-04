# Antigravity Forge Hub

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6.svg)](#环境要求)
[![Version: v1.3.0](https://img.shields.io/badge/Version-v1.3.0-brightgreen.svg)](./CHANGELOG.md)

面向 **Windows Antigravity Desktop / CLI** 的开源一体式维护与 AI 研发效率套件：

- **客户端长效运维**：统一桌面 `.bat` 维护中心，集成社区最新汉化去重、顶部 `antigravity-context-viewer` 容量监控 + 压缩复水、双层免 TUN 代理同步、以及开机守护进程。
- **双轨知识图谱与原生工程插件（`ag-forge`）**：以极低上下文增量接入 **CodeGraph**（实时单工具 MCP `codegraph_explore`）与 **Graphify**（纯 CLI 跨模态文档/SQL/PDF 图谱），自带原生 **AG Forge** Sidecar 控制台面板、五阶段研发纪律、主会话 1x 费率五轴对抗自检（零自定义 Agent，避免触发 4x 额度倍率），以及会话内宿主安全护栏；支持与 [`WhiteBr1ck/agy-powertools`](https://github.com/WhiteBr1ck/agy-powertools) 双原生插件无缝共存。
- **零侵入伴生诊断 Skill（`ag-host-bridge`）**：独立常驻且 **0 MCP / 0 Hook**，关闭 `ag-forge` 时依然可以纯只读体检汉化/代理/日志状态，并提示对应桌面 `.bat` 菜单项。

---

## 整体架构

```mermaid
flowchart TD
    BAT["桌面 Antigravity汉化维护.bat (菜单 1-9, 选项 1 与 9 联动)"] --> MPS["%LOCALAPPDATA%/Antigravity-maintenance/maintain.ps1"]
    MPS --> TOOLS["纯 ASCII 工具链 (%AG_TOOLS_ROOT%, 默认 C:/Tools)"]
    MPS --> STATE["只读状态文件 (state.json / toolchain-status.json / *-status.txt)"]
    STATE -. "只读体检" .-> BRIDGE["常驻微 Skill: ag-host-bridge (0 MCP / 0 Hook)"]
    BRIDGE -. "指引运维操作" .-> BAT
    FORGE["可整包开关插件: plugins/ag-forge/"] --> CG["CodeGraph MCP (单工具 codegraph_explore)"]
    FORGE --> GR["Graphify CLI (Docs/SQL/PDF/ADR, 0 常驻 MCP 税)"]
    FORGE --> WF["ag-dev-forge 五阶段 Skill + 1x 五轴自检清单"]
    FORGE --> HK["2 个极窄插件 Hook (SessionStart + PreToolUse 防护)"]
    FORGE --> UI["原生 AG Forge Sidecar 控制台面板"]
```

---

## 环境要求

- **操作系统**：Windows 10 / 11（内置 Windows PowerShell 5.1+）
- **客户端**：已安装 **Google Antigravity Desktop / CLI**（含 `agy` CLI 与内置 Electron Node）
- **Python 与包管理器**：`py` 启动器（Python 3.11+）与 [`uv`](https://docs.astral.sh/uv/)（用于自动化安装 Graphify；**无需全局安装 `node` / `npm` / `cargo`**）
- *可选（需要网络代理时）*：支持本地 HTTP/SOCKS 代理客户端（如 Clash/Mihomo 等端口，例 `http://127.0.0.1:7897`）；会优先自动读取系统代理或环境变量。

---

## 两步快速安装

1. 克隆本仓库或下载 ZIP 解压后，双击仓库根目录的：
   ```text
   install.bat
   ```
   *(如需指定纯 ASCII 工具目录或代理地址，可在 PowerShell 中传参运行 `install.ps1`：)*
   ```powershell
   .\install.ps1 -ToolsRoot "C:\Tools" -ProxyUrl "http://127.0.0.1:7897"
   ```
2. 安装器会自动完成以下部署：
   - 部署通用版 `maintain.ps1`、`guard-supervisor.ps1`、`stage-localize.js` 至 `%LOCALAPPDATA%\Antigravity-maintenance\`（若已有旧脚本会先备份为 `*.pre-install.bak`）；
   - 将 UTF-8 模板 `host/Antigravity-Maintenance.bat.tmpl` 转换为你当前系统用户桌面的 **CP936 / GBK** `Antigravity汉化维护.bat`，并配置开机自启守护快捷方式；
   - 部署插件 `ag-forge` 至 `%USERPROFILE%\.gemini\config\plugins\ag-forge\`，部署微 Skill `ag-host-bridge` 至 `%USERPROFILE%\.gemini\config\skills\ag-host-bridge\`；
   - 运行 `maintain.ps1 -SyncForge -VerboseConsole`，自动下载部署 CodeGraph 与 Graphify 并执行 `agy plugin validate --strict` 严格校验。

> **说明：新机器首次安装默认模式**
> - 若本机尚未单独配置社区汉化脚本依赖（`node_modules\@electron\asar` + `repo\`），维护脚本会自动默认以 `'plugin'` 模式通过 `antigravity-context-viewer` 提供中文与顶部监控，实现**零额外 npm 依赖开箱即用**；
> - 若检测到 `@electron\asar` 已就绪，会自动启用 `'community'` 模式（社区最新汉化单引擎接管 + 自动关闭插件重复宿主汉化）。

---

## 桌面 `.bat` 维护中心菜单（`1`–`9` + `0`）

| 按键 | 功能说明 |
| :---: | :--- |
| **`1`** | **一键检查并优化全部（联动）**：汉化 + 检查 GitHub 最新 `antigravity-context-viewer` + 去重与免 TUN 同步，并在完成后自动联动 `-SyncForge` 检查图谱工具链与 Forge Hub 新版（**发现新版时会在命令行询问确认**） |
| `2` | 立即应用已暂存更新并注入插件（需先退出 Antigravity） |
| `3` | 从 `app.asar.bak` 还原官方英文原版（同时移除汉化与注入插件） |
| `4` | 使用记事本打开 `maintain.log` 排查日志 |
| `5` | 切换“更新后自动重启生效”开关 |
| `6` | 仅检查 GitHub `antigravity-context-viewer` 新版本（**发现新版时询问是否更新**）并自动执行汉化去重/免 TUN 优化 |
| `7` | 切换汉化引擎模式（社区最新去重 vs 纯插件内置） |
| `8` | 同步免 TUN 代理配置并执行连通性校验 |
| **`9`** | **检查/同步与体检 AI 工程套件**：检查 `Forge Hub`、`CodeGraph` 与 `Graphify` 新版本（**发现新版时逐项在命令行询问是否更新**），并运行 `agy plugin validate --strict` |
| `0` | 退出 |

---

## 交互式 GitHub 版本检测与确认更新

从 **v1.2.0** 起，插件内新增显式更新策略声明 [plugins/ag-forge/scripts/update_policy.json](./plugins/ag-forge/scripts/update_policy.json)（`mode: "prompt"`、`autoUpdate: false`、`defaultChoice: "no"`），维护脚本对以下 4 个组件均采用 **「先检测展示、再命令行询问确认」** 机制，不再检测到 GitHub 新版本就直接静默覆盖：

- **Antigravity Forge Hub**（`taihaoqaq-bot/antigravity-forge-hub`）
- **antigravity-context-viewer**（`elviscjn-cjn/antigravity-context-viewer`）
- **CodeGraph**（`colbymchenry/codegraph`）
- **Graphify**（`Graphify-Labs/graphify` / PyPI `graphifyy`）

工作规则：
1. **交互终端确认 `[y/N]`**：当在桌面 `.bat` 或带 `-VerboseConsole` 的命令行中检测到 GitHub 有新版本时，会打印当前版本、GitHub 最新版本与 Release 详情链接，并询问是否更新——输入 `y`（或 `yes`）才下载更新，输入 `n` 或直接回车（默认 `N`）则保留当前版本。
2. **后台与非交互保护**：后台常驻守护或无交互输入流运行时**一律自动跳过下载更新**，仅把待更新信息写入 `toolchain-status.json`（并在桌面 `.bat` 状态与 `ag-host-bridge` 体检中提示有新版），等待你亲自打开 `.bat` 决定。
3. **首次缺失安装与命令行辅助开关**：新机器本地尚未安装某个工具链组件时仍会自动首次安装；命令行也可直接传入：
   - `-CheckUpdatesOnly`：纯只读检查 4 个组件的 GitHub 新版本并输出对照表，绝不下载或修改本地文件；
   - `-SyncHub`：仅检查并交互式自更新 `Antigravity Forge Hub` 套件本身；
   - `-AutoApproveUpdates`：仅供自动化 CI/无人值守脚本显式授权跳过交互确认（桌面 `.bat` 永不启用）。

---

## 日常配置与情景开关

1. **自定义纯 ASCII 工具链目录（`AG_TOOLS_ROOT`）**：
   - 当 Windows 用户名包含中文等非 ASCII 字符时，部分 Python 图谱包与正则钩子会报错；因此工具链默认安装于纯 ASCII 路径 `C:\Tools`（`AG_TOOLS_ROOT` 环境变量控制）。
   - 安装时传 `-ToolsRoot "D:\Tools"` 即可持久化切换至其他盘符并自动渲染 `mcp_config.json`。
2. **动态代理发现机制（零硬编码端口）**：
   - `host/maintain.ps1` 按优先级自动解析代理：① `AntigravityContextMeter\modules.json` → ② `$env:AG_PROXY_URL` → ③ `$env:HTTPS_PROXY` / `$env:HTTP_PROXY` → ④ Windows 用户系统代理（`ProxyEnable=1`）；均未开启时自动直连。
   - 同步 Graphify 时会自动启用 `UV_SYSTEM_CERTS=true`，避免代理环境下 `uv` 出现 TLS 握手失败。
3. **按场景启停插件（降负载与上下文控制）**：
   - **原生插件形态与 `Agy Powertools` 共存**：从 `v1.3.0` 起，`plugins/ag-forge/` 补齐了原生图标（`assets/logo.svg`）、插件概览（`README.md`）、完整清单 Schema 以及内置原生 **AG Forge** Sidecar 控制台面板（可直接在客户端调节 `SessionStart` 探针、`/compact` 阈值、工作流模式并执行工作区 `codegraph init/sync`、`graphify update`）；通过 `agy plugin validate --strict` 零警告通过。若希望升级 Antigravity 时无需重新改 `app.asar` 汉化，可关闭旧版 `app.asar` 维护守护，改用 `Agy Powertools` 负责原生汉化/用量看板/免 TUN，同时开启 `ag-forge` 专管代码与文档图谱，两套原生插件互不冲突。
   - **1x 省额度防倍率设计**：`ag-forge` **不含**任何自定义 `agents/*.md` 代理，全程在默认主 Agent 以 **1x 标准费率** 完成读写、图谱查询与五轴对抗自检，不触发 Antigravity 自定义 Agent 4x 额度倍率；同时建议在设置中关闭闲置的多代理或高工具数插件（如 `swarm`、`data-agent-kit-plugin`）。
   - **开发 / 重构项目时**：保持 **Antigravity 设置 → Customizations（自定义）→ Plugins** 中的 `ag-forge` 开启，并在需要索引的代码库根目录运行一次 `codegraph init --local-only`。
   - **仅做 PPT / 设计 / 轻问答时**：可在界面或通过 CLI（`agy plugin disable ag-forge`）暂时关闭 `ag-forge`，立即释放全部代码图谱 MCP 上下文；独立微 Skill `ag-host-bridge` 仍保持可用。
   - **强烈推荐的额外减负**：若日常不使用 Google Cloud / BigQuery 数据管道，可在同一插件页面禁用内置的 `data-agent-kit-plugin`，能立刻减少 **37 个 Skill + 11 个 MCP + 2 个 Hook** 的常驻上下文消耗。

---

## 安全边界与设计原则

- **SHA-256 完整性校验**：下载 `antigravity-context-viewer` 与 `CodeGraph` 发行包时强制核验官方 `checksums.txt` / `SHA256SUMS`，校验不通过立即中止。
- **不直接改动宿主核心配置**：`install.ps1` 与插件均**不修改** `~/.gemini/config/config.json` 与全局 `~/.gemini/config/hooks.json`（避免冲突现有 `post-compact-rehydrate` 等钩子）。
- **会内不强杀客户端**：`ag-forge` 内置窄范围 `PreToolUse` Hook（`scripts/hook_host_guard.py`）和 `AGENTS.md` 规则，拦截会话内误杀 `Antigravity.exe`、或直接篡改 `app.asar` / 维护脚本 / 桌面 `.bat` 的命令。
  > *边界说明：`PreToolUse` Hook 属于会话内防误操作护栏，而非操作系统级沙箱隔离。*

---

## 卸载与回滚

- **卸载本套件（保留你的代理、工具或自行选择清理）**：
  ```powershell
  # 仅移除插件、微 Skill、桌面 .bat 与开机守护快捷方式（不动 app.asar.bak 与工具目录）
  .\uninstall.ps1

  # 若连同纯 ASCII 工具目录（C:\Tools）一并清理
  .\uninstall.ps1 -RemoveTools
  ```
- **还原客户端官方英文原版 `app.asar`**：完全退出 Antigravity（含系统托盘），运行桌面 `.bat` 并选择 **`3`**。

---

## 常见问题（FAQ）

- **Q1：为什么不能直接把工具装在 `%USERPROFILE%` 下？**
  当 Windows 用户目录名含中文或空格时，`uv` 管理的 Python 虚拟环境及 Graphify 部分路径检查会失败；隔离到纯 ASCII `AG_TOOLS_ROOT`（默认 `C:\Tools`）可彻底根治此问题。
- **Q2：安装过程需要管理员权限吗？**
  不需要。标准 Windows 10/11 下当前登录用户默认可在 `C:\Tools`、`%LOCALAPPDATA%` 与 `%USERPROFILE%` 创建目录（若系统盘根目录受组策略限制，可传 `-ToolsRoot "$env:SystemDrive\Users\Public\Tools"` 等纯 ASCII 路径）。
- **Q3：运行时提示代码图谱不认识当前项目？**
  进入你的项目根目录执行一次 `codegraph init --local-only`（或在 `codegraph_explore` 中传入 `projectPath`）；如需同时检索 Markdown / SQL / PDF，可运行 `graphify_cli.py --cwd . update .`。

---

## 仓库目录结构（应上传清单）

```text
antigravity-forge-hub/
├── .gitignore
├── CHANGELOG.md
├── LICENSE
├── README.md
├── THIRD_PARTY_NOTICES.md
├── install.bat
├── install.ps1
├── uninstall.ps1
├── host/
│   ├── Antigravity-Maintenance.bat.tmpl
│   ├── guard-supervisor.ps1
│   ├── maintain.ps1
│   └── stage-localize.js
├── plugins/ag-forge/
│   ├── README.md
│   ├── plugin.json
│   ├── mcp_config.json
│   ├── hooks.json
│   ├── assets/logo.svg
│   ├── rules/AGENTS.md
│   ├── sidecars/forge-panel/
│   │   ├── sidecar.json
│   │   └── main.mjs
│   ├── scripts/
│   │   ├── hook_host_guard.py
│   │   ├── hook_session_probe.py
│   │   └── update_policy.json
│   └── skills/ag-dev-forge/
│       ├── SKILL.md
│       ├── scripts/
│       │   ├── graphify_cli.py
│       │   └── impact_pack.py
│       └── references/
│           ├── 01-spec-and-plan.md
│           ├── 02-tdd-and-debug.md
│           ├── 03-review-and-antiexcuse.md
│           └── 04-graph-recipes.md
└── skills/ag-host-bridge/
    ├── SKILL.md
    └── scripts/host_doctor.py
```

*(个人运行态产物如 `state.json`、`settings.json`、`modules.json`、`maintain.log`、`*.bak`、`version.dll`、`node_modules/`、`.codegraph/` 等已写入 [.gitignore](./.gitignore)，切勿提交到公开仓库。)*

---

## 致谢、开源协议与上游声明

> **声明**：本仓库仅包含原创整合维护脚本、安装器、工作流规范与轻量插件配置，**不二次分发**任何上游项目的二进制发行包、PyPI 依赖或客户端 `app.asar` 补丁；所有第三方组件均由用户在本地运行时从对应官方仓库或 PyPI 按其各自协议拉取。完整说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

| 上游项目 | 协议 | 与本项目关系 |
| :--- | :---: | :--- |
| [antigravity-cn-community/Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) | `MIT` | **运行时集成**：社区最新汉化引擎 |
| [elviscjn-cjn/antigravity-context-viewer](https://github.com/elviscjn-cjn/antigravity-context-viewer) | `MIT` | **运行时集成**：顶部容量表盘、压缩复水、免 TUN 核心与内置汉化模式 |
| [colbymchenry/codegraph](https://github.com/colbymchenry/codegraph) | `MIT` | **运行时集成 + 逻辑借鉴**：主代码图谱 MCP；Windows rename-aside 热替换逻辑借鉴自其 `install.ps1` |
| [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify) | `Apache-2.0` | **运行时集成**：跨模态文档/SQL/PDF 知识图谱 CLI |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | `MIT` | **方法论借鉴**：提炼 Spec/Plan 垂直切片、五轴审查与反借口表纪律重写为轻量参考清单 |
| [google/elephant-goldfish-model](https://github.com/google/elephant-goldfish-model) | `Apache-2.0` | **范式借鉴**：借鉴零偏见只读对抗评审理念，以主会话 1x 自检协议落盘至 `references/03-review-and-antiexcuse.md`（不派生 4x 自定义子代理） |
| [udaysharmadev/Gravitas](https://github.com/udaysharmadev/Gravitas) | 参考范式 | **架构借鉴**：借鉴薄 Skill + 插件根目录窄门禁 Hook 结构 |
