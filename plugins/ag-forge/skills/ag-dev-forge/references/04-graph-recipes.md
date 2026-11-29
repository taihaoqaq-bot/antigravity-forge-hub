# 双轨知识图谱操作速查：CodeGraph + Graphify（Windows 档位 1）

## 1. 职责分工

| 工具 | 擅长场景 | 推荐调用方式 |
| :--- | :--- | :--- |
| **CodeGraph (`v1.6.5+`)** | 实时代码符号、调用关系、动态派发追踪、爆炸半径、受影响测试、循环依赖（OS 监听 ≤2s 自动同步） | 默认 MCP 工具 `codegraph_explore`（跨仓可传 `projectPath`）或 `%AG_TOOLS_ROOT%\codegraph\current\bin\` 下 CLI（默认 `C:\Tools`） |
| **Graphify (`v0.9.122+`)** | 跨模态文档（`.md`、ADR、`.pdf`、SQL 结构、`# WHY:` 注释）、社区模块聚类、`GRAPH_REPORT.md` 章节提取 | CLI 包装脚本 `py -X utf8 "$env:USERPROFILE\.gemini\config\plugins\ag-forge\skills\ag-dev-forge\scripts\graphify_cli.py"`（**0 常驻 MCP 税**） |

## 2. 已实测 CodeGraph CLI 常用命令（`CODEGRAPH_TELEMETRY=0`）

- 初始化仓库图谱：`codegraph init`（加 `--local-only` 避免把 `.codegraph/` 纳入 git 跟踪）
- 手动增量同步 / 查状态：`codegraph sync`、`codegraph status --json`
- 查询符号 / 调用方 / 影响面 / 环检：
  - `codegraph explore "<查询描述>"`
  - `codegraph callers <符号名> --json`
  - `codegraph impact <符号名> --json`
  - `git diff --name-only HEAD | codegraph affected --stdin --quiet`
  - `codegraph cycles --json`（存在循环依赖时返回退出码 `1`）

## 3. 已实测 Graphify CLI 常用命令（经由 `graphify_cli.py`）

- 更新或初建代码+文档图谱：`graphify_cli.py --cwd . update .`（零 LLM 增量刷新）或 `graphify_cli.py --cwd . extract . --code-only`
- 优先读总览报告：直接查看 `graphify-out/GRAPH_REPORT.md`
- 精准检索（可选 `--graph <路径>`，默认读 `graphify-out/graph.json`）：
  - `graphify_cli.py --cwd . section "章节名" --max-chars 6000`
  - `graphify_cli.py --cwd . query "认证流程如何流转" --budget 2000 --depth 2`
  - `graphify_cli.py --cwd . explain "节点或符号名"`
  - `graphify_cli.py --cwd . path "节点A" "节点B"`
  - `graphify_cli.py --cwd . affected "节点或文件名" --depth 2`
  - `graphify_cli.py --cwd . god-nodes --top 10`

## 4. 超大文档/SQL 仓库按需局部挂载 `graphify-mcp` 模板

Antigravity 要求工作区级 MCP 必须写成局部插件目录 `.agents/plugins/`（不支持裸 `.agents/mcp_config.json`）：

```json
// .agents/plugins/graphify-local/plugin.json
{ "name": "graphify-local", "description": "大型文档与 SQL 仓库专用的工作区局部 Graphify MCP" }
```

```json
// .agents/plugins/graphify-local/mcp_config.json
{
  "mcpServers": {
    "graphify-local-mcp": {
      "command": "C:/Tools/uv-tools/graphifyy/Scripts/graphify-mcp.exe",
      "args": []
    }
  }
}
```
*(若使用了自定义 `AG_TOOLS_ROOT`，请同步替换上方 `C:/Tools`。)*
