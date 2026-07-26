# 桥接主机（Bridge Host）

## 链路

```
NAS 容器（TIDELINE_AI_PROVIDER=bridge）
  --HTTPS-->  https://bridge.<你的域名>   (Cloudflare 命名隧道)
  -->  本机 bridge_server (127.0.0.1:18080)
  -->  claude CLI（订阅额度）
  -->  Anthropic
```

NAS 上的潮痕后端把上下文 POST 给这台机器，这台机器用本机装好的 Claude Code CLI 生成回应，再流回给 NAS。消息真正是从这台机器发往 Anthropic 的——所以只要这台机器能连上 Anthropic（不管是直连还是这台机器自己的网络方案），NAS 就不需要能连上。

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

## 已知取舍与坑

- **开机自启的生效范围**：装的是当前用户 Startup 文件夹里的 vbs，只有这个用户登录后才会拉起 bridge 和 tunnel；注销即停，不是系统级服务。图省事换来的代价是账号必须保持登录状态。
- **受限网络必须 `http2`**：部分网络环境的防火墙会掐掉 QUIC/UDP，`cloudflared` 默认走 QUIC 协议会连不上，必须在 `config.yml` 里显式设 `protocol: http2`。换了网络环境不要顺手改回默认，除非确认新环境下 QUIC 真的通。
- **日志不轮转**：`run-bridge.cmd` / `run-tunnel.cmd` 的输出一直追加写到 `%LOCALAPPDATA%\tideline-bridge\bridge.log` 和 `tunnel.log`，没有自动轮转或清理，跑久了文件会变大，需要手动清。
- **token 明文存放**：桥接鉴权 token 是明文写在 `run-bridge.cmd` 里的，该文件在用户 profile 目录下（不是公开路径），接受这个风险；如果怀疑泄露，换一个新 token 重跑安装脚本覆盖即可。

## 吊销

1. 删除 Startup 里的 `tideline-bridge.vbs`（登录后不再自动拉起）。
2. 结束正在跑的 `uvicorn` 和 `cloudflared` 进程（或者直接注销当前登录）。
3. `cloudflared tunnel delete tideline-bridge`（彻底废弃这条隧道）。
