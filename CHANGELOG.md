# 更新日志（Changelog）

本文件记录 **Antigravity Forge Hub** 的重要版本变更与升级说明。

## [v2.5.0] - 2026-12-25

### Changed & Slimmed（全面去重 Antigravity v2.18-v2.43.1 原生能力，再净删 29.6k 行代码与 18 个退役模块）
- **移除客户端原生 DOM 汉化劫持，回归极简面板双语（`lib/native-i18n.js` + `lib/settings.mjs` + `lib/launcher.mjs` + `lib/updates.mjs` + `lib/sidecar-ui.mjs`）**：
  - 随着 Antigravity `v2.43.1` 原生简体中文全面生效（`chrome.i18n.getUILanguage() === "zh-CN"`），物理删除 133 KB 原生 DOM 词典、`MutationObserver` / `TreeWalker` 遍历、`lib/zh-tw.mjs`、`lib/locales/`、`swarmI18nSource` 与 `nativeContextMenu` 内部闭包 Hook；
  - 将 `lib/native-i18n.js` 重写为 2.8 KB 纯插件自身面板简/英双语辅助（零客户端 DOM 侵入，自动兼容旧配置 `zh-TW` 映射为 `zh-CN`）。
- **物理移除 10 大与 Antigravity 原生重复/冲突的功能模块与 Beta 冗余套件（再净减约 29,668 行，插件体积 4.45 MB -> 3.09 MB）**：
  - 移除每轮用时双显冲突（`timing` / `toolDetails` / `Completion`），交还客户端原生 `已工作 Xs`；
  - 移除阶段汇报 Prompt 注入与 `segment` 内部闭包 Hook（`stageUpdates`），全插件高危内部闭包 Hook 从 3 个缩减至仅剩 **1 个（`resolve`）**；
  - 移除原生搜索弹窗劫持（`sessionSearch` / `lib/transcript-search.mjs`），交还原生 `Ctrl+K` 全文检索；
  - 移除外部子智能体套件与右侧栏劫持（`externalSubagents` / `lib/external-agent.mjs` / `lib/external-compaction.mjs` / `lib/worker-process.mjs` / `scripts/external-agent-mcp.mjs` / `SubagentWorkspaceView`），并将 `lib/codex-bridge.mjs` 从 90.6 KB 瘦身为 3.6 KB 无子进程纯本地 rollout 额度读取器；
  - 移除自动允许权限模拟点击（`autoAllow` / `lib/native-auto-allow.mjs`）、重复内置插件与技能管理页（`lib/extensions-manager.mjs` / `lib/skill-auditor.mjs`）、自定义字体与自定义 CSS 注入（`lib/native-fonts.js` / `custom.css`）、切换会话强制保持概览与标题栏未读篡改（`keepOverviewOpen` / `taskbarBadge`）、重复粘贴拦截（`lib/native-composer-drop.mjs` / `pasteCollapse`）、`native-client.js` 残留的 5 个 `fork*` 死函数，以及整套未启用的 Beta 翻译/意图预测/自定义 AI 供应商模块（`lib/native-beta-ai.js` / `lib/ai-provider.mjs` / `lib/ai-providers-store.mjs` / `lib/translator.mjs` / `lib/conversation-title-translator.mjs` / `lib/intent-predictor.mjs`）；
  - 设置页分类由 7 项精简为 5 项（常规与外观 / 动效与交互 / 统计与增强 / 账号与网络 / 系统与维护），完整保留 3D 状态球任务进度、1M 上下文上限、输入框状态荧光（运行红/空闲绿）、速率码表与推理强度拉伸条、5h/周双环额度与累计 Token/缓存保鲜倒计时、右上角快捷概览、免 TUN 代理与双轨图谱批处理加速链。

