# Antigravity Forge Hub

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6.svg)](#环境要求)
[![Version: v2.4.0](https://img.shields.io/badge/Version-v2.4.0-brightgreen.svg)](./CHANGELOG.md)

面向 **Windows Antigravity Desktop / CLI** 的开源一体式维护与全能原生 AI 研发工作台套件（**AG Forge v2.4.0**）：

- **一体式原生 5 标签工作台（`ag-forge` v2.4.0）**：全面兼容 **Antigravity v2.40-v2.43+**（含 HTTP/HTTPS 回环源、`CompactTooltip` 与客户端内置语言礼让），将图谱驱动研发套件、基于 MIT 开源项目 [`INK-Q/agy-fast`](https://github.com/INK-Q/agy-fast) 融合的本地批处理加速引擎与基于 MIT 开源项目 [`WhiteBr1ck/agy-powertools`](https://github.com/WhiteBr1ck/agy-powertools) 深度重构的客户端增强引擎合三为一，通过**单一跨机运行时总线（`scripts/ag-run.cmd`，内置 `doctor` 诊断、`search-log` 本地 BM25 大日志二次检索与 `agy-node.exe` 中文路径自愈）与纯 Node 核心链路**（核心常驻功能零 Python 依赖）一站提供：**内置 `ag-forge_fast` 5 工具批处理加速 MCP 与单进程融合快照**、**Prompt Cache 5 分钟保鲜倒计时与任务级周额度占比估算**、**设置页「插件与技能」一键安全体检与 GitHub 仓库先体检后安装闭环**、**`概览` / `图谱与工作区` / `请求` / `错误` / `设置` 五大精简页签**、**简/繁/英三语原生汉化（与客户端原生语言自动礼让）**、**5h/周限额同心双环与对话累计 Token（支持 Gemini Helium 归并计费）**、**保留 100% 原生模型菜单并在 Token 速率弹层内置可拖动推理强度拉伸条**、**小米澎湃 OS 4 输入框状态荧光**、**免 TUN 独立代理与零黑窗标准快捷方式直启托管**、**`CodeGraph` / `Graphify` 双轨图谱**与纯 Node 共享安全护栏（已将主题、会话分支、侧栏状态分组与大纲交还 Antigravity 原生能力，净瘦身约 41k 行代码）。
- **客户端长效运维中心**：桌面 `Antigravity汉化维护.bat`（菜单 `1`–`9` + `0`），联动社区汉化去重、`antigravity-context-viewer` 顶部表盘与压缩复水、双层免 TUN 代理同步、工具链部署与开机守护。

---

## 整体架构

```mermaid
flowchart TD
    subgraph LAUNCH["1. 免 TUN 零黑窗直启链路 (Windows 自动托管标准快捷方式)"]
        LNK["标准 Antigravity.lnk (桌面 / 开始菜单, 保留原图标与自定义参数)"] --> VBS["scripts/launch-windows-silent.vbs (零黑窗 + 多 Node / Electron 兜底)"]
        VBS --> LWIN["scripts/launch-windows.mjs (代理端口探测 + HTTP_PROXY / NODE_USE_ENV_PROXY=1 / GODEBUG)"]
    end

    LWIN --> AGY["Antigravity.exe + language_server.exe (首毫秒免 TUN 直进, 保留 100% 原生模型菜单)"]

    subgraph PLUGIN["2. 一体式原生插件: plugins/ag-forge/ v2.4.0 (插件市场直装即可零 Python 依赖运行)"]
        BOOT["唯一跨机运行时总线: scripts/ag-run.cmd (运行时缓存 + Node >=22.13 门禁 + doctor / search-log / 无限参数)"]
        SC["forge-panel Sidecar (辅助侧栏 + CDP 桥 + 快捷方式自愈 + 旧版 Powertools 礼让)"]
        UI["原生 5 标签工作台 (概览额度与价格 / 三语原生汉化 / 技能安全体检与 GitHub 体检安装 / 图谱与工作区)"]
        COMP["输入框原生微件 (速率弹窗强度拉伸条 / 5h 与周额度双环 / 缓存保鲜倒计时与周额度占比 / 澎湃 OS 4 荧光)"]
        FAST["内置 fast MCP (5 个 eager 批处理工具: batch_search / quick_outline / read_slices / apply_edits / run_checks)"]
        HOOKS["纯 Node 双 Hook 内核 (lib/session-hook.mjs 单进程融合快照探针 + lib/host-guard.mjs 共享安全护栏)"]
        KG["图谱与工程纪律 (CodeGraph MCP 独立故障隔离 + Graphify CLI + 2 内置 Skills + 1x 费率)"]

        BOOT -->|"sidecar"| SC
        SC --> UI
        SC --> COMP
        BOOT -->|"fast-mcp"| FAST
        BOOT -->|"hook-session / hook-guard"| HOOKS
        BOOT -->|"codegraph-mcp"| KG
        HOOKS -. "共享受保护路径红线" .-> UI
    end

    AGY --> BOOT

    subgraph HOST["3. 可选宿主机长效运维层 (通过 install.ps1 按需部署)"]
        BAT["桌面 Antigravity汉化维护.bat (菜单 1-9, 选项 1 与 9 联动)"] --> MPS["%LOCALAPPDATA%/Antigravity-maintenance/maintain.ps1 (放行托管快捷方式)"]
        MPS --> TOOLS["纯 ASCII 工具链 (%AG_TOOLS_ROOT%, 默认 C:/Tools)"]
        MPS --> STATE["只读状态文件 (state.json / toolchain-status.json / *-status.txt)"]
    end

    TOOLS -. "按需发现" .-> BOOT
    STATE -. "ag-host-bridge 只读体检" .-> KG
```

---

## 环境要求

- **操作系统**：Windows 10 / 11（内置 Windows PowerShell 5.1+）
- **客户端**：已安装 **Google Antigravity Desktop / CLI**（含 `agy` CLI）
- **仅安装 `ag-forge` 插件（插件市场 / CLI 直装）**：**零额外运行时强依赖**——内置跨机引导脚本自动发现 `%AG_TOOLS_ROOT%`、系统 `node`、`agy-node` 或客户端自带 Electron 运行时；无 Python 环境时 Hook 也会优雅回退不阻塞。
- **完整部署图谱工具链与运维中心（`install.ps1`）**：
  - 安装 `CodeGraph` 后自动附带纯 ASCII `%AG_TOOLS_ROOT%\codegraph\current\node.exe`（默认 `C:\Tools`，Node >= 22.13）；
  - `py` / `python`（Python 3.11+）与 [`uv`](https://docs.astral.sh/uv/)（用于自动化安装 Graphify）。
- *可选（需要免 TUN 代理时）*：任意本地 HTTP/SOCKS5/HTTPS 代理软件端口（例如 Clash Verge `127.0.0.1:7897`、v2rayN `10808` 等），插件内支持一键自动检测，无需开启系统 TUN。

---

## 安装与 Marketplace 使用方式

### 方式一：一键脚本安装（推荐，含完整工具链与宿主维护中心）

1. 克隆本仓库或下载 ZIP 解压后，双击仓库根目录的 `install.bat`，或在 PowerShell 中运行 `install.ps1`：
   ```powershell
   .\install.ps1 -ToolsRoot "C:\Tools" -ProxyUrl "http://127.0.0.1:7897"
   ```
2. 安装器会自动完成：
   - 部署 `maintain.ps1`、`guard-supervisor.ps1`、`stage-localize.js` 至 `%LOCALAPPDATA%\Antigravity-maintenance\`（旧脚本自动备份为 `*.pre-install.bak`）；
   - 生成桌面的 CP936/GBK `Antigravity汉化维护.bat` 与开机守护快捷方式；
   - 部署一体式插件 `ag-forge`（v2.4.0）至 `%USERPROFILE%\.gemini\config\plugins\ag-forge\`（通过单一跨机总线 `scripts/ag-run.cmd` 自动适配自定义 `AG_TOOLS_ROOT`、系统 Node 或 Antigravity 内置运行时）；由于 `ag-host-bridge` 已内置进 `plugins/ag-forge/skills/ag-host-bridge/`，安装器会自动跳过并清理旧版独立冗余副本；
   - 自动下载部署 `CodeGraph` 与 `Graphify` 并运行 `agy plugin validate --strict` 严格校验。

### 方式二：通过 Antigravity CLI / `marketplace.json` 安装

- **从 GitHub 仓库子目录直接安装插件**：
  ```powershell
  agy plugin install https://github.com/taihaoqaq-bot/antigravity-forge-hub/tree/main/plugins/ag-forge
  ```
- **通过仓库级 `marketplace.json` 目录清单与发布打包**：
  - 仓库根目录提供符合 Antigravity 官方 `archive` 规范的 [marketplace.json](./marketplace.json)；
  - 执行 `py -X utf8 .\scripts\build_release_zip.py` 可自动将 `plugins/ag-forge/` 打包为比特级可复现的 `dist/ag-forge-v2.4.0.zip` 并原子回填真实 SHA-256；
  - 将代码推送并打上 `v2.4.0` 标签后，GitHub Actions（`.github/workflows/release.yml`）会自动跑完测试门禁并发布 `v2.4.0` Release 上传资产，随后可通过 `agy plugin validate --strict marketplace.json` 完成在线市场校验与直接安装；本地开发阶段可运行：
    ```powershell
    node scripts/check_repo_quality.mjs
    node --test tests/*.test.mjs
    agy plugin validate --strict .\plugins\ag-forge
    ```

---

## 从旧版 `Agy Powertools` 平滑迁移

`AG Forge v2.4.0` 已完整内嵌原 **Agy Powertools** 与 **agy-fast** 的核心能力，升级后**不再需要同时保留多套独立插件**：

1. **防冲突自动礼让**：安装并启动 `AG Forge v2.4.0` 后，若检测到本机仍启用旧版 `agy-powertools` 或独立版 `agy-fast`，AG Forge 会自动让出对应注入/快照（并在工作台与辅助侧栏给出提醒），杜绝双注入冲突与重复工具 Schema 税。
2. **自动配置迁移与 3 秒自动接管**：
   - 首次启动自动将 `%USERPROFILE%\.gemini\antigravity\plugin_data\agy-powertools\settings.json` 及历史 `sidecar_data` 中的代理（`proxyEnabled` / `proxyUrl`）、澎湃状态荧光（`composerStatusAura`）、双环额度（`composerQuotaWindow`）、语言与工作流设置无损迁移到 `plugin_data/ag-forge/settings.json`（同时锁定 `autoCheckUpdates: false` 与 `autoInstallUpdates: false`，防止上游自动覆盖）；
   - 前往 Antigravity **「自定义 → 插件 → Agy Powertools」** 关闭或卸载旧版插件后，AG Forge 将在 **3 秒内自动无缝接管**全部原生面板与工作区图谱能力。

---

## 桌面 `.bat` 维护中心菜单（`1`–`9` + `0`）

| 按键 | 功能说明 |
| :---: | :--- |
| **`1`** | **一键检查并优化全部（联动）**：汉化 + 检查 GitHub 最新 `antigravity-context-viewer` + 去重与免 TUN 同步，并联动 `-SyncForge` 检查图谱工具链与 Forge Hub 新版（**发现新版时询问 `[y/N]`**） |
| `2` | 立即应用已暂存更新并注入插件（需先退出 Antigravity） |
| `3` | 从 `app.asar.bak` 还原官方英文原版（同时移除汉化与注入插件） |
| `4` | 使用记事本打开 `maintain.log` 排查日志 |
| `5` | 切换“更新后自动重启生效”开关 |
| `6` | 仅检查 GitHub `antigravity-context-viewer` 新版本（交互确认）并执行汉化去重/免 TUN 优化 |
| `7` | 切换汉化引擎模式（社区最新去重 vs 纯插件内置） |
| `8` | 同步免 TUN 代理配置并执行连通性校验 |
| **`9`** | **检查/同步与体检 AI 工程套件**：检查 `Forge Hub`、`CodeGraph` 与 `Graphify` 新版本（**发现新版时逐项确认**），并运行 `agy plugin validate --strict` |
| `0` | 退出 |

---

## 交互式 GitHub 版本检测与日常配置

1. **交互确认与守护安全**：维护脚本内置 [update_policy.json](./plugins/ag-forge/scripts/update_policy.json)（`mode: "prompt"`、`autoUpdate: false`、`defaultChoice: "no"`），命令行交互检测到新版才询问 `[y/N]`，后台守护自动跳过覆盖；AG Forge 插件内部也默认关闭上游热更新自覆盖。
2. **自定义纯 ASCII 工具链目录（`AG_TOOLS_ROOT`）**：默认安装至 `C:\Tools`，可传 `-ToolsRoot "D:\Tools"` 避免中文/空格路径引起的 Python/uv 异常，并自动替换写入 `mcp_config.json` 与 `sidecars/forge-panel/sidecar.json`。
3. **1x 省额度防倍率设计**：`ag-forge` 保持 **`agents: 0`**（零自定义代理），所有研发任务、图谱检索与五轴对抗自检均由默认主 Agent 以 **1x 标准费率**完成，避免触发自定义 Agent 4x 额度倍率；建议在插件页停用闲置重负载内置插件（如 `data-agent-kit-plugin`）。

---

## 安全边界、已知风险与设计原则

> 完整威胁模型、本机 CDP 调试端口风险与凭据落盘边界详见 [SECURITY.md](./SECURITY.md)。

- **SHA-256 完整性校验**：下载 `antigravity-context-viewer` 与 `CodeGraph` 发行包时强制核验官方校验和；发行归档支持比特级可复现构建。
- **不直接改动宿主机核心配置**：`install.ps1` 与插件均**不改写** `~/.gemini/config/config.json` 与全局 `~/.gemini/config/hooks.json`（不破坏全局 `post-compact-rehydrate` 等钩子）。
- **防误操作护栏（非安全隔离边界）**：`ag-forge` 内置纯 Node `PreToolUse` 护栏（`lib/host-guard.mjs`）与 `rules/AGENTS.md`（`<= 1,024` UTF-8 字节），尽力拦截会话内误杀 `Antigravity.exe`、PowerShell 混淆命令或误改宿主机维护/全局配置文件（可设 `AG_FORGE_GUARD_FAIL_CLOSED=1` 开启无运行时严格拒绝）；界面注入所用 `--remote-debugging-port=0` 仅监听本机回环，可在「设置 → 常规」一键关闭。

---

## 卸载与回滚

- **卸载本套件**：
  ```powershell
  # 仅移除插件、残留独立技能、桌面 .bat 与开机守护快捷方式（不动 app.asar.bak 与工具目录）
  .\uninstall.ps1

  # 若连同纯 ASCII 工具目录（C:\Tools）一并清理
  .\uninstall.ps1 -RemoveTools
  ```
- **还原客户端官方英文原版 `app.asar`**：完全退出 Antigravity（含系统托盘），运行桌面 `.bat` 并选择 **`3`**。

---

## 仓库目录结构

```text
antigravity-forge-hub/
├── .github/workflows/
│   ├── ci.yml                       # windows-latest 持续集成（语法 / 单测 / Locale / PS AST / 打包校验）
│   └── release.yml                  # 推送 v* 标签自动测试、可复现打包并发布 GitHub Release
├── .gitignore
├── CHANGELOG.md
├── LICENSE
├── README.md
├── SECURITY.md                      # 安全定位、CDP 本机调试端口风险与凭据落盘威胁模型
├── THIRD_PARTY_NOTICES.md
├── install.bat
├── install.ps1
├── marketplace.json
├── uninstall.ps1
├── tests/                           # 正式 node:test 单元测试与总线集成测试套件
├── host/
│   ├── Antigravity-Maintenance.bat.tmpl
│   ├── guard-supervisor.ps1
│   ├── maintain.ps1
│   └── stage-localize.js
├── scripts/
│   ├── build_release_zip.py         # 比特级可复现打包 dist/ag-forge-v<version>.zip 并回填 marketplace.json SHA-256
│   └── check_repo_quality.mjs       # 全量 JS 语法、精简三语 Locale 与零 PII 合规门禁
├── plugins/ag-forge/
│   ├── README.md
│   ├── THIRD_PARTY_NOTICES.md
│   ├── package.json
│   ├── plugin.json
│   ├── mcp_config.json
│   ├── hooks.json
│   ├── assets/logo.svg
│   ├── fast/                        # 内置融合 INK-Q/agy-fast v0.3.4 零依赖批处理 MCP 与会话快照（含 MIT LICENSE）
│   │   ├── mcp-server.mjs
│   │   ├── session-start.mjs
│   │   └── LICENSE
│   ├── rules/AGENTS.md
│   ├── lib/
│   │   ├── extensions-manager.mjs   # 全作用域插件与技能盘点、启停及共享护栏安全移除引擎
│   │   ├── forge-paths.mjs          # 零依赖叶模块（供 SessionStart 与工具链共享，避免冷启动解析多语包）
│   │   ├── forge-toolchain.mjs      # CodeGraph/Graphify/Fast 状态、动作、旧版共存检测与配置迁移
│   │   ├── host-guard.mjs           # 纯 Node 零依赖 PreToolUse 宿主安全护栏与共享受保护路径核心
│   │   ├── session-hook.mjs         # 纯 Node 单进程二合一 SessionStart（极速快照 + 轻探针合并输出）
│   │   ├── native-host.mjs / native-client.js / native-ui.js / native-panels.js
│   │   ├── sidecar-ui.mjs           # AG Forge 辅助侧栏快捷中枢 UI
│   │   ├── locales/                 # 简/繁/英三语本地化词库入口
│   │   └── vendor/                  # 日历等 MIT 第三方前端依赖许可
│   ├── sidecars/forge-panel/
│   │   ├── sidecar.json
│   │   └── main.mjs
│   ├── scripts/
│   │   ├── ag-run.cmd               # 唯一跨机零硬编码运行时总线（sidecar / fast-mcp / hook-* / codegraph-mcp）
│   │   ├── run-python-hook.cmd      # 热升级向后兼容极简转发垫片（转发至 ag-run.cmd）
│   │   ├── update_policy.json
│   │   ├── launch-windows.mjs / launch-windows-silent.vbs / launch-macos.mjs
│   │   └── relaunch-worker.mjs / sync.mjs / external-agent-mcp.mjs / telemetry-hook.mjs
│   └── skills/
│       ├── ag-dev-forge/            # 五阶段工作流 + Graphify CLI + 1x 五轴自检清单 + agy-fast 路由
│       └── ag-host-bridge/          # 内置唯一源只读宿主健康诊断技能（已消除根目录重复副本）
```

*(个人运行态产物如 `state.json`、`settings.json`、`modules.json`、`maintain.log`、`*.bak`、`version.dll`、`node_modules/`、`__pycache__/`、`.codegraph/` 等均已纳入 [.gitignore](./.gitignore)。)*

---

## 致谢、开源协议与上游声明

> **声明**：本仓库以 [MIT 协议](./LICENSE) 开源分发。完整第三方许可与版权声明见根目录 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) 及插件内 [plugins/ag-forge/THIRD_PARTY_NOTICES.md](./plugins/ag-forge/THIRD_PARTY_NOTICES.md)。

| 上游项目 | 协议 | 与本项目关系 |
| :--- | :---: | :--- |
| [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) | `MIT` | **深度融合集成**：原生界面注入引擎、简/繁/英三语本地化、本地用量看板、5h/周额度双环与免 TUN 代理（保留完整 `Copyright (c) 2026 WhiteBr1ck and contributors` MIT 许可声明） |
| [INK-Q/agy-fast](https://github.com/INK-Q/agy-fast) | `MIT` | **深度融合集成**：内置 `v0.3.4` 批处理加速 MCP（`batch_search`、`quick_outline`、`read_slices`、`apply_edits`、`run_checks`）与 `SessionStart` 极速工作区快照（保留完整 `Copyright (c) 2026 agy-fast contributors` 与 `fast/LICENSE`） |
| [antigravity-cn-community/Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) | `MIT` | **运行时集成**：社区最新汉化引擎 |
| [elviscjn-cjn/antigravity-context-viewer](https://github.com/elviscjn-cjn/antigravity-context-viewer) | `MIT` | **运行时集成**：顶部容量表盘、压缩复水、免 TUN 核心与内置汉化模式 |
| [colbymchenry/codegraph](https://github.com/colbymchenry/codegraph) | `MIT` | **运行时集成 + 逻辑借鉴**：主代码图谱 MCP；Windows rename-aside 热替换逻辑借鉴自其 `install.ps1` |
| [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify) | `Apache-2.0` | **运行时集成**：跨模态文档/SQL/PDF 知识图谱 CLI |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | `MIT` | **方法论借鉴**：提炼 Spec/Plan 垂直切片、五轴审查与反借口表纪律重写为轻量参考清单 |
| [google/elephant-goldfish-model](https://github.com/google/elephant-goldfish-model) | `Apache-2.0` | **范式借鉴**：借鉴零偏见只读对抗评审理念，以主会话 1x 自检协议落盘至 `references/03-review-and-antiexcuse.md` |
| [udaysharmadev/Gravitas](https://github.com/udaysharmadev/Gravitas) | 参考范式 | **架构借鉴**：借鉴薄 Skill + 插件根目录窄门禁 Hook 结构 |
