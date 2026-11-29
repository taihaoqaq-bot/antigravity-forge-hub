# 阶段 1 & 2：需求约束与图谱门禁切片

提炼自结构化需求拆解实践，并强制接入 CodeGraph 与 Graphify 影响面检查。

## 1. 先定义再动手

- 明确目标、非目标、验收标准及硬性约束（Windows 编码规范、受保护路径、对外契约兼容性）。
- 需求存在歧义时先向用户澄清（大型架构可配合 `/grill-me` 或 `/plan` 对齐）。
- 基于真实文件建立能力地图：
  - 架构说明 / ADR / SQL 文档 -> `graphify-out/GRAPH_REPORT.md` 或 `graphify_cli.py section`
  - 实时代码符号与调用链 -> `codegraph_explore`

## 2. 爆炸半径门禁（改动共享符号前必过）

改动共享函数、数据结构、CLI 参数或跨模块接口前：
1. 调用 `codegraph_explore`（或 CLI `codegraph impact <符号>`）查清全部直接/间接调用方与动态派发路径。
2. 若项目已建 `graphify-out/graph.json`，同步执行：
   ```powershell
   py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\graphify_cli.py" --cwd . affected "<节点或文件路径>"
   ```
3. 将**所有受影响调用方、定向测试文件、配置/文档契约**纳入修改切片计划后，再开始编辑。

## 3. 垂直切片与拓扑排序

- 按端到端能力切分任务（配置/数据结构 -> 核心逻辑 -> 入口/文档 -> 验证），避免零散半成品。
- 基础接口切片先落地并验证通过，再推进依赖它的上层切片；严禁顺手改写无关代码。
