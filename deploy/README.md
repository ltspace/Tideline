# 部署

潮痕的部署由两台机器组成：NAS 跑应用本体，一台 Windows 机器把 Antigravity CLI（`agy`）的推理能力借给 NAS（因为 NAS 所在网络无法直连 Antigravity）。

```
                 家庭局域网 / Tailscale
用户浏览器  ------------------------------->  NAS:8000 (docker compose，潮痕容器)
                                                   |
                                                   | TIDELINE_AI_PROVIDER=bridge
                                                   v
                                          Cloudflare 命名隧道
                                          https://bridge.<域名>
                                                   |
                                                   v
                                    Windows 桥接主机 bridge_server
                                          (127.0.0.1:18080)
                                                   |
                                                   v
                                         agy CLI（全量 AGY 模型，订阅额度）
                                                   |
                                                   v
                                              Antigravity
```

## 目录

- [`nas/`](nas/README.md) —— NAS 侧运维：部署方式（tar/scp 同步，非 git）、restic 加密增量备份到 Cloudflare R2、QNAP 环境专有的坑。
- [`bridge-host/`](bridge-host/README.md) —— 桥接主机搭建与运维：cloudflared 命名隧道、`install-bridge-host.ps1` 开机自启脚本、已知取舍与吊销方式。

各自的细节和"为什么"都写在对应目录的 README 里，这个文件只给整体架构和入口。
