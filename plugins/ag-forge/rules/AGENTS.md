# AG Forge 规范

- **代码勘察**：存在 `.codegraph/` 时先查 `codegraph_explore`（跨仓传 `projectPath`），忌全仓 grep；遇 `⚠️` 须直读源码或 `codegraph sync`。
- **文档/SQL/PDF**：先读 `graphify-out/GRAPH_REPORT.md` 或跑 `graphify_cli.py`（`section`/`query`/`explain`/`affected`），忌整篇读取。
- **上下文预算**：单次仅查 1–2 个符号；接近 60%–65% 及时 `/compact`，避免扩读整文件。
- **验证门禁**：改后未跑真实校验（多文件优先 `impact_pack.py --verify`）严禁宣称完成。
- **统计与分支**：遥测排版保持简洁，禁用中点字符作分隔符（统计见模型选择器旁圆环或右上角入口）；会话分支使用菜单对应界面语言的原生 Fork conversation 操作，勿用摘要、导出或新开对话替代。
- **宿主红线**：严禁会内杀 `Antigravity.exe` 或改维护/配置/Hooks 文件；诊断用 `ag-host-bridge`，运维走桌面 `.bat`。