### Added（原生上下文圆环防双显礼让与回归测试强化）
- **输入框上下文圆环自动礼让（`lib/native-ui.js`）**：新增 `hasNativeContextIndicator`，检测到客户端原生 `设置 > 外观 > 高级设置` 中的 `[data-testid="context-usage-indicator"]` 已启用时自动隐藏插件自身上下文圆环，杜绝双圆环重叠，同时保持速率、推理拉伸条、双环额度与累计 Token 正常显示。
- **回归门禁更新（`scripts/check_repo_quality.mjs` + `tests/static-scope-and-docs.test.mjs` + `tests/v230-modules.test.mjs` + `tests/v233-compat-patches.test.mjs`）**：新增退役符号与配置键零残留校验、单闭包 Hook（`resolve`）约束、防双圆环礼让校验与 5 分类设置页渲染无异常测试。

## [v2.4.0] - 2026-12-24

### Added & Compatible（Antigravity v2.40-v2.43.1 全兼容、Gemini Helium 支持与原生语言礼让）
- **全面适配 Antigravity v2.40-v2.43.1 客户端内核（`lib/native-host.mjs` + `lib/native-cache.mjs` + `lib/native-bindings.js` + `lib/native-ui.js`）**：
  - 兼容 v2.40/v2.41+ 切换至本机 `http://127.0.0.1` / `localhost` 与 `https://` 双协议回环源（严格拒绝非回环域），修复页面 target 识别与主包读取失败；
  - 兼容 `CompactTooltip` 组件重命名与最新侧栏内部结构，新增兼容性失败计数与断路器（`__agyCompatibilityBlocked` / `recordCompatFailure`），防止客户端版本演进时陷入重复注入循环；
  - 补全 v2.43 新增 UI 词条与动态模式翻译，并支持检测 `chrome.i18n.getUILanguage()`：当客户端已启用匹配的原生界面语言时自动礼让，杜绝重复 DOM 改写。
- **支持 Gemini Helium 与无版本号模型归并计费（`lib/pricing.mjs` + `lib/dashboard.mjs`）**：补齐 `gemini-4-helium` 官方基准费率与 `Orchestrator (Gemini 4 Helium)` / `Orchestrator (Helium)` 看板归并规则，并将 `gemini-(carbon|argon|neon|helium|hydrogen)` 无版本号显示名统一映射至对应 `gemini-4-*` 定价条目。

### Changed & Slimmed（彻底移除 5 大原生重复冲突模块与 10 份外语巨包，净减 41k+ 行）
- **移除与 Antigravity 原生能力重叠的 5 大冲突模块（`lib/native-ui.js` + `lib/native-panels.js` + `lib/settings.mjs` + `lib/native-host.mjs` + `lib/package.mjs`）**：
  - 从源码底层彻底移除 `theme-presets`（护眼主题预设）、`native-sidebar-monitor`（左侧栏状态分组与流光）、`branch-session` / `fork-session` / `responseBranch`（独立分支技能与按钮）、`keepTurnOutline`（对话轮次大纲）、`efficientIO` 以及 `OverviewPinButton` / `composerWorkingBeam` / `composerQuotaHalo` 及其遗留 WebGL Shader 与死 CSS 样式，统一交还 Antigravity 官方原生主题、原生 `Fork conversation`、原生侧栏与原生大纲；
  - 修复精简过程中引发的 `ReferenceError: overviewHostPanel is not defined` 作用域回归，并同步清理 `package.mjs` 打包清单（补全 `fast/`、`scripts/ag-run.cmd`、`lib/host-guard.mjs`、`lib/session-hook.mjs` 并移除已删除的旧 Python Hook 名称）。
- **语言包极致瘦身为简/繁/英三语（`lib/locales/index.mjs` + `lib/native-i18n.js` + `scripts/check_repo_quality.mjs`）**：下线 10 份高体积外语包与对应格式化死分支，保留 `zh-CN` / `zh-TW` / `en` 三语核心词库，显著降低插件体积与渲染进程加载开销；同步更新全仓文档、`plugin.json`、`package.json`、`marketplace.json` 与 `SECURITY.md` 去除全部过时描述。

