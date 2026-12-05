# 更新日志（Changelog）

本文件记录 **Antigravity Forge Hub** 的重要版本变更与升级说明。

## [v2.1.0] - 2026-12-05

### 交互体验重构、扩展安全管理与概览首页整合精简
- **Token 速率弹层内置推理强度拉伸条**：撤销对原生模型选择菜单的接管，恢复 100% 原生体验；改为在点击 Token 速率图标后打开的「速率与耗时」弹层中、「近期吞吐趋势」卡片正下方嵌入仿 Claude Code / Codex 可拖动渐进拉伸条（`SpeedEffortSlider`），支持指针拖拽、滚轮与键盘方向键切档及 4 级极光与 6 向粒子爆发特效。
- **内置原生 Fiber 混合与多档直切引擎**：重构 `native-client.js` 中 `readModelSelectorFiberContext` 与 `selectModelEffort`，直接穿透 Antigravity 模型选择器与会话上下文，支持普通多档模型会话级切换与 Orchestrator 混合编排规划器切换，并提供未开菜单态下的动态 Fiber/子菜单兜底与 `1500ms` 防回弹乐观锁。
- **设置页新增「插件与技能」全作用域管理**：新增 `plugins/ag-forge/lib/extensions-manager.mjs` 与设置页 `插件与技能` 专属面板，通过官方 `agy plugin` CLI 盘点本机已安装插件与全局独立 / 工作区 / 插件自带 / 系统内置 4 类技能，支持同名重复检测、组件展开、打开目录、一键启停与带二次确认及多重路径护栏的安全卸载/删除（禁止自删与越界删除，符号链接仅解除链接不伤源目录）。
- **概览首页大精简（集成订阅额度与模型价格）**：将「订阅套餐与总额度」合并为紧凑一体化卡片置于概览页用量热力图正上方，将「模型价格参考」置于概览页最底部，移除独立的「额度」和「价格」标签页并平滑重定向全部跳转入口与历史标签页缓存。

## [v2.0.0] - 2026-12-05

### 统一一体式原生工作台（AG Forge × Agy Powertools 深度融合）
- **单插件一体融合**：将 MIT 开源项目 [**Agy Powertools**](https://github.com/WhiteBr1ck/agy-powertools) 的原生界面注入引擎、13 语本地化、本地用量看板、对话累计 Token（`SessionTokensIcon`）、5 小时/周限额同心双环、小米澎湃 OS 4 输入框状态荧光（`ComposerStatusAura`）、免 TUN 独立代理与原生会话分支能力完整并入 `plugins/ag-forge/`，实现“只装一个 `ag-forge` 插件即可全能开箱即用”。
- **品牌焕新与原生工作台重构**：
  - 全新设计 256×256 透明背景双主题高对比矢量图标 `plugins/ag-forge/assets/logo.svg`（曜石靛青六边形锻造框架 + 澎湃翡翠青锻砧星芒节点），同步升级 `plugin.json` 至 `2.0.0`；
  - 左侧栏原生工作台升级为 **`AG Forge`**（路由 `/ag-forge` 并兼容 `/powertools`），顶部概览新增紧凑的 **AG Forge 引擎状态条**，并新增原生 **`图谱与工作区`** 专属页签，统一管理 `CodeGraph` / `Graphify` / `post-compact-rehydrate` 状态、工作区索引操作与研发工作流偏好；
  - 原 `forge-panel` Sidecar 升级为 **AG Forge 快捷中枢**，支持与旧版 `agy-powertools` 的自动礼让防冲突检测及一键平滑迁移指引。
- **长条形多级特效模型强度条（`ComposerEffortBar`）**：参考 Claude Code / Codex 交互，在输入框旁提供 4 档（`Minimal/Low`、`Medium`、`High`、`XHigh/Max`）渐进长度与分层荧光特效选择器，支持 React Context/Fiber 直切与原生下拉兜底，兼容 `--disable-gpu` 与明暗主题，可在设置中随时开关。
- **会话统计双弹层精细拆分**：点击 Token 速率图标（`agy-speed-stats-trigger`）集中展示「速率与耗时」（轮次 / 步数、平均速度、峰值速度、最近速度、近期吞吐趋势图、模型用时、工具用时、首 Token 延迟）；点击本对话累计 Token 按钮（`agy-session-tokens-trigger`）集中展示「对话 Token 用量」（累计 Token、API 参考费用、缓存命中、默认展开的更多统计与子智能体汇总）。
- **平滑迁移与更新保护**：
  - 新增 `plugins/ag-forge/lib/forge-toolchain.mjs`，首次启动自动从 `plugin_data/agy-powertools/settings.json` 与历史 `sidecar_data` 迁移代理、澎湃荧光、双环额度、语言与工作流设置，且强制默认关闭 `autoCheckUpdates` 与 `autoInstallUpdates`，避免误拉上游覆盖；
  - 当检测到本机仍启用 `agy-powertools` 时主动让出 CDP 注入与代理启动循环；用户关闭或卸载旧版后 3 秒内自动无缝接管。
- **规则、技能与安装器整合**：
  - 合并精简 `plugins/ag-forge/rules/AGENTS.md`（纯 Markdown、无 YAML frontmatter、严格 `<= 1,024` UTF-8 字节），融合图谱勘察/预算/门禁与简洁遥测格式（禁用中点分隔符）/原生 `Fork conversation` 规范；
  - 插件内打包 `branch-session` 与 `ag-host-bridge` 技能（总计 `skills 3 · agents 0 · rules 1 · hooks 2 · mcpServers 1 · sidecars 1`），`install.ps1` 自动跳过并清理冗余独立 `ag-host-bridge` 副本，保留 UTF-8 BOM 与现有 CLI 参数兼容性；
  - 新增仓库级 `marketplace.json` 清单以及 `plugins/ag-forge/package.json`、`plugins/ag-forge/THIRD_PARTY_NOTICES.md`（完整保留 `Agy Powertools` 与 vendored 前端库 MIT 归属声明）；
  - 新增 `scripts/build_release_zip.py`：一键将 `plugins/ag-forge/` 打包为根目录直含 `plugin.json` 的 `dist/ag-forge-v2.0.0.zip`（自动排除 `__pycache__` / `*.pyc` 并规范 POSIX `/` 路径）且原子回填真实 SHA-256 至 `marketplace.json`；推送并发布 `v2.0.0` GitHub Release（上传 `dist/ag-forge-v2.0.0.zip`）后即可触发在线市场校验与安装。

---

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
