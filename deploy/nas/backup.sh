#!/bin/sh
# 潮痕记忆本体每日加密增量备份 -> Cloudflare R2（决策 13，2026-07-26 分级修订）
# 分级策略：只上云"不可再生的记忆本体"——SQLite 快照（讲述/回应/纪要全在库里）+ 缩略图，
# MB 级体量，永远在 R2 免费 10GB 内（严格零账单）。
# 照片原图（media/，单次旅行可达 20GB+）不上云，靠 NAS + 本地第二盘对冲。
set -eu
DIR=/share/CACHEDEV1_DATA/tideline/backup
DATA=/share/CACHEDEV1_DATA/tideline/backend/data
DOCKER=/share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker
. $DIR/r2.env
case "$RESTIC_PASSWORD" in *FILL_ME*) echo "[$(date)] r2.env 未配置，跳过"; exit 1;; esac
export RESTIC_REPOSITORY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_PASSWORD RESTIC_COMPRESSION

# --- 零账单硬闸：备份集（已除去 media 原图）超 5GB 说明有东西不对劲，拒绝备份 ---
TOTAL_KB=$(du -sk "$DATA" | cut -f1)
MEDIA_KB=0
[ -d "$DATA/media" ] && MEDIA_KB=$(du -sk "$DATA/media" | cut -f1)
SET_KB=$((TOTAL_KB - MEDIA_KB))
if [ "$SET_KB" -gt $((5 * 1024 * 1024)) ]; then
  echo "[$(date)] ABORT: 备份集 $((SET_KB / 1024)) MB 异常超 5GB，跳过备份（防超 R2 免费额度）。"
  exit 2
fi

echo "[$(date)] backup start (记忆本体 $((SET_KB / 1024)) MB 上云；media 原图 $((MEDIA_KB / 1024)) MB 只留本地)"
# SQLite 在线一致性快照（WAL 模式下直接拷 db 文件会拷出坏库）
$DOCKER exec tideline python -c "
import sqlite3
src = sqlite3.connect('/srv/backend/data/tideline.db')
dst = sqlite3.connect('/srv/backend/data/db-snapshot.sqlite')
src.backup(dst); dst.close(); src.close()"
$DIR/restic backup "$DATA" \
  --exclude "$DATA/media" \
  --exclude tideline.db --exclude 'tideline.db-*' --tag daily
$DIR/restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune

# 记录仓库去重后体积（raw-data 未计压缩，略高估——朝保守方向偏）
REPO_B=$($DIR/restic stats --mode raw-data --json 2>/dev/null | sed -n 's/.*"total_size":\([0-9][0-9]*\).*/\1/p')
if [ -n "$REPO_B" ]; then
  echo "[$(date)] repo raw-data: $((REPO_B / 1024 / 1024)) MB"
  if [ "$REPO_B" -gt $((9 * 1024 * 1024 * 1024)) ]; then
    echo "[$(date)] ALARM: 仓库逼近 10GB 免费线，检查是否有异常数据混入备份集！"
  fi
fi
echo "[$(date)] backup done"
