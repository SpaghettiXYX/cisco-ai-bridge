# HANDOFF — Relay Console (cisco-ai-bridge)

> 交接给下一手（AI 会话或人）。最后更新：本次会话。
> 本文件**不含任何 token / 密钥**，可安全分享。

---

## 1. 项目是什么

**Relay Console**：把一部 **Cisco 7945 话机**桥接到 AI 工具（Trae / Codex / Gemini）的上位机。
技术栈：**Electron + React + TypeScript**，通过 **MCP** 暴露工具给各 AI，经 **FreeSWITCH** 处理通话，并内置**模拟器**（无话机也能演示）。

- 项目目录：`/workspace/cisco-ai-bridge`（远程 Linux 沙箱）
- 目标部署机：用户的 **Mac mini**（Electron 上位机 + MCP 在本机运行）
- 详细功能说明见同目录 **`交付说明.md`**。

## 2. 当前进度：功能已全部完成并验证 ✅

本轮交付的 4 项功能均已实现 + 验证：

| 功能 | 状态 |
|------|------|
| AI 模型选择（默认 Auto，可指定） | ✅ 完成并验证 |
| 类型化通知 info/warning/approval/question + desk/away 模式 + 历史持久化 + MCP 阻塞审批（移植自 `github.com/momomosun/cisco-claude-deskphone`） | ✅ 完成并验证 |
| 分机→provider 路由 + AI 通话中按 DTMF `1` 切换自定义模型（模拟器） | ✅ 完成并验证 |
| iPhone 接力（Calls from iPhone） | ⚠️ 仅占位卡片 + 限制说明，**未实现真实桥接**（无公开 API） |

验证结果：
- `npm run test:host` → **12/12 通过**。
- `npm run build`（`tsc --noEmit` + `vite build`）→ **通过**。
- 浏览器 Web 预览三项全 PASS（Host 页模型/接力/通知交互、Agents 路由显示、Console DTMF 切换），无 i18n 原始 key 泄漏。

## 3. 卡在哪：GitHub 推送权限（唯一待办）⚠️

目标：把项目推到 **https://github.com/SpaghettiXYX/cisco-ai-bridge**（公开），方便之后在 Mac 上 `git clone`。

**本地已就绪**：
- 已 `git init`，分支 `main`，**1 个提交 `be8c5da`**（48 个文件，工作区干净）。
- 远程 `origin` 已配置：`https://github.com/SpaghettiXYX/cisco-ai-bridge.git`。
- 敏感/临时文件已 `.gitignore`：`node_modules`/`dist`/`release`/`.env`/`.trae/relay-host.runtime.json*`/`.trae/relay-host.notifications.json`/`.trae/documents/`。`.npmrc` 只有镜像配置（无 token），`.trae/mcp.json` 用 `${workspaceFolder}` 变量（无硬编码密钥）。

**远程仓库已建好但是空的**，推送被权限挡住。已排查清楚（下一手**不要重复排查**）：

1. **环境注入的 `trae-ai-cn` App token**：只能读写 6 个已有仓库（`buspanel`/`chist`/`ciscoagent`/`lmctimer`/`mfcafe`/`Self`），**没有 `createRepository` 权限**（`gh repo create` 与插件 connector 均 403）。其中 `ciscoagent` 虽可写，但已是 GitHub Pages 站点（`index.html`/`assets`/`.nojekyll`），**不可覆盖**。
2. **用户的 fine-grained PAT**（`github_pat_...`）：**用它成功创建了空仓库**（说明有 `Administration:write`），但 **`git push` 一直 403**，无害的 `git/blobs` 写测试也 403（`Resource not accessible by personal access token`）→ 即 **`Contents: write` 始终未生效**。已多次引导用户在 token 设置里把 **Repository permissions → Contents** 设为 **Read and write** + **Repository access = All repositories** + Save，但反复测试仍未通过。
3. 结论：**该 fine-grained PAT 写权限始终没配对**。已建议改用 **classic PAT**（只勾 `repo`，`ghp_` 开头）或 **Mac 本地自推**。

## 4. 下一步：二选一，把代码推上 GitHub

### 方案 A（首选）：用户提供 classic PAT，你直接推送

让用户到 <https://github.com/settings/tokens/new> 生成 **classic** token（**`ghp_` 开头**），Expiration 选短些、只勾 **`repo`**。拿到后（**不要把 token 写进 remote/config/任何文件**）：

```bash
cd /workspace/cisco-ai-bridge
export GH_TOKEN='<填入 classic PAT>'     # ghp_ 开头
# 仓库已建好（空），直接 push 即可，不用再 create
git -c credential.helper= -c credential.https://github.com.helper= \
    -c credential.helper='!gh auth git-credential' push -u origin main
# 验证
gh api repos/SpaghettiXYX/cisco-ai-bridge/contents --jq 'length'   # 应 > 0
```