### Fixed（Windows `agy-node.exe` 中文路径韧性自愈与批处理/诊断全链路加固）
- **根治原厂 `agy-node.cmd` 在中文/非 ASCII 用户路径下的解析故障（`host/maintain.ps1` + `lib/lifecycle.mjs` + `lib/forge-doctor.mjs` + `skills/ag-host-bridge/scripts/host_doctor.py`）**：
  - 自动探测 `%APPDATA%\Antigravity\bin\agy-node.exe` 与 `agy-node.cmd` 健康状态，当检测到非 ASCII 用户目录、损坏/旧版 `agy-node.exe` 或 `agy-node.cmd` 报错（如 `'ELECTRON_RUN_AS_NODE' is not recognized`）时，自动从 `%AG_TOOLS_ROOT%\codegraph\current\node.exe` 或纯 ASCII 路径独立 `node.exe`（`>=22.13`）原子复制部署为 `agy-node.exe`（客户端重启不覆写，含符号链接拦截与部署后校验失败清理）；
  - 修复 `host_doctor.py` 在 `py -X utf8` 下读取中文 Windows GBK 报错触发 `UnicodeDecodeError` 的阻断缺陷，补充 `encoding="utf-8", errors="replace"`、`CREATE_NO_WINDOW`、路径字符校验与 `>=22.13` 版本门控；
  - 修复 `host/maintain.ps1` 在 Windows PowerShell 5.1 / pwsh 7 下带空格路径被 `cmd.exe` 引号截断及损坏 `agy-node.exe` 穿透误判的问题，并清理存量中点字符；
  - 加固 `scripts/ag-run.cmd`、`scripts/run-python-hook.cmd` 与 `scripts/relaunch-antigravity.cmd`：统一转为严格 **CRLF** 行尾与 `DisableDelayedExpansion`，在探活子程序内通过 `setlocal`/`endlocal` 隔离 `ELECTRON_RUN_AS_NODE` 泄漏，升级已验证缓存标记为 `cmd2|` 使旧版脏 `cmd|` 缓存自动重探自愈，并完善重启器逐级降级链。
- **新增全量静态作用域与文档一致性回归门禁（`tests/static-scope-and-docs.test.mjs` + `tests/agy-node-resilience.test.mjs` + `tests/v233-compat-patches.test.mjs`）**：新增全文件自由变量与同作用域 TDZ 静态扫描回归测试（杜绝误删声明引发前端黑屏崩溃）、文档/清单死引用校验，以及 `agy-node` GBK 容错、脏缓存自愈、损坏 `.exe` 触发与 Gemini Helium 归并单元测试。

## [v2.3.7] - 2026-12-10

### Fixed（彻底根除右上角快捷概览按钮与第三方按钮来回交错闪烁）
- **标题栏锚位防抢位重排（`lib/native-ui.js`）**：优化 `renderRoot` 对 `titlebar-quick` 的位置判定——当 `AG Forge` 快捷概览按钮已在同一父容器且位于目标锚点（`titlebar-more-actions`）之前时，不再反复调用 `insertBefore` 争抢紧邻槽位，从底层彻底消除与其他扩展标题栏按钮的 DOM 乒乓交错闪烁，无需任何第三方 CSS 屏蔽。

## [v2.3.6] - 2026-12-10

### Restored & Kept Clean（恢复 AG Forge 右上角快捷概览入口并保持零第三方屏蔽纯净架构）
- **恢复 `AG Forge` 右上角「快捷概览」按钮与设置开关（`lib/native-panels.js` + `lib/native-ui.js` + `lib/settings.mjs`）**：完整恢复 `QuickPopover` 组件、标题栏 `titlebar-quick` 挂载与设置页「标题栏快捷概览」开关（`titlebarQuickPanel` 默认开启，可随时在设置页关闭）。
- **保持零第三方 CSS 屏蔽规则与非运行态常驻荧绿光晕（`lib/native-ui.js`）**：继续保持零第三方 CSS 屏蔽 hack 的纯净原生边界，并完整保留输入框未运行时常驻柔和荧绿色呼吸光晕（`ComposerStatusAura`）。

## [v2.3.5] - 2026-12-10

