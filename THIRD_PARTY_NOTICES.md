# 第三方组件与开源致谢声明

本仓库以 [MIT 协议](./LICENSE) 开源分发维护脚本、Windows 安装器以及一体式原生插件 `plugins/ag-forge/`。插件内深度融合的 MIT 开源组件均完整保留其原始版权与许可声明（详见 [plugins/ag-forge/THIRD_PARTY_NOTICES.md](./plugins/ag-forge/THIRD_PARTY_NOTICES.md)）。

## 1. 插件内置融合的 MIT 开源项目

| 组件 | 上游仓库 | 协议 | 角色与归属说明 |
| :--- | :--- | :---: | :--- |
| **Agy Powertools** | [`WhiteBr1ck/agy-powertools`](https://github.com/WhiteBr1ck/agy-powertools) | `MIT` | 原生界面注入引擎、13 语本地化、本地用量看板、5h/周额度双环、免 TUN 代理与无损会话分支（`Copyright (c) 2026 WhiteBr1ck and contributors`） |
| **agy-fast** (`v0.3.4`) | [`INK-Q/agy-fast`](https://github.com/INK-Q/agy-fast) | `MIT` | 内置批处理加速 MCP 服务器（`batch_search`、`quick_outline`、`read_slices`、`apply_edits`、`run_checks`）与 `SessionStart` 极速工作区快照（`Copyright (c) 2026 agy-fast contributors`，保留完整 `plugins/ag-forge/fast/LICENSE`） |

## 2. 运行时按需拉取的第三方集成

安装或执行维护脚本（`host/maintain.ps1`）时，下列工具由用户本地环境直接从其官方 GitHub Release 或 PyPI 按各自开源协议下载安装：

| 组件 | 上游仓库 / 包名 | 协议 | 角色与归属说明 |
| :--- | :--- | :---: | :--- |
| 社区中文汉化引擎 | [`antigravity-cn-community/Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) | `MIT` | 主界面中文翻译引擎（对应 `community` 单引擎模式） |
| 顶部监控表盘与免 TUN 核心 | [`elviscjn-cjn/antigravity-context-viewer`](https://github.com/elviscjn-cjn/antigravity-context-viewer) | `MIT` | 顶部 Context Meter 表盘、压缩后复水 Hook、免 TUN 代理模块及纯插件内置汉化（对应 `plugin` 模式） |
| CodeGraph CLI 与 MCP | [`colbymchenry/codegraph`](https://github.com/colbymchenry/codegraph) | `MIT` | 实时代码符号/调用链/影响面图谱与 `codegraph_explore` MCP 服务；注：`host/maintain.ps1` 中的 `Install-CodeGraphFilesSafe` rename-aside Windows 热替换升级逻辑借鉴自其 `MIT` 协议的 `install.ps1` |
| Graphify CLI | [`Graphify-Labs/graphify`](https://github.com/Graphify-Labs/graphify)（PyPI: `graphifyy`） | `Apache-2.0` | 通过 `uv` 安装的跨模态 Markdown / ADR / SQL / PDF 知识图谱命令行工具 |

## 3. 方法论与架构范式借鉴

下列项目的源码与技能文件未直接拷贝进本仓库；本套件的工作流与门禁由作者从零重写，特此向其开源设计理念致谢：

| 上游项目 | 协议 / 性质 | 借鉴的设计思想 |
| :--- | :---: | :--- |
| [`addyosmani/agent-skills`](https://github.com/addyosmani/agent-skills) | `MIT` | 借鉴其渐进式披露 SDLC 门禁、垂直切片规划、五轴 Code Review rubric、反借口表与证据验收纪律，浓缩重构至 `plugins/ag-forge/skills/ag-dev-forge/references/` |
| [`google/elephant-goldfish-model`](https://github.com/google/elephant-goldfish-model) | `Apache-2.0` | 借鉴“大象起草 + 金鱼零偏见对抗评审”范式，融入 `plugins/ag-forge/skills/ag-dev-forge/references/03-review-and-antiexcuse.md`（主会话 1x 费率自检，避免触发自定义 Agent 的 4x 额度倍率） |
| [`udaysharmadev/Gravitas`](https://github.com/udaysharmadev/Gravitas) | 参考范式 | 借鉴“薄 Skill 入口 + 插件根目录 `hooks.json` 窄门禁”架构（针对 Windows `py -X utf8` 与窄工具匹配进行了重构） |
