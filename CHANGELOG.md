# 更新日志（Changelog）

本文件记录 **Antigravity Forge Hub** 的重要版本变更与升级说明。

## [v1.3.0] - 2026-12-04

### Antigravity 原生插件规范补全与 Sidecar 控制台面板
- **完整原生插件包装**：为 `plugins/ag-forge/` 新增 256x256 矢量图标 `assets/logo.svg`、插件详情页说明 `plugins/ag-forge/README.md`，并在 `plugin.json` 补全官方 Schema 字段（`$schema`、`logo`、`author`、`license`、`keywords`），`agy plugin validate --strict` 零错误零警告零提示通过（`agents 0 · sidecars 1`）。
- **新增原生 Sidecar 控制台面板（`sidecars/forge-panel/`）**：零外部 npm 依赖、基于纯 ASCII Node 内置模块实现；支持在 Antigravity 辅助分栏实时查看 `CodeGraph` / `Graphify` 工具链状态、执行当前工作区 `codegraph init --local-only` / `codegraph sync` / `graphify update` 与 `agy plugin validate --strict`、持久化调节偏好开关（联动 `hook_session_probe.py` 开关、`/compact` 阈值、工作流模式）以及检查与 `Agy Powertools` 的双原生插件共存状态。
- **安装器适配**：`install.ps1` 同步支持将自定义 `-ToolsRoot` 渲染写入 `sidecars/forge-panel/sidecar.json`。

---

## [v1.2.0] - 2026-12-03

### 插件结构重构与 GitHub 新版本命令行交互确认机制
- **显式更新策略清单**：在 `plugins/ag-forge/scripts/update_policy.json` 中声明 `mode: "prompt"`、`autoUpdate: false`、`defaultChoice: "no"` 与全部 4 个追踪组件（`Antigravity Forge Hub`、`antigravity-context-viewer`、`CodeGraph`、`Graphify`）元数据。
- **`ag-forge` 元数据升级**：`plugins/ag-forge/plugin.json` 升级至 `1.2.0`，补齐标准字段 `homepage` 与 `repository`，并通过 `agy plugin validate --strict` 严格校验（`agents: 0`）。
- **检测到新版本不再直接覆盖**：改造 `host/maintain.ps1`，在 `Update-ContextViewerFromGitHub`、`Sync-CodeGraphToolchain`、`Sync-GraphifyToolchain` 及新增的 `Sync-ForgeHubRelease` 中统一接入 `Confirm-GitHubReleaseUpdate` 门禁——展示当前本地版本、GitHub 最新版本与 Release 链接，由用户在命令行输入 `[y/N]`（直接回车默认 `N` 保留当前版本），仅明确选择 `y` 时才下载并更新。
- **非交互与单机诊断增强**：后台常驻守护及非交互调用自动跳过更新写入，仅持久化 `updateAvailable` / `latestVersion` / `releaseUrl` 至 `toolchain-status.json`；新增 `-CheckUpdatesOnly`、`-SyncHub`、`-SkipSelfUpdate`、`-AutoApproveUpdates` 开关。
- **宿主诊断与门禁联动**：更新 `hook_session_probe.py`、`hook_host_guard.py`、`host_doctor.py`、`ag-host-bridge/SKILL.md`、`host/Antigravity-Maintenance.bat.tmpl` 与 `install.ps1`（首次安装传 `-SkipSelfUpdate` 避免重复提示自更新）。

---

## [v1.1.0] - 2026-11-29

### 核心变更（1x 省额度防倍率）
- **移除自定义评审子代理**：删除 `plugins/ag-forge/agents/ag-forge-goldfish-reviewer.md`（插件严格校验 `agents 0`），彻底避免触发 Antigravity 自定义 Agent 的 **4x 额度倍率**消耗。
- **五轴对抗自检并入主会话（1x 费率）**：将零偏见五轴对抗审查维度与 `PASS / CHANGES_REQUIRED` 固定输出格式整合至 `plugins/ag-forge/skills/ag-dev-forge/references/03-review-and-antiexcuse.md`，改由默认主 Agent 直接以 **1x 标准费率**执行自检（超大改动支持通过 `impact_pack.py --out` 落盘证据包后执行 `/compact` 或新开默认主会话完成零偏见核验）。

### 规则与文档更新
- **1x 防倍率约束落地**：在 `plugins/ag-forge/rules/AGENTS.md` 与 `plugins/ag-forge/skills/ag-dev-forge/SKILL.md` 中新增“全程默认主 Agent 单线程执行，禁自发派生自定义 Agent、并行子代理或 `/swarm`”规范。
- **版本与说明同步**：将 `plugins/ag-forge/plugin.json` 版本迭代至 `1.1.0`，同步更新 `README.md` 与 `THIRD_PARTY_NOTICES.md`，并新增本 `CHANGELOG.md`。

### 安装器修复（Windows）
- **修复运行中覆盖安装嵌套问题**：在 `install.ps1` 新增 `Sync-DirectorySafe` 原地清理同步逻辑，解决 Antigravity 客户端运行中占用目录句柄时 `Remove-Item` + `Copy-Item` 可能触发的子目录套娃问题（继续严格保留 `.ps1` UTF-8 BOM）。

---

## [v1.0.0] - 2026-11-29

### 首个开源版本发布
- **Windows 一体化维护中心**：整合桌面 `Antigravity汉化维护.bat`（菜单 `1`–`9` + `0`）、`maintain.ps1`、开机守护 `guard-supervisor.ps1` 与 `stage-localize.js`，统一社区汉化去重、`antigravity-context-viewer`、免 TUN 动态代理发现与 `-SyncForge` 联动同步。
- **双轨知识图谱工程套件（`ag-forge`）**：基于纯 ASCII `AG_TOOLS_ROOT`（默认 `C:\Tools`）自动化部署 `CodeGraph` MCP（单工具 `codegraph_explore`）与 `Graphify` CLI，配合五阶段工作流与会话内宿主防护 Hook。
- **零侵入诊断微 Skill（`ag-host-bridge`）**：独立常驻、0 MCP / 0 Hook 的只读宿主健康体检与 `.bat` 菜单指引。
