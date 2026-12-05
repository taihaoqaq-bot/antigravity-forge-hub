# AG Forge 规范

- **代码与文档图谱**：有 `.codegraph/` 优先查 `codegraph_explore`（遇 `⚠️` 直读源码或 `codegraph sync`）；文档/SQL/PDF 先读 `graphify-out/GRAPH_REPORT.md` 或跑 `graphify_cli.py`，忌整篇读取。
- **批处理加速（内置 `ag-forge_fast`）**：2+ 查询用 `batch_search`，>800 行未知文件用 `quick_outline`/`read_slices`，多处改动用 `apply_edits`，并发校验用 `run_checks`；单文件 <=800 行直读 `read_file`。
- **预算与门禁**：单次查 1–2 符号，60%–65% 及时 `/compact`；改后未跑真实校验严禁宣称完成。
- **统计与分支**：遥测排版简洁，禁用中点字符作分隔符；分支用界面原生 Fork conversation 操作，勿用摘要或新开对话替代。
- **宿主红线**：严禁会内杀 `Antigravity.exe` 或改维护/配置/Hooks 文件；诊断用 `ag-host-bridge`，运维走桌面 `.bat`。
