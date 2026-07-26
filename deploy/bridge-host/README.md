# 桥接主机（Bridge Host）

## 链路

```
NAS 容器（TIDELINE_AI_PROVIDER=bridge）
  --HTTPS-->  https://bridge.<你的域名>   (Cloudflare 命名隧道)
  -->  本机 bridge_server (127.0.0.1:18080)
  -->  claude CLI（Claude 订阅）或 codex CLI（ChatGPT 订阅），按请求选择
  -->  Anthropic / OpenAI
```

NAS 上的潮痕后端把上下文 POST 给这台机器，这台机器用本机装好的 CLI 生成回应，再流回给 NAS。消息真正是从这台机器发往模型厂商的——所以只要这台机器能连上厂商（不管是直连还是这台机器自己的网络方案），NAS 就不需要能连上。

协议只在一处定义：[`backend/app/services/bridge.py`](../../backend/app/services/bridge.py)（payload 编解码 + 客户端 Provider）；服务端实现在 [`backend/app/bridge_server.py`](../../backend/app/bridge_server.py)。两端共用同一份协议定义，避免两处各自维护出现不一致。

## 首次搭建

1. **下载 cloudflared 便携版**：从 GitHub release 下载 Windows 版 `cloudflared.exe`。如果 GitHub release 的 CDN 在国内访问不了，用 `ghfast.top` 之类的镜像加速前缀下载，下载完用 `Get-AuthenticodeSignature` 验证签名再用，不要跳过这一步。

2. **登录并建隧道**：
   ```powershell
   cloudflared tunnel login
   cloudflared tunnel create tideline-bridge
   ```

3. **配置 `config.yml`**：参照 [`cloudflared-config.example.yml`](cloudflared-config.example.yml) 填好 `tunnel` ID、`credentials-file` 路径和 `hostname`。注意 `protocol: http2` 这一行——见下方"已知取舍与坑"。

4. **配 DNS route**：
   ```powershell
   cloudflared tunnel route dns tideline-bridge bridge.<你的域名>
   ```

5. **运行安装脚本**，生成运行文件并装开机自启：
   ```powershell
   .\install-bridge-host.ps1 -Token <桥接鉴权密钥>
   ```
   详细参数见脚本内 `Get-Help .\install-bridge-host.ps1 -Full`。

## 双引擎（claude / codex）

bridge_server 支持两个 CLI 引擎，按请求的 `engine` 字段选择（协议 v2）：

- **claude**（主通道）：Claude Code CLI，Claude 订阅。回应 opus / 纪要 haiku，流式增量输出。
- **codex**（备用/对照）：OpenAI Codex CLI（`npm i -g @openai/codex`，跑一次 `codex login` 走浏览器 OAuth 登录 ChatGPT 账号）。回应 gpt-5.6-sol / 纪要 gpt-5.4-mini（`TIDELINE_CODEX_*` 可改）。`codex exec --json` 没有增量 delta，回应整段一次性到达，链路保活靠 SSE 心跳。

切换在应用内完成：首页底部「服务状态」页列出两个引擎的可用状态（CLI 版本、登录态），点「启用」即时切换，逐请求生效，无需重启任何进程。`TIDELINE_BRIDGE_CLI`（或安装脚本 `-Cli` 参数）只决定未指定时的缺省引擎。

codex 引擎的推理隔离：以 `--ignore-user-config --ephemeral -s read-only` 运行，不加载本机 `~/.codex/config.toml` 里的 MCP server/插件，不落会话文件；系统提示词经 `model_instructions_file` 整体替换内置指令。

带工具调用的 claude 推理若从 Claude Code 会话里启动会挂死（子进程把自己当嵌套会话），provider 已在 spawn 前剥掉 `CLAUDE*` 环境变量兜底；开机脚本环境本来就干净，此坑只影响手动演练。

## 已知取舍与坑

- **开机自启的生效范围**：装的是当前用户 Startup 文件夹里的 vbs，只有这个用户登录后才会拉起 bridge 和 tunnel；注销即停，不是系统级服务。图省事换来的代价是账号必须保持登录状态。
- **受限网络必须 `http2`**：部分网络环境的防火墙会掐掉 QUIC/UDP，`cloudflared` 默认走 QUIC 协议会连不上，必须在 `config.yml` 里显式设 `protocol: http2`。换了网络环境不要顺手改回默认，除非确认新环境下 QUIC 真的通。
- **日志不轮转**：`run-bridge.cmd` / `run-tunnel.cmd` 的输出一直追加写到 `%LOCALAPPDATA%\tideline-bridge\bridge.log` 和 `tunnel.log`，没有自动轮转或清理，跑久了文件会变大，需要手动清。
- **token 明文存放**：桥接鉴权 token 是明文写在 `run-bridge.cmd` 里的，该文件在用户 profile 目录下（不是公开路径），接受这个风险；如果怀疑泄露，换一个新 token 重跑安装脚本覆盖即可。

## 吊销

1. 删除 Startup 里的 `tideline-bridge.vbs`（登录后不再自动拉起）。
2. 结束正在跑的 `uvicorn` 和 `cloudflared` 进程（或者直接注销当前登录）。
3. `cloudflared tunnel delete tideline-bridge`（彻底废弃这条隧道）。
