#!/bin/sh
# 恢复演练（决策 13 要求演练过恢复才算备份）：拉最新快照到临时目录并做完整性检查
set -eu
DIR=/share/CACHEDEV1_DATA/tideline/backup
DOCKER=/share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker
. $DIR/r2.env
export RESTIC_REPOSITORY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_PASSWORD
TARGET=$DIR/restore-test
rm -rf "$TARGET"
$DIR/restic restore latest --target "$TARGET"
DBDIR=$(dirname "$(find "$TARGET" -name db-snapshot.sqlite | head -1)")
echo "--- 数据库完整性 ---"
$DOCKER run --rm -v "$DBDIR":/rt python:3.11-slim python -c "
import sqlite3
db = sqlite3.connect('/rt/db-snapshot.sqlite')
print('integrity:', db.execute('PRAGMA integrity_check').fetchone()[0])
for t in ('projects','materials','events'):
    print(t, db.execute(f'select count(*) from {t}').fetchone()[0])"
echo "--- 缩略图文件数（原图不上云，见 backup.sh 分级说明） ---"
echo "恢复出: $(find "$DBDIR/thumbs" -type f 2>/dev/null | wc -l)  当前线上: $(find /share/CACHEDEV1_DATA/tideline/backend/data/thumbs -type f 2>/dev/null | wc -l)"
echo "演练目录 $TARGET 确认无误后可删除"
