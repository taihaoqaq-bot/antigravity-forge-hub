---
name: ag-dev-forge
description: 图谱与批处理双引擎驱动的五阶段研发工作流技能：协同内置 ag-forge_fast（agy-fast）批处理加速、CodeGraph 实时代码图谱与 Graphify 跨模态文档 CLI，串联需求定义、影响面切片、TDD 排错、主会话 1x 五轴对抗自检与上下文预算控制（零自定义 Agent，不触发 4x 倍率）。
---

# AG Forge — 图谱增强工程工作流

协同代码图谱、文档/SQL 图谱、五阶段工程纪律与主会话 1x 对抗自检，在控制上下文开销与额度倍率的前提下交付高质量代码。

## 适用与跳过边界

- **适用**：多文件功能开发、跨模块 Bug 修复与重构、架构梳理、带影响面验收的严谨评审。
- **跳过**：单行错别字修改、纯问答、PPT/海报/品牌设计、或仅需诊断客户端宿主维护状态（请直接用 `ag-host-bridge`）。

## 档位 1 上下文预算守则（必守）

1. **窄查询**：单步仅用 `codegraph_explore` 查询当前切片的 **1–2 个符号**，不拉全仓列表。
2. **尊重过期提示（`⚠️`）**：发现源码未同步警告时，直接读对应文件或运行 `codegraph sync`。
3. **表盘触发压缩**：盯紧顶部 `antigravity-context-viewer` 监控条；上下文达 **60%–65%** 或完成单个垂直切片时及时 `/compact`，压缩后由 `rehydrate_after_compact.py` 自动恢复状态。
4. **默认 1x 单 Agent 执行**：严禁主动调用 `define_subagent`、自定义 Agent、并行子代理或 `/swarm`，避免触发 Antigravity 4x 自定义代理倍率与多实例成倍损耗。

## 五阶段渐进式流程（按需读取对应参考）

1. **侦察（Define）** — 双轨分工速查见 [04-graph-recipes.md](./references/04-graph-recipes.md)，批处理路由见 [05-agy-fast-routing.md](./references/05-agy-fast-routing.md)。
   - 先利用 `SessionStart` 注入的极速工作区快照定位目录结构；2+ 文本/正则/glob/git 查询打包用 `batch_search`，>800 行未知文件用 `quick_outline`/`read_slices`。
   - 文档/SQL/ADR 先看 `graphify-out/GRAPH_REPORT.md` 或跑 `./scripts/graphify_cli.py`（`section`/`query`/`explain`）。
   - 代码实现与动态派发路径优先查询 `codegraph_explore`。
2. **规划（Plan）** — 详情见 [01-spec-and-plan.md](./references/01-spec-and-plan.md)。
   - 修改公共符号前必须先跑 `codegraph impact` / `graphify_cli.py affected` 评估爆炸半径，再按依赖拓扑切分垂直切片。
3. **实现与排错（Build）** — 详情见 [02-tdd-and-debug.md](./references/02-tdd-and-debug.md)。
   - 一次完成一个切片：多处/多文件改动优先用 `apply_edits` 原子批改，多命令并发校验用 `run_checks`（`outputMode: "compact"`）。
4. **验证与 1x 五轴对抗自检（Verify & Adversarial Self-Review）** — 详情见 [03-review-and-antiexcuse.md](./references/03-review-and-antiexcuse.md)。
   - 生成精简影响面与验证证据包：
     ```powershell
     py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\impact_pack.py" --repo . --verify --test-cmd "<定向测试命令>"
     ```
   - **默认在当前主 Agent（1x 费率）内执行五轴对抗自检**：严禁派生自定义评审子代理（防 4x 倍率）；主动切换到零偏见审查视角，对照 `03-review-and-antiexcuse.md` 五轴与反借口清单逐项核查证据包与改动源码并输出 `PASS` / `CHANGES_REQUIRED`。
   - *超大改动零偏见选项（仍为 1x）*：先用 `--out` 保存证据包，执行 `/compact` 清空起草偏见（或新开默认主 Agent 对话）后再逐轴核验。
5. **收尾保鲜（Ship & Sync）**
   - CodeGraph 由系统文件监听自动保鲜；若项目含 `graphify-out/`，收尾执行 `$0` LLM 消耗的增量更新：
     ```powershell
     py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\graphify_cli.py" --cwd . update .
     ```
