#!/usr/bin/env python3
"""SMB 图库缩略图生成器。

从 stdin 逐行读取 {"id", "path", "out", "size"}，用 Pillow 生成 JPEG 缩略图，
把结果以 {"id", "ok", "error"} 写回 stdout。由 launcher/smb-gallery.js 作为常驻子进程启动。
"""
import json
import os
import sys

try:
    from PIL import Image, ImageOps
except Exception as error:  # Pillow 缺失时进程保持运行，逐条返回错误。
    Image = None
    ImageOps = None
    IMPORT_ERROR = str(error)
else:
    IMPORT_ERROR = ""


def make_thumbnail(request):
    if Image is None:
        raise RuntimeError(f"Pillow unavailable: {IMPORT_ERROR}")
    source = request.get("path")
    out = request.get("out")
    size = int(request.get("size") or 320)
    if not source or not out:
        raise ValueError("missing path/out")
    with Image.open(source) as image:
        if getattr(image, "is_animated", False):
            try:
                image.seek(0)
            except Exception:
                pass
        image = ImageOps.exif_transpose(image)
        try:
            has_alpha = image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info)
            if has_alpha:
                rgba = image.convert("RGBA")
                background = Image.new("RGB", rgba.size, (255, 255, 255))
                background.paste(rgba, mask=rgba.split()[-1])
                image = background
            else:
                image = image.convert("RGB")
        except Exception:
            image = image.convert("RGB")
        resampling = getattr(Image, "Resampling", Image)
        image.thumbnail((size, size), resampling.LANCZOS)
        directory = os.path.dirname(out)
        if directory:
            os.makedirs(directory, exist_ok=True)
        temporary = f"{out}.tmp-{os.getpid()}"
        try:
            image.save(temporary, "JPEG", quality=82, optimize=True)
            os.replace(temporary, out)
        finally:
            try:
                if os.path.exists(temporary):
                    os.remove(temporary)
            except OSError:
                pass


def write(message):
    sys.stdout.buffer.write((json.dumps(message, ensure_ascii=True) + "\n").encode("utf-8"))
    sys.stdout.buffer.flush()


def main():
    for raw_line in sys.stdin.buffer:
        line = raw_line.strip()
        if not line:
            continue
        request_id = None
        try:
            request = json.loads(line.decode("utf-8"))
            request_id = request.get("id")
            make_thumbnail(request)
            write({"id": request_id, "ok": True})
        except Exception as error:
            write({"id": request_id, "ok": False, "error": str(error)})


if __name__ == "__main__":
    main()
