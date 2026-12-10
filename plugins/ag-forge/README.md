# AG Forge（Antigravity 全能原生工作台与图谱研发套件）

面向 **Windows Antigravity Desktop / CLI** 的一体式原生研发工作台插件（**v2.3.4**）。将 **CodeGraph / Graphify 双轨知识图谱工程套件**、基于 MIT 开源项目 [**INK-Q/agy-fast**](https://github.com/INK-Q/agy-fast)（`v0.3.4`）深度融合的 **本地批处理加速 MCP、BM25 大日志检索与单进程极速工作区快照**，以及基于 MIT 开源项目 [**Agy Powertools**](https://github.com/WhiteBr1ck/agy-powertools) 深度融合重构的**原生界面增强、13 语本地化、Prompt Cache 保鲜倒计时与任务周额度占比、精选护眼主题预设、Skill 静态安全体检与 GitHub 体检安装、概览额度/价格整合看板、速率弹窗推理强度拉伸条、小米澎湃 OS 4 状态荧光与免 TUN 零黑窗直启代理**合而为一，通过单一跨机运行时总线（`scripts/ag-run.cmd`，内置 `doctor` / `search-log`、运行时缓存与 Node `>=22.13` 门禁）与纯 Node 核心链路实现零 Python 依赖开箱即用，免去多插件并行配置与冲突隐患。

---

## 核心能力全景

- **内置 `agy-fast` 批处理加速引擎（`ag-forge_fast` MCP + `SessionStart` 极速快照）**：原生融合 MIT 开源项目 [`INK-Q/agy-fast`](https://github.com/INK-Q/agy-fast)（`v0.3.4`），提供 5 个 `eager` 批处理工具（`batch_search`、`quick_outline`、`read_slices`、`apply_edits`、`run_checks`）与每会话 `<=1500B` 工作区冷启动快照，通过跨机零硬编码脚本自动运行并内置 `PreToolUse` 宿主安全红线（如检测到本机仍启用独立版 `agy-fast` 会自动提示并礼让快照防重复）。
- **原生工作台与 13 语界面增强**：左侧栏原生 **AG Forge** 入口（`概览`、`图谱与工作区`、`请求`、`错误`、`设置`）；将订阅套餐与总额度放在概览首页热力图上方、模型价格参考放在概览底部；支持简/繁中文等 13 种界面语言翻译、紧凑排版、阶段进度汇报、全文检索与原位编辑。
- **速率弹窗推理强度拉伸条、对话累计 Token 与 Prompt Cache 保鲜倒计时**：保留 **100% 原生模型选择菜单不接管**；输入框旁展示上下文圆环、吞吐速率图标（点开后可在「近期吞吐趋势」下方直接拖拽、滚轮或按键调节推理强度，含 4 级极光与 6 向粒子爆发及 Orchestrator 混合模式直切）、`5 小时 + 周限额` 同心双环（`composerQuotaWindow`）以及当前会话累计 Token 按钮（`SessionTokensIcon`，独立显示累计 Token、费用、缓存命中、5 分钟 Prompt Cache 保鲜倒计时与本对话预估周额度占比）。
- **设置页「插件与技能」安全管理与 GitHub 体检安装**：支持一键查看全部已安装插件与多作用域技能（全局独立、工作区、插件自带、系统内置，含同名重复标记），新增复用 `host-guard.mjs` 的**一键静态安全体检**与**从 GitHub 仓库先体检后安装**闭环（扫描远程管道执行、混淆 Base64 PowerShell、敏感凭据读取与宿主机红线，命中高危自动拦截不落盘），同时支持组件展开、打开目录、官方 CLI 启停及安全卸载删除。
- **精选护眼阅读主题预设（`uiThemePreset`）**：在「设置 -> 常规与外观」内置 `官方默认` / `暖纸护眼` / `北欧暮蓝` / `森系柔绿` 4 套零 GPU 负担纯 CSS 变量预设，无侵入且随时一键还原（与自定义 `custom.css` 和谐叠加）。
- **小米澎湃 OS 4 输入框状态荧光（`ComposerStatusAura`）**：纯矢量 SVG + CSS 实现的轻量边框状态光晕——Agent 运行中呈现柔和玫瑰粉呼吸光效，完成瞬间触发翠绿荧光爆发并平滑过渡为平稳荧光绿呼吸，完整适配浅色/深色主题且对非活跃页面自动暂停省电。
- **免 TUN 独立代理与零黑窗直启托管**：无需系统级全局 TUN，支持 HTTP/SOCKS5/HTTPS 独立代理、本机端口一键检测、私网自动绕过与强制 HTTP/1.1；开启免 TUN 后可自动以零黑窗封装托管桌面与开始菜单标准 `Antigravity.lnk`（保留原图标与自定义参数，启动前检测代理端口并在关闭/卸载时无损还原），电脑重启后直接点官方图标一步免 TUN 进门。
- **图谱驱动研发中枢（`图谱与工作区` + Sidecar 快捷中枢）**：
  - 在原生页签或右侧 `AG Forge` 辅助侧栏一键检查 `CodeGraph` / `Graphify` / `post-compact-rehydrate` 状态；
  - 对当前工作区一键执行 `codegraph init --local-only`、`codegraph sync`、`graphify update`（`$0` LLM 消耗）与 `agy plugin validate --strict`；
  - 持久化配置 `SessionStart` 探针开关、建议 `/compact` 阈值（`60%` / `65%` / `70%`）与研发模式（`balanced` / `strict` / `light`）。
- **1x 标准费率工程纪律**：零自定义 `agents/*.md`（`agents: 0`），避免触发 Antigravity 自定义子代理 `4x` 额度倍率，由默认主 Agent 以 `1x` 费率完成五阶段开发与五轴对抗自检。
- **无损分支会话与宿主安全防护**：内置 `branch-session`（原生 `Fork conversation` 全历史分支）与只读诊断技能 `ag-host-bridge`，配合 `SessionStart` / `PreToolUse` 窄门禁保护宿主机核心文件与客户端进程。

---

## 组件清单

| 组件类型 | 数量 | 说明 |
| :--- | :---: | :--- |
| **Native Workbench & Sidecar** | `1` | 左侧栏完整 `AG Forge` 原生工作台 + `forge-panel` 辅助侧栏快捷中枢 |
| **MCP Server** | `2` | `ag-forge-codegraph`（单工具 `codegraph_explore` 实时代码图谱）+ `fast`（内置 `agy-fast` 5 工具批处理加速引擎） |
| **Skills** | `3` | `ag-dev-forge`（五阶段工作流 + Graphify CLI + `agy-fast` 路由）、`branch-session`（原生会话分支）、`ag-host-bridge`（只读宿主诊断桥） |
| **Custom Agents** | **`0`** | 零自定义 Agent，严守 `1x` 标准额度费率 |
| **Rule** | `1` | `rules/AGENTS.md`（`<= 1,024` UTF-8 字节）：图谱与批处理路由、上下文预算、干净遥测排版、原生分支与宿主红线 |
| **Hooks** | `2` | 纯 Node 单进程二合一 `SessionStart`（工作区极速快照 + 健康探针合并输出，冷启动提速 ~38%）+ 纯 Node `PreToolUse` 安全护栏（零 Python 依赖，同步覆盖内置工具与 `apply_edits` / `run_checks`） |

---

## 从旧版 `Agy Powertools` 平滑迁移

`AG Forge v2.3.4` 已将原独立插件 **Agy Powertools** 与 **agy-fast** 的核心能力完整融合，**无需继续同时开启多套插件**：

1. **防冲突自动礼让机制**：若本机仍启用旧版 `agy-powertools`，`AG Forge` 启动时会自动让出 CDP 页面注入与代理启动循环（仅运行安全的工具链 Sidecar，并在辅助侧栏给出明确提示），确保零双注入冲突。
2. **零配置迁移与 3 秒自动接管**：
   - 首次启动会自动将 `%USERPROFILE%\.gemini\antigravity\plugin_data\agy-powertools\settings.json` 中的代理、状态荧光、5h/周额度及界面语言等配置迁移至 `plugin_data/ag-forge/settings.json`（并锁定关闭上游自动更新覆盖开关）。
   - 前往 Antigravity **「自定义 → 插件 → Agy Powertools」** 关闭或卸载旧版后，`AG Forge` 将在 **3 秒内自动无缝接管**全部原生面板与增强能力。

---

## 常用命令速查

- **初始化当前代码库 CodeGraph 索引**：`codegraph init --local-only`
- **增量更新文档 / SQL / PDF 图谱（$0 LLM 消耗）**：
  `py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\graphify_cli.py" --cwd . update .`
- **执行纯 Node 一键自检（零 Python 依赖）**：
  `"$env:USERPROFILE\.gemini\config\plugins\ag-forge\scripts\ag-run.cmd" doctor`
- **按关键词本地 BM25 检索大日志 / 溢出文件**：
  `"$env:USERPROFILE\.gemini\config\plugins\ag-forge\scripts\ag-run.cmd" search-log <logFile> "<query>"`
- **执行只读宿主健康诊断**：
  `py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-host-bridge\scripts\host_doctor.py"`
- **严格校验本插件**：
  `agy plugin validate --strict "$env:USERPROFILE\.gemini\config\plugins\ag-forge"`

---

## 开源协议与致谢

本插件以 **MIT License** 开源发布，内部原生运行时桥接、统计看板、本地化、代理及分支能力基于 MIT 开源项目 [**WhiteBr1ck/agy-powertools**](https://github.com/WhiteBr1ck/agy-powertools)（`Copyright (c) 2026 WhiteBr1ck and contributors`）深度融合重构，内置批处理 MCP 加速与极速会话快照融合自 MIT 开源项目 [**INK-Q/agy-fast**](https://github.com/INK-Q/agy-fast)（`Copyright (c) 2026 agy-fast contributors`）；完整第三方开源许可声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
