<p align="center">
  <img src="frontend/public/favicon.svg" width="96" height="96" alt="潮痕图标：三道潮线与一枚金色记忆节点">
</p>

<h1 align="center">潮痕 Tideline</h1>

<p align="center"><em>在记忆消失以前。</em></p>

<p align="center">
  一个由照片、语音、文字等个人材料驱动的记忆理解与重建工具。<br>
  AI 通过复述、分析、关联和适度追问，帮你找回正在消退的事实、感受与意义，<br>
  最终整理成由你自己长期掌控的个人档案。
</p>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a> ·
  <a href="#它是怎么工作的">它是怎么工作的</a> ·
  <a href="#和常见工具的差别">和常见工具的差别</a> ·
  <a href="deploy/">NAS 与桥接部署</a> ·
  <a href="doc/决策记录.md">17 条决策记录</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11%2B-1b6e66?style=flat&logo=python&logoColor=ffffff" alt="Python 3.11+">
  <img src="https://img.shields.io/badge/FastAPI-SQLAlchemy-1b6e66?style=flat&logo=fastapi&logoColor=ffffff" alt="FastAPI">
  <img src="https://img.shields.io/badge/React%2019-TypeScript-1b6e66?style=flat&logo=react&logoColor=ffffff" alt="React 19 + TypeScript">
  <img src="https://img.shields.io/badge/SQLite-%E4%BA%8B%E4%BB%B6%E6%BA%AF%E6%BA%90-3f5f5c?style=flat&logo=sqlite&logoColor=ffffff" alt="SQLite 事件溯源">
  <img src="https://img.shields.io/badge/Antigravity%20CLI-23%20Models-3f5f5c?style=flat" alt="Antigravity CLI 23 Models">
  <img src="https://img.shields.io/badge/%E8%87%AA%E6%89%98%E7%AE%A1-NAS%20%2F%20Docker-575854?style=flat" alt="自托管 NAS / Docker">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-575854?style=flat" alt="License: AGPL-3.0"></a>
</p>

<p align="center">
  <img src="doc/assets/demo.gif" alt="潮痕演示：档案总览、卷宗时间轴与项目纪要、岚山站台回忆工作台、Antigravity 模型切换与深色外观">
</p>

---

## 快速开始

### 本机开发（Python 3.11+ & Node.js LTS）

复制一份配置模板。`TIDELINE_PASSWORD` 留空时会跳过登录鉴权，方便本机调试：

```bash
cp .env.example backend/.env
```

分别启动后端和前端（Vite 会把 `/api` 代理到 `127.0.0.1:8000`）：

```bash
# 后端（默认自动检测本机 `agy`，没装时用 echo 占位回应）
cd backend && uv sync && uv run uvicorn app.main:app --reload

# 前端
cd frontend && npm install && npm run dev
```

打开 `http://127.0.0.1:5173/` 就能建第一个卷宗。

### NAS / Docker 部署

```bash
cp .env.example .env   # 填好登录密码、会话密钥和 AI 后端模式
docker compose up -d --build
```

多阶段构建会把前端静态产物直接打进后端镜像，统一从 `8000` 端口访问。威联通 NAS 的日常部署、Tailscale 组网和 `restic` 定时备份写在 **[deploy/](deploy/)**。

<details>
<summary><b>AI 后端模式（auto / agy / bridge v3 / echo）与 Windows 桥接主机安装</b></summary>

通过环境变量 `TIDELINE_AI_PROVIDER` 指定推理来源：

| 模式 | 适用情况 | 说明 |
|---|---|---|
| `auto`（默认） | 本机开发或单机运行 | 检测到本机 `agy`（Antigravity CLI）就走 `agy`，否则退回 `echo` 占位 |
| `agy` | 显式使用本机 `agy` | 走 Antigravity 订阅额度，内置 23 个 AGY 模型，探测时会合并 `agy models` 新增项 |
| `bridge` | NAS 无法直连模型服务 | 经 Cloudflare 命名隧道（`http2`）把请求转发给远端桥接主机 `app/bridge_server.py`（协议 v3） |
| `echo` | 无 CLI 调试界面 | 返回固定占位文本，不调用任何模型 |

Windows 桥接主机安装脚本（见 [deploy/bridge-host/](deploy/bridge-host/)）：

