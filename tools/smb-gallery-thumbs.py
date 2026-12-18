#!/usr/bin/env python3
"""SMB 图库缩略图生成器。

从 stdin 逐行读取 {"id", "path", "out", "size", "kind"}，用 Pillow 生成图片缩略图，
用 FFmpeg（失败时回退 OpenCV）截取视频首帧并保存 JPEG，把结果以 {"id", "ok", "error"}
写回 stdout。由 launcher/smb-gallery.js 作为常驻子进程启动。
"""
import json
import os
import shutil
import subprocess
import sys

try:
    from PIL import Image, ImageOps
except Exception as error:  # Pillow 缺失时进程保持运行，逐条返回错误。
    Image = None
    ImageOps = None
    IMPORT_ERROR = str(error)
else:
    IMPORT_ERROR = ""

VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v", ".mkv", ".avi", ".ogv"}


def write(message):
    sys.stdout.buffer.write((json.dumps(message, ensure_ascii=True) + "\n").encode("utf-8"))
    sys.stdout.buffer.flush()


def save_pil_thumbnail(image, out, size):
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


def make_image_thumbnail(source, out, size):
    if Image is None:
        raise RuntimeError(f"Pillow unavailable: {IMPORT_ERROR}")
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
        save_pil_thumbnail(image, out, size)


def find_ffmpeg():
    explicit = os.environ.get("SMB_GALLERY_FFMPEG")
    if explicit and os.path.isfile(explicit):
        return explicit
    which = shutil.which("ffmpeg")
    if which and os.path.isfile(which):
        return which
    try:
        import imageio_ffmpeg

        candidate = imageio_ffmpeg.get_ffmpeg_exe()
        if candidate and os.path.isfile(candidate):
            return candidate
    except Exception:
        pass
    return None


def make_video_thumbnail_with_ffmpeg(ffmpeg, source, out, size):
    directory = os.path.dirname(out)
    if directory:
        os.makedirs(directory, exist_ok=True)
    temporary = f"{out}.tmp-{os.getpid()}.jpg"
    errors = []
    try:
        for seek in (1.0, 0.0):
            if os.path.exists(temporary):
                try:
                    os.remove(temporary)
                except OSError:
                    pass
            command = [
                ffmpeg,
                "-hide_banner",
                "-loglevel",
                "error",
                "-nostdin",
                "-ss",
                str(seek),
                "-i",
                source,
                "-map",
                "0:v:0",
                "-frames:v",
                "1",
                "-an",
                "-vf",
                f"scale={size}:-2",
                "-q:v",
                "3",
                "-y",
                temporary,
            ]
            try:
                run_kwargs = {}
                if os.name == "nt":
                    run_kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                result = subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=45, **run_kwargs)
            except Exception as error:
                errors.append(str(error))
                continue
            if result.returncode == 0 and os.path.isfile(temporary) and os.path.getsize(temporary) > 0:
                os.replace(temporary, out)
                return
            stderr = (result.stderr or b"").decode("utf-8", errors="replace").strip()
            errors.append(stderr or f"ffmpeg exited with {result.returncode}")
    finally:
        try:
            if os.path.exists(temporary):
                os.remove(temporary)
        except OSError:
            pass
    detail = "; ".join(item for item in errors if item)[:400]
    raise RuntimeError(f"ffmpeg could not extract a video frame{': ' + detail if detail else ''}")


def make_video_thumbnail_with_cv2(source, out, size):
    if Image is None:
        raise RuntimeError(f"Pillow unavailable: {IMPORT_ERROR}")
    try:
        import cv2
    except Exception as error:
        raise RuntimeError(f"OpenCV unavailable: {error}") from error
    capture = cv2.VideoCapture(source)
    if not capture.isOpened():
        raise RuntimeError("OpenCV cannot open the video")
    try:
        fps = float(capture.get(cv2.CAP_PROP_FPS) or 0)
        frame_count = float(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        target = 0
        if fps > 0 and frame_count > 0:
            target = min(max(int(frame_count) - 1, 0), max(int(round(fps)), 0))
        if target > 0:
            capture.set(cv2.CAP_PROP_POS_FRAMES, target)
        ok, frame = capture.read()
        if not ok and target > 0:
            capture.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ok, frame = capture.read()
        if not ok or frame is None:
            raise RuntimeError("OpenCV could not read a video frame")
    finally:
        capture.release()
    try:
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(rgb)
    except Exception:
        image = Image.fromarray(frame).convert("RGB")
    save_pil_thumbnail(image, out, size)


def make_video_thumbnail(source, out, size):
    ffmpeg = find_ffmpeg()
    errors = []
    if ffmpeg:
        try:
            make_video_thumbnail_with_ffmpeg(ffmpeg, source, out, size)
            return
        except Exception as error:
            errors.append(str(error))
    try:
        make_video_thumbnail_with_cv2(source, out, size)
        return
    except Exception as error:
        errors.append(str(error))
    detail = "; ".join(item for item in errors if item)
    raise RuntimeError(f"video thumbnail failed: {detail or 'no ffmpeg or OpenCV available'}")


def make_thumbnail(request):
    source = request.get("path")
    out = request.get("out")
    size = int(request.get("size") or 320)
    if not source or not out:
        raise ValueError("missing path/out")
    kind = str(request.get("kind") or "").strip().lower()
    if kind not in ("image", "video"):
        extension = os.path.splitext(source)[1].lower()
        kind = "video" if extension in VIDEO_EXTENSIONS else "image"
    if kind == "video":
        make_video_thumbnail(source, out, size)
    else:
        make_image_thumbnail(source, out, size)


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
