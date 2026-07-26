"""EXIF 时间提取（决策 12）。

原则：
- 排序键用 EXIF 本地时间（拍摄地墙上时间，即用户心理时间），不强转 UTC；
- OffsetTimeOriginal 存在时另存偏移分钟数；
- 无 EXIF 时间的材料回退文件修改时间并标记 time_reliable=False。
"""
from __future__ import annotations

from datetime import datetime
from pathlib import Path

from PIL import Image, ExifTags

try:  # iPhone HEIC/HEIF 支持
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:
    pass

# EXIF tag id
_DATETIME_ORIGINAL = 0x9003  # DateTimeOriginal
_OFFSET_TIME_ORIGINAL = 0x9011  # OffsetTimeOriginal, e.g. "+09:00"


def _parse_exif_datetime(value: str) -> datetime | None:
    # EXIF 格式: "2026:05:01 14:23:05"
    try:
        return datetime.strptime(value.strip(), "%Y:%m:%d %H:%M:%S")
    except (ValueError, AttributeError):
        return None


def _parse_offset(value: str) -> int | None:
    # "+09:00" -> 540
    try:
        value = value.strip()
        sign = -1 if value.startswith("-") else 1
        hh, mm = value.lstrip("+-").split(":")
        return sign * (int(hh) * 60 + int(mm))
    except (ValueError, AttributeError):
        return None


def extract_taken_time(path: Path) -> tuple[datetime | None, int | None, bool]:
    """返回 (本地拍摄时间, 时区偏移分钟或 None, 时间是否可靠)。"""
    try:
        with Image.open(path) as im:
            exif = im.getexif()
            if not exif:
                raise ValueError("no exif")
            # DateTimeOriginal 在 ExifIFD 里
            ifd = exif.get_ifd(ExifTags.IFD.Exif)
            raw_dt = ifd.get(_DATETIME_ORIGINAL) or exif.get(0x0132)  # 回退 DateTime
            taken = _parse_exif_datetime(raw_dt) if raw_dt else None
            if taken is None:
                raise ValueError("no datetime tag")
            raw_offset = ifd.get(_OFFSET_TIME_ORIGINAL)
            offset = _parse_offset(raw_offset) if raw_offset else None
            return taken, offset, True
    except Exception:
        # 回退：文件修改时间（本机本地时间），标记不可靠
        try:
            mtime = datetime.fromtimestamp(path.stat().st_mtime)
            return mtime, None, False
        except OSError:
            return None, None, False