```powershell
cd deploy\bridge-host
.\install-bridge-host.ps1 -Token <与 NAS 共享的桥接鉴权密钥>
```

</details>

---

## 它是怎么工作的

### 一轮真实的讲述

左边是岚山站台那张照片，拍摄时间直接读自 EXIF；右边是对着照片随口说的两段话和 AI 的回应。每轮生成回应时，后端会把项目纪要、降采样后的当前照片、前后邻近材料的文字和最近对话一起发给模型。

讲述里记得的是“一个人站在屋檐下看雨”，模型把画面和这段话对照着看：站台边已经排了十几个人，身边的乘客把伞收拢拿在手里，头顶是「`5 Car No.`」候车牌，机位上方也没有雨棚，而是露天的电线和树冠。它把讲述和照片对不上的地方摆出来，留给你自己去回想——当时是不是车快来了，才走出屋檐拍下这一张。

口述长段回忆时，可以先点「先记下」分段保存，不打断思路，也不会每说两句就触发一次回复；等这一轮说完了再点「发送」，前面记下的几段会按原顺序合在一起发给模型（决策 16）。没拍到照片的前因、转折或事后回想，也可以在时间轴任意位置插入纯文字节点，和照片排在同一条线上，支持拖动和上下调整顺序。

<p align="center">
  <img src="doc/assets/demo-workbench.gif" alt="回忆工作台演示：先记下分段保存、发送后流式生成回应，以及岚山站台照片对照">
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="doc/assets/timeline-light.png" alt="卷宗时间轴：按拍摄日期分组的照片网格、纯文字叙事节点与右侧项目纪要">
      <br><sub><b>卷宗时间轴与项目纪要</b>：按 EXIF 拍摄地本地时间排布，照片与纯文字节点混排，右侧条目可直接确认或纠正</sub>
    </td>
    <td width="50%" align="center">
      <img src="doc/assets/console-light.png" alt="服务状态页：链路检查与 23 个 Antigravity 模型切换">
      <br><sub><b>服务状态与模型切换</b>：回应模型和纪要模型分开设置，切换后下一次请求立即生效</sub>
    </td>
  </tr>
</table>

### 原始记录与项目纪要分开保存

讲述、先记下、AI 回应、确认和纠正都按时间顺序追加进 `events` 表，只增不改（决策 10）。摘要或纪要不会覆盖你当时说过的原话。

每次对话结束后，后台会用轻量模型从新事件里提取项目纪要，分作时间线、人物、事实、待确认、感受和脉络六类，每条都记着它来自哪几条原始事件。如果某条理解错了，点一下纠正就能重算相关条目；哪怕错误攒多了，也可以随时从头重放全部事件，把纪要重新生成一遍。整理好的卷宗支持导出成带照片引用的 Markdown 文件。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="doc/assets/overview-dark.png">
    <img src="doc/assets/overview-light.png" alt="潮痕档案总览：左侧卷宗列表、顶部统计卡片、中间卷宗列表与右侧记忆水位谱">
  </picture>
</p>

### 照片留在家里 NAS，推理借道桥接主机

照片原图、缩略图和 SQLite 数据库都放在家里的威联通 NAS 上，平时通过局域网或 Tailscale 访问。图片不走静态文件目录，全部经登录鉴权接口 `/api/materials/:id/file` 返回，避免同一局域网里的其他设备直接翻到（决策 13）。

家宽环境连不上模型服务，也不想在 NAS 上挂代理，所以拆出了 `bridge` 模式（决策 14/17）：NAS 把拼好的单轮上下文（照片先降采样到 `1024px` 以内）经 Cloudflare 命名隧道发给另一台能联网的 Windows 机器，由那台机器调用本机登录好的 Antigravity CLI（`agy`）流式返回结果。每次调用都在单独的空临时目录里运行，不加载宿主机上的仓库规则和其他工具；需要看图时只开放 `read_file` 读取那张临时图片，提取纪要时关闭全部工具。「服务状态」页可以直接切换内置的 23 个 AGY 模型，改完下一次请求就生效。

备份分两层处理（见 [deploy/nas/](deploy/nas/)）：单次旅行原图动辄十几 GB，直接上云容易超出免费额度，所以原图留在 NAS 和本地备份盘；SQLite（先用 `sqlite3.Connection.backup()` 做在线一致性快照，避开 WAL 未合并的问题）和缩略图只有几十 MB，每天用 `restic` 加密增量备份到 Cloudflare R2，脚本里设了 `5 GB` 上限防止意外出账单。