### Changed & Cleaned（底层架构净化：彻底移除快捷概览组件与第三方 CSS 屏蔽规则）
- **从底层彻底删除 `QuickPopover` 与 `titlebarQuickPanel` 全套代码（`lib/native-panels.js` + `lib/native-ui.js` + `lib/settings.mjs`）**：不再仅通过开关关闭，而是彻底移除右上角标题栏快捷概览组件、全部 `.pt-qp*` 样式、角标存储钩子、挂载分支与配置项（净删除约 480 行冗余代码），保持插件架构干净精简，根除标题栏锚点争抢。
- **撤除临时第三方 CSS 屏蔽规则，回归纯净原生边界（`lib/native-ui.js`）**：移除 `v2.3.4` 临时引入的 `data-agy-forge-clean-chrome` 样式覆盖，确保 `AG Forge` 自身零 CSS 屏蔽 hack、仅负责自身原生增强；完整保留非运行态（空闲与任务完成后）输入框常驻荧绿色呼吸光晕（`ComposerStatusAura`）。
- **回归测试更新（`tests/v233-compat-patches.test.mjs`）**：新增 `v2.3.5` 纯净架构门禁测试，断言核心文件彻底不含 `QuickPopover`、`titlebarQuickPanel`、`.pt-qp*` 及第三方 CSS 屏蔽选择器。

## [v2.3.4] - 2026-12-10

### Changed & Fixed（界面去重净化与非运行态常驻荧绿光晕）
- **清理输入框下方重复统计栏与右上角冗余/冲突控件（`lib/native-ui.js` + `lib/native-panels.js`）**：启用 AG Forge 时通过可逆作用域属性 `data-agy-forge-clean-chrome` 自动隐藏第三方重复注入的底部统计栏（`#composer-status-bar`）、右上角模型/额度/速度/倍率监控胶囊（`#ag-context-meter`、`#ag-om-main-capsule-host`）及与快捷入口抢位的分享按钮（`#ag-topbar-share-btn`）；同时移除 AG Forge 自身的右上角标题栏快捷概览入口，彻底解决右上角按钮反复跳转问题。
- **输入框非运行态常驻荧绿色光晕并屏蔽彩色循环（`lib/native-ui.js` + `lib/native-panels.js`）**：屏蔽第三方彩色循环光环（`.ag-composer-glow-canvas` / `.ag-composer-glow-fallback`），并调整澎湃状态荧光逻辑，使其在未运行（含空闲新会话及任务完成后）始终柔和萦绕荧绿色呼吸光晕，运行中保持淡红色荧光。

## [v2.3.3] - 2026-12-10

