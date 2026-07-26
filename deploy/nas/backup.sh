#!/bin/sh
# 潮痕数据每日加密增量备份 -> Cloudflare R2（决策 13）
set -eu
DIR=/share/CACHEDEV1_DATA/tideline/backup
DATA=/share/CACHEDEV1_DATA/tideline/backend/data
DOCKER=/share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker
. $DIR/r2.env
case "$RESTIC_PASSWORD" in *FILL_ME*) echo "[$(date)] r2.env 未配置，跳过"; exit 1;; esac
export RESTIC_REPOSITORY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_PASSWORD RESTIC_COMPRESSION
echo "[$(date)] backup start"
# SQLite 在线一致性快照（WAL 模式下直接拷 db 文件会拷出坏库）
$DOCKER exec tideline python -c "
import sqlite3
src = sqlite3.connect('/srv/backend/data/tideline.db')
dst = sqlite3.connect('/srv/backend/data/db-snapshot.sqlite')
src.backup(dst); dst.close(); src.close()"
$DIR/restic backup "$DATA" --exclude tideline.db --exclude 'tideline.db-*' --tag daily
$DIR/restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
echo "[$(date)] backup done"
