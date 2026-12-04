# AG Forge（图谱驱动研发套件）

面向 **Windows Antigravity Desktop / CLI** 的图谱增强型研发效率插件，自带原生 **AG Forge** 辅助侧栏控制台，可与 **Agy Powertools** 双原生插件无缝共存。

## 核心能力与组件清单

| 组件类型 | 数量 | 说明 |
| :--- | :---: | :--- |
| **Native Sidecar UI** | `1` | 原生 `AG Forge` 辅助侧栏控制台：实时查看图谱状态、触发工作区索引同步、调节 `1x` 研发模式与压缩阈值、检查双插件共存健康度 |
| **MCP Server** | `1` | `ag-forge-codegraph`：仅暴露 `codegraph_explore` 单工具的实时代码图谱检索（零多余常驻 MCP 税，遥测默认关闭） |
| **Skill** | `1` | `ag-dev-forge`：五阶段渐进式研发纪律 + `Graphify` 文档/SQL/PDF CLI 封装 + 主会话 **1x** 五轴对抗自检协议 |
| **Custom Agents** | **`0`** | 全程不定义、不派生任何自定义 Agent，严格守住 Antigravity **1x 标准额度费率**（绝不触发 4x 倍率） |
| **Rule** | `1` | `rules/AGENTS.md`：图谱优先查询、1x 防倍率、证据门禁与宿主文件红线约束 |
| **Hooks** | `2` | `SessionStart` 极轻启动探针 + `PreToolUse` 窄范围防误删/防杀宿主护栏 |

## 与 Agy Powertools 双原生插件共存

- **Agy Powertools**：负责界面中文汉化、上下文占用与 `5 小时 + 周限额` 双环监控、本地 Token 用量看板、免 TUN 代理。
- **AG Forge**：负责 `CodeGraph` + `Graphify` 双轨知识图谱、五阶段工作流与 1x 防倍率工程规范。
- 两者均以 Antigravity 原生插件及 Sidecar 机制运行，**不修改 `app.asar`**、不冲突全局 `post-compact-rehydrate` 压缩复水钩子，可同时开启长期稳定使用。

## 常用工作区命令

- **初始化当前代码库 CodeGraph 索引**：`codegraph init --local-only`
- **增量更新文档 / SQL / PDF 图谱（$0 LLM 消耗）**：`py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\graphify_cli.py" --cwd . update .`
- **严格校验插件清单**：`agy plugin validate --strict "$env:USERPROFILE\.gemini\config\plugins\ag-forge"`
