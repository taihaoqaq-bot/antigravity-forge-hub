# 安全说明与威胁模型（Security Policy & Threat Model）

本文档说明 **Antigravity Forge Hub（`ag-forge`）** 的安全边界、已知风险面、本机数据落盘位置以及建议的最小权限实践，方便用户在安装前清晰评估。

---

## 1. `PreToolUse` 安全护栏定位（防误操作，非安全隔离边界）

- `plugins/ag-forge/lib/host-guard.mjs` 是**面向日常研发的「防误操作护栏（best-effort guardrail）」**，用于在 Agent 会话中拦截意外强杀 `Antigravity.exe`、运行会修改宿主环境的维护脚本参数、或通过内置/批处理工具误改受保护的宿主与全局配置文件。
- **重要边界说明**：基于静态正则与路径前缀匹配的 Hook **不能替代操作系统级权限隔离**——恶意构造的间接脚本执行、字符串拼接或环境篡改在理论上仍可能绕过静态检查。它解决的是“防止 AI 在正常编码时手滑破坏本机客户端”，而不是对抗恶意代码的安全沙箱。
- **无 Node 运行时默认回退策略**：当 `scripts/ag-run.cmd hook-guard` 找不到满足 `>=22.13` 的 Node / Electron 运行时时，默认以 fail-open 放行以免彻底阻断用户操作。若你处于高敏感环境、希望在运行时缺失时直接拒绝执行，可在系统环境变量中设置：
  ```powershell
  AG_FORGE_GUARD_FAIL_CLOSED=1
  ```

---

## 2. 本机 CDP 调试端口（`--remote-debugging-port=0`）风险与开关

- **作用**：`AG Forge` 的原生界面工作台、简/繁/英三语汉化、输入框状态荧光与速率弹层拉伸条通过 Chromium DevTools Protocol（CDP）与渲染进程通信。`--remote-debugging-port=0` 会由系统分配一个**仅监听本机回环（`127.0.0.1`）的随机端口**。
- **风险说明**：尽管该端口不对外网暴露，但**同一台电脑上当前用户权限下的其他本地进程理论上可以读取 `DevToolsActivePort` 并连接该本机端口**，从而访问渲染进程内的状态与会话登录态。
- **如何一键关闭或完全移除**：
  1. 在客户端左侧栏打开 **`AG Forge → 设置 → 常规`**，关闭 **「启用 AG Forge」** 总开关即可立即停止全部原生页面注入；
  2. 如需彻底移除快捷方式上的 `--remote-debugging-port=0` 与免 TUN 托管包装，请在设置页关闭「免 TUN 代理 / 自动托管标准快捷方式」（无损还原快捷方式），或在卸载插件后运行仓库根目录的 `.\uninstall.ps1`。

---

## 3. 凭据、代理与本机数据落盘边界

- **多账号凭据（可选功能，默认关闭 `multiAccount: false`）**：
  - 仅在用户主动启用多账号功能时运作；
  - Windows 下通过操作系统原生 **Windows Credential Manager（DPAPI 加密）** 管理凭据，不向远端上传凭据；
  - 设置导出（`settings.export`）会自动剥离代理 URL 中的用户名/密码及本机专属快捷方式绑定开关（`proxyManageShortcuts`）。
- **本地运行数据目录**：
  - 插件配置与统计缓存：`%USERPROFILE%\.gemini\antigravity\plugin_data\ag-forge\`（含 `settings.json`、`launcher-state.json`）
  - 运行时路径缓存：`%LOCALAPPDATA%\ag-forge\runtime.cache`（仅保存一行本地 Node 可执行文件路径）
- **免 TUN 代理**：默认关闭（`proxyEnabled: false`），所有代理地址均由用户在本地自行配置，绝不硬编码第三方服务器或收集网络流量。

---

## 4. `install.ps1` 与宿主机维护脚本说明

- 仓库中的 `install.ps1` 与 `host/maintain.ps1` 属于**可选的宿主机运维套件**（纯插件用户通过 `marketplace.json` / `agy plugin install` 安装时**完全不会**执行它们）。
- 如果你主动运行 `install.ps1`：
  - 脚本会使用 `-ExecutionPolicy Bypass` 执行本地 PowerShell 维护脚本，并可选在开机启动项创建守护快捷方式（传入 `-NoStartupGuard` 可跳过）；
  - 需要完全清理时，运行 `.\uninstall.ps1`（加 `-RemoveTools` 可连同 `C:\Tools` 工具链一并清理），并可通过桌面维护脚本选项 `3` 从 `app.asar.bak` 还原官方原版客户端。

---

## 5. 漏洞与安全问题反馈

如发现本仓库代码中的凭据泄漏、路径越界或安全隐患，请勿在公开 Issue 贴出个人 Token 或敏感路径，欢迎通过 GitHub Security Advisories 或最小复现步骤联系仓库维护者处理。
