---
name: ag-dev-forge
description: 图谱驱动的五阶段研发工作流技能：协同 CodeGraph 实时代码图谱与 Graphify 跨模态文档 CLI，串联需求定义、影响面切片、TDD 排错、金鱼只读五轴评审与档位 1 上下文预算控制。
---

# AG Forge — 图谱增强工程工作流

协同代码图谱、文档/SQL 图谱、五阶段工程纪律与零上下文验收，在控制上下文开销的前提下交付高质量代码。

## 适用与跳过边界

- **适用**：多文件功能开发、跨模块 Bug 修复与重构、架构梳理、带影响面验收的严谨评审。
- **跳过**：单行错别字修改、纯问答、PPT/海报/品牌设计、或仅需诊断客户端宿主维护状态（请直接用 `ag-host-bridge`）。

## 档位 1 上下文预算守则（必守）

1. **窄查询**：单步仅用 `codegraph_explore` 查询当前切片的 **1–2 个符号**，不拉全仓列表。
2. **尊重过期提示（`⚠️`）**：发现源码未同步警告时，直接读对应文件或运行 `codegraph sync`。
3. **表盘触发压缩**：盯紧顶部 `antigravity-context-viewer` 监控条；上下文达 **60%–65%** 或完成单个垂直切片时及时 `/compact`，压缩后由 `rehydrate_after_compact.py` 自动恢复状态。

## 五阶段渐进式流程（按需读取对应参考）

1. **侦察（Define）** — 双轨分工速查见 [04-graph-recipes.md](./references/04-graph-recipes.md)。
   - 文档/SQL/ADR 先看 `graphify-out/GRAPH_REPORT.md` 或跑 `./scripts/graphify_cli.py`（`section`/`query`/`explain`）。
   - 代码实现与动态派发路径优先查询 `codegraph_explore`。
2. **规划（Plan）** — 详情见 [01-spec-and-plan.md](./references/01-spec-and-plan.md)。
   - 修改公共符号前必须先跑 `codegraph impact` / `graphify_cli.py affected` 评估爆炸半径，再按依赖拓扑切分垂直切片。
3. **实现与排错（Build）** — 详情见 [02-tdd-and-debug.md](./references/02-tdd-and-debug.md)。
   - 一次完成一个切片：先失败用例/复现 -> 最小正确实现 -> 重构去重 -> 就近测试验证。
4. **验证与金鱼评审（Verify & Goldfish Review）** — 详情见 [03-review-and-antiexcuse.md](./references/03-review-and-antiexcuse.md)。
   - 生成精简影响面与验证证据包：
     ```powershell
     py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\impact_pack.py" --repo . --verify --test-cmd "<定向测试命令>"
     ```
   - 优先调用 `ag-forge-goldfish-reviewer` 只读子代理，仅传入上述证据包与变更文件列表输出 `PASS` / `CHANGES_REQUIRED`。
   - *独立版 IDE 降级方案*：若当前环境不支持 `invoke_subagent`，则对照 `03-review-and-antiexcuse.md` 的五轴与反借口清单逐项自检。
5. **收尾保鲜（Ship & Sync）**
   - CodeGraph 由系统文件监听自动保鲜；若项目含 `graphify-out/`，收尾执行 `$0` LLM 消耗的增量更新：
     ```powershell
     py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\graphify_cli.py" --cwd . update .
     ```