- classic PAT 走 HTTPS 推送：username 用 GitHub 用户名（`gh auth git-credential` 会自动处理），`repo` scope 一次全包，不会再有 Contents 的坑。
- 用完提醒用户到 <https://github.com/settings/tokens> 吊销（Revoke）。

### 方案 B（兜底）：用打好的包在 Mac 上自推

已备好 **`/workspace/cisco-ai-bridge.tar.gz`**（约 366K，含 `.git`，已排除 `node_modules`/敏感文件）。让用户下载到 Mac：

```bash
tar xzf cisco-ai-bridge.tar.gz && cd cisco-ai-bridge
gh auth login                                   # 用他自己的 GitHub
# 仓库已存在（空），所以不用 create，直接：
git remote add origin https://github.com/SpaghettiXYX/cisco-ai-bridge.git 2>/dev/null || true
git push -u origin main
# 若 push 报 non-fast-forward（远程已有内容），先 git pull --rebase 再 push
```

## 5. 之后：在 Mac mini 上跑起来（承接「转到本地」）

代码上 GitHub 后，用户想**转到本地**让你能直接操作他的 Mac（`computer-use` 插件**仅本地执行**，远程沙箱用不了）：

1. Mac 上 `git clone https://github.com/SpaghettiXYX/cisco-ai-bridge.git`（或用方案 B 解压的目录）。
2. 在 **Mac 本地的 Trae 窗口**打开该项目（文件 → 打开文件夹；若当前是远程连接，点左下角远程标识关闭/在本地重开）。**本地窗口是新会话，看不到本对话。**
3. 在本地窗口启用 **computer-use** 插件。
4. 安装并启动（需 **Node ≥ 20**）：

```bash
cd cisco-ai-bridge
npm install            # 下载 Electron 二进制；异常则用 npm run install:mac
npm run test:host      # 应 12/12
npm run dev            # vite + Electron 上位机
```

5. 在各 AI 工具里**重新加载 `relay-host` MCP**：Trae `.trae/mcp.json`、Codex `~/.codex/config.toml`、Gemini `~/.gemini/settings.json`。

## 6. 关键路径速查

- 源码：`src/`（React 前端）、`electron/`（主进程 + host-control + mcp-server + settings-store + provider-config）、`scripts/`（install-on-mac.sh、configure-providers.cjs、test-host.cjs）
- 测试：`npm run test:host`（`scripts/test-host.cjs`）；类型检查 `npm run typecheck`；构建 `npm run build`
- 运行时文件（**勿提交**）：`.trae/relay-host.runtime.json`（随机端口 + Bearer token，0o600）、`.trae/relay-host.notifications.json`（通知历史）
- 交付说明：`交付说明.md`；本交接：`HANDOFF.md`
- 打包：`/workspace/cisco-ai-bridge.tar.gz`

## 7. 坑与注意（别再踩）

- **沙箱限制**：本会话在远程 **Linux** 沙箱，**无法远程操作用户的 Mac**；Electron 原生二进制在沙箱**下载失败**，依赖是用 `npm install --ignore-scripts` 装的（549 包）。Mac 上用正常 `npm install`。
- **vite 只监听 IPv6** `[::1]:5173`：`curl 127.0.0.1:5173` 会失败，用 `http://localhost:5173`。`npm run dev` 会连 Electron 一起起（沙箱会失败并 `-k` 杀掉 vite）；**只要 Web 预览**用 `npx vite` 或 `npm run dev:web`。
- **provider 探测**：`provider-config.cjs` 用 `/bin/sh -c 'command -v ...'`（非 login shell；login shell 会重置 PATH 导致误判未安装）。
- **物理 7945 未上电**：SIP 模式投递返回 `queued`（`physical-delivery-unavailable`），不是 bug。
- **Continuity 未实现**：macOS 无公开 API 读取/控制 FaceTime 接力通话；`callhistoryd` 只读历史；仅剩 AppleScript GUI 自动化（脆弱、沙箱不可测）。如需继续做，建议在 Mac 本机开发，或改走 iPhone 侧 SIP 注册到 FreeSWITCH。
- **FreeSWITCH 真实 DTMF**：`pressDigit` 目前只在模拟器生效；真实通话收发音需扩展 `desktop.fsCommand`。
- **写安全**：不要把 token 写进 git remote URL、`.git/config`、`.npmrc` 或任何提交；推送用上面的临时 credential helper 方式。

---

**一句话给下一手**：代码已全部完成并验证（12/12），本地 commit `be8c5da` 就绪，远程仓库 `SpaghettiXYX/cisco-ai-bridge` 已建好（空），只差一个能写的 token 把 `main` 推上去（方案 A/B 任选），推完就能在 Mac 上 clone 并按第 5 节启动。