### Added & Fixed（Antigravity v2.39.0 全面适配补丁包 P1 + P2）
- **原生系统右键菜单全语言汉化（`lib/native-bindings.js` + `lib/native-host.mjs` + `lib/native-ui.js`）**：新增 `nativeContextMenu` 绑定与 Electron `showContextMenu` 递归拦截包装（含 `&` 快捷键转义安全处理），补齐 Antigravity v2.39+ 系统原生右键菜单的多语种翻译。
- **新版起始页欢迎语、角色卡片与 13 语分支菜单词库补全 + 流式扫描降载（`lib/native-i18n.js` + `lib/locales/index.mjs` + `lib/locales/*.mjs` + `lib/zh-tw.mjs`）**：完整补齐 v2.38+/v2.39 起始页静态/个性化欢迎语、14 张角色模板卡片以及 7 条新版 Git Worktree 分支菜单词条（覆盖全部 13 种语言）；重写 `localizer` 的 `TreeWalker` 剪枝、跳过 `responseBody` 流式正文扫描并在英文/关闭态自动断开 `MutationObserver`，显著降低长对话流式输出 CPU 占用。
- **闭包 Hook 与额度缓存异常加固 + Windows 重启防误杀（`lib/native-host.mjs` + `lib/native-client.js` + `lib/native-ui.js` + `lib/launcher.mjs` + `lib/relaunch-worker.mjs` + `scripts/launch-windows.mjs`）**：新增 `readCachedNativeQuotaSummary` 区分实时与缓存额度快照（缓存快照不污染历史采样也不误触发自动切号）、在健康检查中透出 `renderHealthy` 与 `scopeHookFailure`；为 Windows 重启工作进程启用 `AGY_RELAUNCH_DETACH_SELF` 双层脱离（double-fork）并清洗大小写混排代理环境变量，防止切号/重启时被 Antigravity 2.38/2.39 `taskkill /T /F` 误杀。
- **辅助面板隐藏停轮询与死端口退避（`lib/sidecar-ui.mjs`）**：隐藏面板时自动暂停 `/api/status` 后台轮询，连续失活达阈值自动退避停止，窗口重新可见、聚焦或手动操作时即时恢复。
- **适配 v2.39 `update_focus` 进度与并行工具追踪（`lib/database.mjs` + `lib/session-parser.mjs` + `lib/progress.mjs` + `lib/native-client.js` + `lib/native-panels.js` + `lib/native-ui.js`）**：支持解析 `update_focus` 聚焦状态并展示于任务进度面板，按 `toolCallId` 精确关联并行工具耗时、屏蔽 `update_focus`/`update_steps` 元工具对活跃工具的遮蔽，并去除展开态重复工具徽章。
- **侧栏监控子菜单修复与 v2.39 原生槽位对齐（`lib/native-ui.js` + `lib/native-sidebar-monitor.js`）**：修复侧栏监控右键子菜单失焦提前关闭、允许运行中会话归档、补充 `execCommand('copy')` 回退修复复制会话 ID 失败，并将监控分组槽位对齐 Antigravity v2.39 原生侧栏间距与高度。
- **定价细分与额度估算边界修复（`lib/pricing.mjs` + `lib/quota.mjs` + `lib/native-panels.js` + `lib/locales/index.mjs`）**：补充 Gemini Flash / Flash Lite 官方基准费率并防止前缀误匹配；允许少量未定价请求（`partialPricing`）仍基于已定价部分推算周额度并附悬浮提示，不再退化为 `-`；新增 100% 满额重置周期钳制（`fullMarker`），消除跨周期历史漂移。
- **单元测试扩充（`tests/v233-compat-patches.test.mjs`）**：新增 6 组专项测试覆盖全部 P1 + P2 补丁核心逻辑。

## [v2.3.2] - 2026-12-10

### Fixed（紧急适配 Antigravity v2.39.0 闭包打包与额度接口迁移）
- **适配 Antigravity v2.39.0 Closure-IIFE 闭包打包（`lib/native-scope-bridge.mjs` + `lib/native-bindings.js` + `lib/native-host.mjs` + `lib/native-client.js` + `lib/native-ui.js`）**：新增基于 Node 24 安全的单次 CDP `Debugger.evaluateOnCallFrame` 闭包作用域桥接与安全 trampoline 挂接引擎（兼容 MIT 开源上游 `WhiteBr1ck/agy-powertools` 适配方案并保留 AG Forge 专属 `/ag-forge` 路由、缓存保鲜、护眼主题与技能安全体检），彻底修复升级至 Antigravity v2.39.0 后全部 26 项原生组件绑定缺失导致无法自动汉化与界面不启动的问题，同时 100% 向下兼容 Antigravity v2.38.0 及更早版本。
- **启动挂接快路径与绑定提示缓存（`lib/native-cache.mjs` + `lib/native-host.mjs`）**：升级 `declaredNativeNames` 支持 `function`/`function*` 声明解析与 `format: 2` 缓存；新增按 `sourceHash` 与 `bindingsHash` 强校验的绑定提示缓存与单次断点快路径 `bridgeAndHookClosedBundleScope`，并引入冷启动渐进探活与 CDP 并行初始化显著加快挂载速度。
- **适配 Antigravity v2.39.0 额度接口迁移（`lib/native-client.js` + `lib/native-ui.js`）**：支持 `retrieveUserQuotaSummary` 迁移至 `core.cloudCodeService`（布尔参数）及 Redux `modelQuotaApi` 缓存的多级回退，恢复右侧概览面板、输入框额度双环与多账号额度同步。
- **补齐单元测试（`tests/native-scope-bridge.test.mjs`）**：新增 6 组专项测试覆盖闭包导出、单次断点快路径、失败回滚、提示缓存校验与全量 `nativeSource` 语法验证。