---

## 和常见工具的差别

| 维度 | 潮痕 Tideline | 系统相册（Apple / Google Photos） | 笔记软件（Obsidian / Notion） | 直接和 AI 聊天 |
|---|---|---|---|---|
| 数据存放 | 本地 SQLite + 原图自托管（AGPL-3.0） | 存在厂商云相册 | 本地或云端文档，照片需自行管理 | 存在聊天服务云端 |
| 看图与上下文 | 结合当前照片、项目纪要与邻近材料回应 | 按人脸、地点或文字搜索，不参与回忆整理 | 靠人手整理图文 | 跨多张照片和多次会话后容易丢失前情 |
| 原始记录保护 | 事件表只追加，纪要可从全部事件重放重建 | 无结构化纪要 | 人工编辑版本 | 摘要改写后难以追溯哪句来自原话 |
| 口述与无图补白 | 支持「先记下」分段合批，可插纯文字节点 | 仅支持单行照片备注 | 适合写长文，不针对逐张口述设计 | 每次发送立即触发回复 |
| 模型与成本 | 调用本机或桥接主机的 `agy`（23 个模型可切） | 无 | 需另配插件 | 受限于单一聊天窗口配置 |
| 导出与备份 | 一键导出带图 Markdown，`restic` 加密备份 | 批量导出原图，不包含整理过程 | Markdown / 专有格式 | 需手动复制聊天记录 |

---

## 进阶参考（点击展开）

<details>
<summary><b>产品原则（摘自 PRD）</b></summary>

摘自 [产品需求文档（PRD）](doc/个人记忆理解与重建工具.pdf) 中最重要的几条：

- **真实优先于流畅** —— AI 不为了文章完整而补写不存在的事实、情绪或因果。
- **原始材料不可覆盖** —— 生成的文章、摘要都不能取代原始输入。
- **回应优先于提问** —— AI 的价值不在提问数量，而在回应是否唤起继续回忆、补充或修正。
- **推测必须与事实区分** —— AI 的分析是等待确认的暂时性理解，用户可以纠正、否定、撤回。
- **用户拥有最终控制权** —— 随时导出、删除、迁移，决定哪些公开、哪些永远私密。

</details>

<details>
<summary><b>环境变量速查（<code>TIDELINE_*</code>）与测试命令</b></summary>

| 变量 | 默认值 | 说明 |
|---|---|---|
| `TIDELINE_PASSWORD` | 空（跳过鉴权） | 单用户登录密码；局域网或外网部署务必填写 |
| `TIDELINE_SECRET_KEY` | `dev-secret-change-me` | 会话 Cookie 签名密钥，部署时用 `openssl rand -hex 32` 生成 |
| `TIDELINE_AI_PROVIDER` | `auto` | `auto` / `agy` / `bridge` / `echo` |
| `TIDELINE_AGY_RESPONSE_MODEL` | `gemini-4-neon-high` | 默认回应模型（应用内「服务状态」页可改） |
| `TIDELINE_AGY_DIGEST_MODEL` | `gemini-4-hydrogen-low` | 默认纪要提取模型（应用内可改） |
| `TIDELINE_BRIDGE_URL` | 空 | 桥接模式必填：Cloudflare 命名隧道地址（如 `https://bridge.example.com`） |
| `TIDELINE_BRIDGE_TOKEN` | 空 | 桥接模式必填：NAS 与桥接主机共享鉴权 Token |
| `TIDELINE_VISION_MAX_PX` | `1024` | 传给视觉模型前的最长边降采样上限 |
| `TIDELINE_DATA_DIR` | `backend/data` | SQLite、原图与缩略图根目录 |

完整注释见 [.env.example](.env.example)。

```bash
# 后端单元测试（AGY 23 模型、桥接协议 v3、分段合批、纯文字节点排序）
cd backend && uv run python -m pytest -v

# 前端静态检查与构建
cd frontend && npm run lint && npm run build
```

</details>

<details>
<summary><b>仓库目录结构与双机桥接拓扑</b></summary>

