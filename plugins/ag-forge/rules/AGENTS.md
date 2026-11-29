# AG Forge 图谱优先工程规范

- **代码勘察**：存在 `.codegraph/` 时先查 `codegraph_explore`（跨仓传 `projectPath`），勿盲目全仓 grep；遇 `⚠️` 过期警告须直读源码或执行 `codegraph sync`。
- **文档/SQL/PDF**：先看 `graphify-out/GRAPH_REPORT.md` 或调 `ag-dev-forge/scripts/graphify_cli.py`（`section`/`query`/`explain`/`affected`），避免整篇读取。
- **档位 1 防膨胀**：单次只查当前切片 1–2 个符号；关注顶部 Context Meter，达 60%–65% 及时 `/compact`（`rehydrate_after_compact.py` 自动复水）。
- **证据门禁**：未经改动后的真实测试或校验通过，严禁宣称修复或构建完成（多文件改动优先运行 `impact_pack.py --verify`）。
- **宿主安全边界**：严禁在会话内强杀 `Antigravity.exe` 或修改宿主维护/配置/Hooks 文件；诊断用 `ag-host-bridge`，维护操作交由桌面 `Antigravity汉化维护.bat`。