## [v2.3.1] - 2026-12-06

### Changed（免 TUN 启动体验优化与溯源诊断增强）
- **免 TUN 启动器按开机周期记忆直连选择（`scripts/launch-windows.mjs`）**：坚持开机零自启、代理端口已就绪时静默毫秒直进；仅在用户主动打开客户端且本地代理端口未监听时弹窗提醒一次，并更新中文提示说明各按钮后果与设置页关闭路径。选择「否（直连）」后按 Windows 本次开机周期（`bootEpochMs` + `uptime`）持久化脱敏状态至 `proxy-boot-choice.json`，同一次开机周期内再次启动自动跳过 3.5 秒等待与弹窗直接直连；若中途开启代理软件则自动无感恢复免 TUN 并清除记忆，重启电脑后自动重置恢复默认免 TUN 检测。
- **轻量启动溯源日志与 `doctor` 诊断集成（`scripts/launch-windows.mjs` + `lib/forge-doctor.mjs`）**：非 `--dry-run` 启动自动滚动记录最近 30 条脱敏 JSONL 溯源日志至 `plugin_data/ag-forge/launcher-trace.log`（含时间、`pid` / `ppid`、`uptimeSec` 与决策结果）；`scripts/ag-run.cmd doctor [--json]` 同步展示当前开机周期直连覆盖状态与最近一次启动记录。
- **单元测试扩充（`tests/notun-launcher.test.mjs`）**：新增 3 组测试完整覆盖开机周期判定、同周期免弹窗直连、换端口失效、打开代理自动切回、重启重置、取消不落盘与溯源日志脱敏裁剪（全套单测扩充至 28 项）。

## [v2.3.0] - 2026-12-05

### Added（原创自研高价值增强与阅读体验升级）
- **Prompt Cache 5 分钟保鲜倒计时与任务级周额度占比估算（`lib/cache-ttl.mjs`）**：在「对话 Token 用量」弹层新增实时 5 分钟缓存保鲜窗口倒计时（温热 / 即将冷却 / 已冷却三态语义色，非活跃页与冷却后自动停止计时零空转）以及基于观测配额样本校准或基准预算的「本对话周额度占比」估算，帮用户在长会话中直观避免缓存过期重算。
- **本地零依赖 BM25 大日志 / 溢出文件二次检索（`lib/spill-index.mjs`）与纯 Node 统一诊断命令（`lib/forge-doctor.mjs`）**：通过统一总线新增 `scripts/ag-run.cmd search-log <file> <query> [--json]`（仅提取高分匹配上下文窗口，不撑爆主对话上下文）与 `scripts/ag-run.cmd doctor [--json]`（一键核查 Node 版本门禁、运行时缓存、核心模块、免 TUN 快捷方式、代理连通性与图谱工具链状态），并同步更新 `05-agy-fast-routing.md` 路由速查。
- **Skill 静态安全体检与 GitHub 仓库先体检后安装闭环（`lib/skill-auditor.mjs` + `lib/extensions-manager.mjs`）**：复用 `host-guard.mjs` 宿主机防误操作红线并扩展远程管道执行（`curl|sh` / `irm|iex`）、Base64 混淆 PowerShell、本机敏感凭据读取与动态执行检测；在设置页「插件与技能」面板支持对所有已安装技能一键「安全体检」（展示绿/黄/红分级徽章与命中源码行）以及粘贴 `https://github.com/<owner>/<repo>` 链接隔离拉取、强制静态体检通过后自动安装（命中高危默认拦截不落盘，支持代理透传与全局/工作区作用域）。
- **精选护眼阅读主题预设（`lib/theme-presets.mjs` + `uiThemePreset` 设置项）**：在「设置 -> 常规与外观」内置 `官方默认`、`暖纸护眼`、`北欧暮蓝`、`森系柔绿` 4 套纯 CSS 变量叠加预设，零 GPU 负担、无侵入、随时一键还原，且自定义 `custom.css` 始终保留最高覆盖优先级。
- **完整单元测试覆盖**：新增 `tests/v230-modules.test.mjs` 并在 `tests/ag-run-bus.test.mjs` 补充 `doctor` 与 `search-log` 真实 CLI 总线集成测试。

