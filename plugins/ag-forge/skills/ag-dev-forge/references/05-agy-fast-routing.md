# 内置 `ag-forge_fast`（agy-fast）批处理加速与路由规范

`AG Forge` 已原生内置融合 MIT 开源项目 [`INK-Q/agy-fast`](https://github.com/INK-Q/agy-fast)（`v0.3.4`），提供 `ag-forge_fast` 本地批处理 MCP（5 个工具默认 `eager: true`）与 `SessionStart` 轻快照 Hook，旨在将 N 次重复读写/搜索/校验合并为 1 次调用，显著降低回合数、安全审查等待与 Token 消耗。

## 1. 任务与首选工具路由表

| 任务场景 | 首选工具 | 关键要点 |
| :--- | :--- | :--- |
| 1–2 个已知文件（`<=800` 行）或已知精确行号区间 | 内置 `read_file` | 本地免云端审批（~7ms），已知范围可并行读取（每次 `<=200` 行） |
| 单个 `>800` 行未知文件，或 `>=3` 个 `>300` 行未知文件（最多 40 个） | `quick_outline` / `read_slices` | 先取符号大纲再精准切片，避免大文件整读塞满上下文 |
| `>=2` 个文本 / 正则 / glob / fuzzy / 只读 git 查询 | `batch_search` | 同轮所有查询打进单次调用（1–20 条，`maxChars <= 8800`） |
| 同一文件 `>=2` 处修改、`>=2` 个文件批量修改，或「改完立刻校验」 | `apply_edits` | 唯一代码块省略 `startLine`/`endLine`；`>=3` 文件开启 `bestEffort: true` |
| `>=2` 条非交互校验命令，或单条输出 `>10 KB` 的构建/测试日志 | `run_checks` | 默认 `outputMode: "compact"`，并发 1–8；单条极短命令留给 `run_command` |
| 超大构建日志或工具溢出文件（`spill`）按关键词二次抽片段 | `ag-run.cmd search-log` | 零外部依赖本地 BM25 检索，只抽相关行窗口不撑爆上下文 |
| 零 Python 一键自检插件运行时、缓存、代理与图谱工具链 | `ag-run.cmd doctor` | 纯 Node 结构化体检（支持 `--json`） |
| 跨文件符号定义、调用链、爆炸半径与动态派发 | `codegraph_explore` | 语义级代码图谱检索，与 `batch_search` 互补 |

## 2. 使用纪律与安全红线

1. **先读冷启动快照再查目录**：新会话已自动注入 `<=1500B` 工作区目录/Git 快照，无需再单独执行 `ls` 或 `git status`。
2. **显式传入 `cwd` 与简洁 `toolSummary`**：避免同轮并发发起两次相同的 `ag-forge_fast` 工具调用；多条查询/编辑应合并进同一个数组参数。
3. **只读 Plan Mode 禁用写工具**：规划阶段禁止调用 `apply_edits` 或带写副作用的 `run_checks`。
4. **宿主红线同样生效**：`ag-forge` 的 `PreToolUse` 护栏已同步覆盖 `apply_edits` 与 `run_checks`，任何试图修改受保护宿主机目录/全局配置或强杀 `Antigravity.exe` 的批量操作均会被直接拦截。
5. **图片与缓存卫生**：超过 `150k` Token 的长会话或批量截图审阅时，建议将读图委托给只读子代理返回纯文本结论，避免主会话 Prompt Cache 失效。
6. **CLI 直调模式（子代理或终端批处理场景）**：
   - 运行路径：`node "<pluginRoot>/fast/mcp-server.mjs" --cli ...`（可用 `--cli --help` 查看完整参数）
   - 并发检查：`--cli check --compact "cmd1" "cmd2"`
   - 批量搜索：`--cli search --path src --text "foo" --git "status --short"`
   - 大纲提取：`--cli outline a.ts b.ts`
   - 批量编辑：`--cli edit --best-effort --from-file <edits.json>`
   - 大日志 BM25 检索：`scripts\ag-run.cmd search-log <logFile> "<query>" [--json]`
   - 纯 Node 综合诊断：`scripts\ag-run.cmd doctor [--json]`

## 3. 5 个内置工具核心 Schema 速查（`ServerName: "ag-forge_fast"`）

- `batch_search`: `{ cwd?, queries: [{ type: "text"|"regex"|"glob"|"fuzzy"|"git", pattern, path?, glob?, fileType?, multiline?, outputMode?: "content"|"files_with_matches"|"count", sortBy?: "path"|"mtime", caseSensitive?, contextLines?: 0..10, maxResults?: 1..200 }], maxChars?: 500..8800 }`
- `apply_edits`: `{ cwd?, edits: [{ path, hunks?: [{ target, replacement, startLine?, endLine?, replaceAll? }], create?: string, overwrite?: boolean }], dryRun?, bestEffort?, diff?, verify?: string, verifyTimeoutSec?, maxVerifyChars?: 300..7500 }`
- `quick_outline`: `{ cwd?, paths: string[], maxChars?: 1000..8800 }`
- `read_slices`: `{ cwd?, outlines?: string[], slices?: [{ path, ranges: [[startLine, endLine], ...] }], lineRanges?: string[], maxChars?: 1000..8800 }`
- `run_checks`: `{ cwd?, commands: [{ name?, command, cwd?, timeoutSec? }], concurrency?: 1..8, timeoutSec?, outputMode?: "compact"|"full", maxChars?: 500..8800 }`
