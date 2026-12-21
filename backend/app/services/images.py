"""图片处理：缩略图生成、发给视觉模型前的降采样（决策 11）。"""
from __future__ import annotations

import base64
import io
from pathlib import Path

from PIL import Image, ImageOps

try:  # iPhone HEIC/HEIF 支持；缺库时其余格式不受影响
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:
    pass

THUMB_MAX_PX = 480
COVER_MAX_PX = 1024  # 首页陈列板封面：360px CSS 宽 × 2x Retina 有余量


def _make_derivative(src: Path, dst: Path, max_px: int, quality: int) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((max_px, max_px))
        im.convert("RGB").save(dst, "JPEG", quality=quality)


def make_thumbnail(src: Path, dst: Path) -> None:
    _make_derivative(src, dst, THUMB_MAX_PX, 82)


def make_cover(src: Path, dst: Path) -> None:
    _make_derivative(src, dst, COVER_MAX_PX, 80)


def encode_for_vision(src: Path, max_px: int) -> tuple[str, str]:
    """降采样后编码为 base64，返回 (media_type, b64)。"""
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((max_px, max_px))
        buf = io.BytesIO()
        im.convert("RGB").save(buf, "JPEG", quality=85)
    return "image/jpeg", base64.standard_b64encode(buf.getvalue()).decode()


def downsample_to_path(src: Path, dst: Path, max_px: int) -> Path:
    """降采样并写入指定路径（AGY CLI 模式下供 read_file 查看）。"""
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((max_px, max_px))
        im.convert("RGB").save(dst, "JPEG", quality=85)
    return dst


def downsample_to_temp(src: Path, max_px: int) -> Path:
    """降采样到临时文件，调用方负责删除。"""
    import os
    import tempfile

    fd, name = tempfile.mkstemp(suffix=".jpg", prefix="tideline-vision-")
    os.close(fd)
    return downsample_to_path(src, Path(name), max_px)