## [v2.2.1] - 2026-12-05

### Added（工程化与自动化）
- **仓库正式单元测试套件（`tests/`）**：新增 5 组原生 `node:test` 零依赖测试，全面覆盖 `host-guard.mjs`、`session-hook.mjs`、免 TUN 启动与重启白名单、`extensions-manager.mjs` 安全移除以及 `ag-run.cmd` 总线缓存与多参数透传。
- **GitHub Actions CI 与自动化发布工作流**：新增 `.github/workflows/ci.yml`（`windows-latest` 自动执行 `scripts/check_repo_quality.mjs` 全量语法/13 语 locale 覆盖率/合规门禁、`node --test`、PowerShell AST 校验与试构建打包）和 `.github/workflows/release.yml`（推送 `v*` 标签自动通过测试、可复现打包并发布 GitHub Release 上传资产）。
- **新增安全说明文档（`SECURITY.md`）**：明确将 `host-guard.mjs` 定位为“防误操作护栏”而非安全隔离边界，透明说明本机 CDP 调试端口（`--remote-debugging-port=0`）风险与一键关闭方法，以及凭据和缓存文件的本地落盘边界。

### Changed（总线优化与结构去重）
- **精简与加固 `scripts/ag-run.cmd`**：新增 `%LOCALAPPDATA%\ag-forge\runtime.cache` 本地缓存避免每次 Hook 重复 `where` 探测；新增 **Node `>=22.13` 版本门禁**（跳过系统旧版 Node 并回退至 `agy-node`/`Antigravity.exe`，同时在 `forge-paths.mjs` 与 `main.mjs` 接入 `assertNodeVersion()`）；支持 `AG_FORGE_NODE` 显式覆盖；合并 7 个重复分支为统一执行出口并解除 `%1..%9` 的 9 参数上限。
- **比特级可复现发行打包**：升级 `scripts/build_release_zip.py` 固定归档条目时间戳与权限位，确保本地与 CI 构建的 ZIP 哈希完全一致。
- **清理重复技能目录**：移除根目录重复副本 `skills/ag-host-bridge/`，`install.ps1` 单一复用插件内置的 `plugins/ag-forge/skills/ag-host-bridge/`。

### Security（护栏加固）
- **`host-guard.mjs` 增强**：新增对 PowerShell `-EncodedCommand`/`-enc` 混淆执行以及结合受保护路径/杀进程意图的 `iex` / `Start-Process` 间接执行检测；支持环境变量 `AG_FORGE_GUARD_FAIL_CLOSED=1` 在无可用 Node 运行时切换为严格拒绝模式。

## [v2.2.0] - 2026-12-05

