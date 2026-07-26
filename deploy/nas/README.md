# NAS 部署与运维

## 部署方式

代码不走 git，直接把仓库打包（tar/scp）同步到 NAS 的 `/share/CACHEDEV1_DATA/tideline`，然后：

```sh
cd /share/CACHEDEV1_DATA/tideline
/share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker compose up -d --build
```

只改了单个后端文件时，直接 scp 那一个文件覆盖到 NAS 对应路径，再 `up -d --build` 即可——Docker 分层缓存下这一步很快，不需要整包重传。

## 备份（决策记录第 13 条）

restic 二进制自己放在 `backup/` 目录下（不入库，体积大且是平台相关的二进制）：从 GitHub release 下载对应架构版本，用官方 `SHA256SUMS` 校验后再放进去。

激活步骤：

1. 复制 [`r2.env.example`](r2.env.example) 为 NAS 上 `backup/r2.env`，按注释填好：
   - Cloudflare R2 建一个 bucket `tideline-backup`，再建一个 Object Read & Write 权限的 API token，填 `RESTIC_REPOSITORY` / `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`。
   - `RESTIC_PASSWORD` 自己生成一个强密码，**在 NAS 之外另存一份**（这是 restic 仓库的加密密钥，丢了等于备份全废）。
2. 初始化仓库：`./restic init`（在 `backup/` 目录下，读取 `r2.env` 里的变量）。
3. 跑一次 [`backup.sh`](backup.sh) 确认能正常备份。
4. 跑一次 [`restore-drill.sh`](restore-drill.sh) 演练恢复——决策记录要求"演练过恢复才算备份"，不能只跑 backup 不验证能不能真的恢复回来。

日常调度写进 crontab：

```
30 3 * * * /share/CACHEDEV1_DATA/tideline/backup/backup.sh >> /share/CACHEDEV1_DATA/tideline/backup/backup.log 2>&1 # tideline-backup
```

写法：编辑 `/etc/config/crontab` 加上这一行，然后 `crontab /etc/config/crontab` 重新加载。QNAP 把这个文件持久化在 flash 里，重启后 crontab 设置不会丢。

## QNAP 环境的坑

- **docker 路径**：不是标准的 `/usr/bin/docker`，QNAP Container Station 的 docker 在 `/share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker`。
- **Docker Hub 拉取慢/失败**：改用 `docker.m.daocloud.io` 前缀镜像源拉取，再 `docker tag` 打回原名使用。
- **没有 `nohup`**：BusyBox 精简过的 ash 环境不带 `nohup`，需要后台常驻的命令用 `setsid` 代替。
- **SQLite 是 WAL 模式，不能直接拷 db 文件**：WAL 模式下 `tideline.db` 的最新数据可能还在 `-wal` 文件里没合并，直接拷贝主库文件会拷出一个不完整/损坏的库。因此 `backup.sh` 里先用容器内 Python 的 `sqlite3.Connection.backup()` API 做一次在线一致性快照（生成 `db-snapshot.sqlite`），再让 restic 备份这个快照文件，原始 db 文件反而要 `--exclude`。
