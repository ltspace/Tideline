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


def make_thumbnail(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((THUMB_MAX_PX, THUMB_MAX_PX))
        im.convert("RGB").save(dst, "JPEG", quality=82)


def encode_for_vision(src: Path, max_px: int) -> tuple[str, str]:
    """降采样后编码为 base64，返回 (media_type, b64)。"""
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((max_px, max_px))
        buf = io.BytesIO()
        im.convert("RGB").save(buf, "JPEG", quality=85)
    return "image/jpeg", base64.standard_b64encode(buf.getvalue()).decode()


def downsample_to_temp(src: Path, max_px: int) -> Path:
    """降采样到临时文件（Claude CLI 模式下让模型 Read 查看），调用方负责删除。"""
    import tempfile

    fd, name = tempfile.mkstemp(suffix=".jpg", prefix="tideline-vision-")
    import os

    os.close(fd)
    dst = Path(name)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        im.thumbnail((max_px, max_px))
        im.convert("RGB").save(dst, "JPEG", quality=85)
    return dst