```text
                 家庭局域网 / Tailscale
用户浏览器  ------------------------------->  NAS:8000 (Docker Compose · 潮痕本体)
                                                    |
                                                    | TIDELINE_AI_PROVIDER=bridge (Protocol v3)
                                                    v
                                           Cloudflare 命名隧道 (http2)
                                           https://bridge.<域名>
                                                    |
                                                    v
                                     Windows 桥接主机 bridge_server (127.0.0.1:18080)
                                                    |
                                                    v
                                          agy CLI (23 个 AGY 模型 · 订阅额度)
```

```text
Tideline/
├── backend/                     # FastAPI 后端（Python 3.11+ / uv）
│   ├── app/
│   │   ├── main.py              # 应用入口（生产环境同时托管前端静态文件）
│   │   ├── bridge_server.py     # 远端桥接主机服务端入口（协议 v3）
│   │   ├── config.py / auth.py  # 环境变量与单用户签名 Cookie 鉴权
│   │   ├── db.py / models.py / schemas.py
│   │   ├── routers/             # projects, materials, memory, export, system
│   │   └── services/            # ai (AgyCliProvider), bridge, appsettings, context, digest, exif, images, prompts
│   └── tests/                   # pytest 测试套件
├── frontend/                    # React 19 + Vite + TypeScript
│   └── src/
│       ├── components/          # AppShell, Dialog, MoreMenu, ThemeToggle, icons
│       ├── hooks/               # usePresence, useFlip
│       └── pages/               # Projects, ProjectView, Workbench, Console, Login
├── deploy/                      # NAS 运维/备份脚本与 Windows 桥接主机安装脚本
├── doc/                         # 随笔、理念文档、PRD、17 条决策记录与截图/动图素材
├── Dockerfile                   # 单镜像多阶段构建
└── docker-compose.yml           # NAS 部署入口
```

</details>

<details>
<summary><b>设计文档与 17 条决策索引</b></summary>

| 文档 | 内容 |
|---|---|
| [在记忆消失以前](doc/在记忆消失以前.pdf) | 随笔，项目的情感起点 |
| [照片驱动的个人记忆理解与重建工具](doc/照片驱动的个人记忆理解与重建工具.pdf) | 理念文档 |
| [产品需求文档（PRD）](doc/个人记忆理解与重建工具.pdf) | 完整需求与 MVP 范围（10.1） |
| [决策记录](doc/决策记录.md) | 已确定的 17 条技术与产品决策（含理由与修订） |
| [部署说明](deploy/README.md) | NAS 侧运维（[nas/](deploy/nas/README.md)）与桥接主机搭建（[bridge-host/](deploy/bridge-host/README.md)） |

</details>

---

## 为什么做这个

照片看起来把某个瞬间永远保存了下来，但它留下的只是一个薄薄的表面。它没有留下你为什么站在那里、事情如何偏离了计划、风的温度、耳机里的音乐，以及当时一闪而过的念头。

我曾在岚山一个下雨的车站等了一个小时——买错了方向的票，站在屋檐下看雨打湿的绿色。两个月后，我已经记不清当时的狼狈，只剩下绿色、雨声和一种短暂停留在世界某处的感觉。再过几年，也许连这些也会消退，只剩一张潮湿站台的照片。

而另一次经历让我发现：记忆并不总是靠提问被提取出来的。当 AI 认真分析我已经说出的内容、把其中的结构和矛盾返还给我时，记忆会自己继续生长——“对，就是这里”“不，当时还有一个前提”“你这么说，我又想起了一件事”。

Tideline 想把这种过程带到照片里。它更像一艘很小的打捞船，沿着照片、声音和文字留下的微弱坐标，把仍然能够找到的东西一件件捞起来。

它的任务不是让过去变得更精彩，而是**让过去尽可能少地消失**。

## 状态与许可

个人自用工具，目前覆盖创建卷宗、批量上传照片、按时间浏览、插入纯文字讲述节点、「先记下」分段保存、对着照片口述并接收 AI 回应、确认/纠正或重建项目纪要、切换 Antigravity 模型、导出带照片的 Markdown 档案以及 NAS 加密备份，暂无账号体系与多用户计划。

以 [AGPL-3.0](LICENSE) 发布——自部署、修改、分发都自由，但基于它提供网络服务时须同样开源；记忆应当由它的主人掌控，衍生品也一样。

---

<p align="center"><sub>让过去尽可能少地消失。</sub></p>
