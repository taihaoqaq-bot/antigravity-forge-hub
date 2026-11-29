# AG Forge 图谱优先与 1x 省额度规范

- **代码勘察**：有 `.codegraph/` 时先查 `codegraph_explore`（跨仓传 `projectPath`），忌全仓 grep；遇 `⚠️` 须直读源码或 `codegraph sync`。
- **文档/SQL/PDF**：先读 `graphify-out/GRAPH_REPORT.md` 或跑 `graphify_cli.py`（`section`/`query`/`explain`/`affected`），避免整篇读取。
- **1x 防倍率与防膨胀**：单次仅查 1–2 个符号；达 60%–65% 时及时 `/compact`。全程默认主 Agent 单线程执行，**禁自发派生自定义 Agent、并行子代理或 `/swarm`**（防 4x 额度损耗）。
- **证据门禁**：改后未跑真实校验（多文件优先 `impact_pack.py --verify`）严禁宣称完成。
- **宿主红线**：严禁会内杀 `Antigravity.exe` 或改维护/配置/Hooks 文件；诊断用 `ag-host-bridge`，运维走桌面 `.bat`。