### 内置融合 `INK-Q/agy-fast` 与单一总线 / 纯 Node 内嵌架构重构
- **原生内置融合 `INK-Q/agy-fast`（`v0.3.4`，MIT）**：在 `plugins/ag-forge/fast/` 内置零依赖批处理加速 MCP 服务器与极速工作区快照，`mcp_config.json` 新增 `"fast"` 服务器（5 个高频工具 `batch_search`、`quick_outline`、`read_slices`、`apply_edits`、`run_checks` 默认 `eager: true`），显著减少多文件查改回合与 Token 消耗；支持旧版独立 `agy-fast` 共存检测与自动礼让，并禁用上游自动更新覆盖。
- **跨机引导层 5 合 1（`scripts/ag-run.cmd`）**：将原先分散的 5 份引导脚本收敛为单一跨机运行时总线 `scripts/ag-run.cmd`（支持 `sidecar` / `fast-mcp` / `hook-session` / `hook-guard` / `codegraph-mcp` 统一调度），自动适配 `%AG_TOOLS_ROOT%`、系统 `PATH`、官方 `agy-node` 与 `Antigravity.exe`（`ELECTRON_RUN_AS_NODE=1`），并保留 6 行向后兼容垫片 `run-python-hook.cmd` 保证老会话热升级平滑不中断。
- **`SessionStart` 二合一单进程融合（冷启动提速 ~38%）**：新增纯 Node 单进程引擎 `lib/session-hook.mjs` 并抽离零依赖叶模块 `lib/forge-paths.mjs` 避免拉起多语词库，单次进程内合并生成「工作区极速快照 + AG Forge 图谱/维护探针」1 条紧凑系统消息，实测冷启动耗时从双进程 `~303 ms` 降至 **`~186 ms`**。
- **`PreToolUse` 安全护栏纯 Node 化并复用到全插件（`lib/host-guard.mjs`）**：将宿主防误杀与防篡改护栏重写为零依赖纯 Node 模块 `lib/host-guard.mjs`，彻底消除核心常驻链路对 Python 的依赖（无 Python 的陌生电脑亦可 100% 运行安全护栏），同步覆盖 `apply_edits`、`run_checks` 与 `call_mcp_tool` 转发调用，并复用到 `extensions-manager.mjs` 形成单一安全真相源。
- **规则与工作台升级**：精炼更新 `rules/AGENTS.md`（`925` 字节 <= 1,024）并新增 `skills/ag-dev-forge/references/05-agy-fast-routing.md` 路由速查；工作台概览引擎条与「图谱与工作区」新增 **Fast 批处理加速** 状态指示与完整 MIT 第三方许可致谢。

## [v2.1.1] - 2026-12-05

### 免 TUN 零黑窗直启托管与全场景跨机环境零依赖适配
- **免 TUN 自动托管桌面与开始菜单标准快捷方式**：新增纯 ASCII 零黑窗封装 `scripts/launch-windows-silent.vbs` 与 `launcher.mjs` 快捷方式托管引擎（`inspectManagedWindowsShortcuts` / `syncManagedWindowsShortcuts`），开启免 TUN 时自动无感接管标准 `Antigravity.lnk`（完整备份原始属性并透传 `--disable-gpu`、`--lang=zh-CN` 等参数），电脑重启后直接双击官方图标即可一步免 TUN 进门，关闭免 TUN 或卸载时 100% 无损还原；支持设置页实时查看托管数量与一键同步。
- **启动前代理端口探测与稳连增强**：在 `launch-windows.mjs` 中新增本地代理端口快速检测（正常毫秒直过、开机抢跑短暂等待重试、端口未开弹窗提供重试/直连/取消）；补齐主进程 `NODE_USE_ENV_PROXY=1` 注入与 `relaunch-worker.mjs` 安全参数白名单；默认 `NO_PROXY` 自动包含标准私网段（`127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,172.16.0.0/12`）。
- **彻底去除跨机路径硬编码（开箱适配任意电脑）**：
  - `sidecars/forge-panel/sidecar.json` 改由跨机引导脚本 `run-sidecar.cmd` 自动发现运行时（依次探测 `%AG_TOOLS_ROOT%`、`C:\Tools`、系统 `PATH`、`%APPDATA%\Antigravity\bin\agy-node` 及 `Antigravity.exe` 自身 `ELECTRON_RUN_AS_NODE=1`），纯通过插件市场安装且未装全局 Node / CodeGraph 的新电脑也能即装即用；
  - `mcp_config.json` 改由 `scripts/run-codegraph-mcp.cmd` 动态兼容自定义 `AG_TOOLS_ROOT` 与全局 `codegraph`；
  - `hooks.json` 改由 `scripts/run-python-hook.cmd` 自动适配 `py` / `python` / `python3`（无 Python 环境亦优雅回退不阻断操作），且 `hook_session_probe.py` 在未部署宿主机维护中心的纯插件用户电脑上保持完全静默；
  - `launcher.mjs` 与 `launch-windows.mjs` 支持读取用户自定义安装盘符下的原始 `Antigravity.exe` 路径；同步更新 `host/maintain.ps1` 的 `Repair-Shortcuts` 放行托管快捷方式并保留调试端口参数。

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
