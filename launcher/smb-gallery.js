// SMB 图库后端：只读访问 Windows 已连接的 SMB 共享（UNC / 映射盘），把文件夹列表、
// 原图和缩略图以 HTTP 提供给画布插件。缩略图由本机 Pillow 生成，缓存到 local 目录，不写回共享。
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

const PREFIX = "/plugins/smb-gallery/";
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".avif"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".webm", ".mov", ".m4v", ".mkv", ".avi", ".ogv"]);
const MIME_BY_EXTENSION = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".gif": "image/gif",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".ogv": "video/ogg",
};
const DEFAULT_LIMIT = 48;
const MAX_LIMIT = 200;
const MAX_FOLDERS = 200;
const MAX_FILES_PER_DIRECTORY = 100000;
const THUMB_WIDTH = 320;
const THUMB_GENERATION_TIMEOUT_MS = 120000;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

class GalleryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function trimTrailingSlash(value) {
  if (/^[A-Za-z]:\\$/.test(value)) return value;
  return value.replace(/\\+$/g, "");
}

function normalizeSharePath(raw) {
  if (process.platform !== "win32") throw new GalleryError(400, "SMB 图库目前只支持 Windows");
  let value = String(raw || "").trim();
  if (!value) throw new GalleryError(400, "请填写 Windows 共享路径");
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/\//g, "\\");
  const normalized = path.win32.normalize(value);
  if (!path.win32.isAbsolute(normalized)) {
    throw new GalleryError(400, "请填写绝对路径，例如 Z:\\图片 或 \\\\server\\share\\目录");
  }
  if (/^\\\\\?\\/.test(normalized)) throw new GalleryError(400, "不支持 \\\\?\\ 扩展路径");
  return trimTrailingSlash(normalized);
}

function parentOfWindowsPath(value) {
  const root = trimTrailingSlash(path.win32.parse(value).root || "");
  if (!root) return null;
  if (trimTrailingSlash(value).toLowerCase() === root.toLowerCase()) return null;
  const parent = path.win32.dirname(value);
  if (parent === value) return null;
  return trimTrailingSlash(parent);
}

function mapFsError(error, target) {
  if (error instanceof GalleryError) return error;
  switch (error?.code) {
    case "ENOENT":
      return new GalleryError(404, `路径不存在：${target}`);
    case "EACCES":
    case "EPERM":
      return new GalleryError(403, "没有读取权限：请确认当前 Windows 用户能在资源管理器里打开这个共享");
    case "ENOTDIR":
      return new GalleryError(400, "这个路径不是文件夹");
    case "EISDIR":
      return new GalleryError(400, "这个路径是文件夹，不是文件");
    default:
      return new GalleryError(500, `读取共享失败：${error?.message || error}`);
  }
}

async function resolveShareTarget(raw) {
  const normalized = normalizeSharePath(raw);
  let realPath;
  try {
    realPath = await fsp.realpath(normalized);
  } catch (error) {
    throw mapFsError(error, normalized);
  }
  // 映射盘经 realpath 会变成 UNC；本地盘仍是 C:\ 形式，直接拒绝。
  if (!realPath.startsWith("\\\\")) {
    throw new GalleryError(400, "只支持 Windows 已连接的网络共享（UNC 或映射盘），本地磁盘路径不支持");
  }
  return { normalized, realPath };
}

function isImageName(name) {
  return IMAGE_EXTENSIONS.has(path.win32.extname(String(name || "")).toLowerCase());
}

function isVideoName(name) {
  return VIDEO_EXTENSIONS.has(path.win32.extname(String(name || "")).toLowerCase());
}

function parseInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function imageUrl(filePath) {
  return `${PREFIX}api/image?path=${encodeURIComponent(filePath)}`;
}

function videoUrl(filePath) {
  return `${PREFIX}api/video?path=${encodeURIComponent(filePath)}`;
}

function thumbUrl(filePath, width = THUMB_WIDTH) {
  return `${PREFIX}api/thumb?path=${encodeURIComponent(filePath)}&w=${width}`;
}

function mimeTypeFor(filePath) {
  return MIME_BY_EXTENSION[path.win32.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function writeJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": body.length,
    "cache-control": "no-store",
  });
  res.end(res.req?.method === "HEAD" ? undefined : body);
}

function pipeFile(req, res, filePath, mimeType, size, cacheControl) {
  res.writeHead(200, {
    "content-type": mimeType,
    "content-length": size,
    "cache-control": cacheControl,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

function parseByteRange(header, size) {
  const raw = String(header || "").trim();
  if (!raw) return null;
  if (!raw.startsWith("bytes=")) return { invalid: true };
  const spec = raw.slice(6).trim();
  if (!spec || spec.includes(",")) return { invalid: true };
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (match[1] === "" && match[2] === "")) return { invalid: true };
  let start;
  let end;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return { invalid: true };
  }
  if (start < 0 || end < start || start >= size) return { invalid: true };
  if (end >= size) end = size - 1;
  return { start, end };
}

// 浏览器播放大视频会先发 Range 请求；手写 206，避免每次从 SMB 读整个文件。
function pipeVideoFile(req, res, filePath, mimeType, size) {
  const range = parseByteRange(req.headers.range, size);
  if (range?.invalid) {
    res.writeHead(416, {
      "content-range": `bytes */${size}`,
      "accept-ranges": "bytes",
    });
    res.end();
    return;
  }
  const start = range ? range.start : 0;
  const end = range ? range.end : Math.max(size - 1, 0);
  const length = size > 0 ? end - start + 1 : 0;
  const headers = {
    "content-type": mimeType,
    "content-length": length,
    "accept-ranges": "bytes",
    "cache-control": "no-cache",
  };
  if (range) headers["content-range"] = `bytes ${start}-${end}/${size}`;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === "HEAD" || size === 0) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return results;
}

function createThumbnailWorker({ pythonExe, workerScript, ffmpegExe, log }) {
  let child = null;
  let nextId = 1;
  let unavailableReason = "";
  const pending = new Map();

  function failPending(error) {
    for (const job of pending.values()) {
      clearTimeout(job.timer);
      job.reject(error);
    }
    pending.clear();
  }

  function ensureChild() {
    if (child) return child;
    if (unavailableReason) throw new Error(unavailableReason);
    if (!pythonExe || !fs.existsSync(pythonExe)) {
      unavailableReason = "没有找到可用的 Python，缩略图不可用";
      throw new Error(unavailableReason);
    }
    if (!fs.existsSync(workerScript)) {
      unavailableReason = "缩略图脚本缺失";
      throw new Error(unavailableReason);
    }
    const spawned = spawn(pythonExe, ["-u", workerScript], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        ...(ffmpegExe ? { SMB_GALLERY_FFMPEG: ffmpegExe } : {}),
      },
    });
    child = spawned;
    spawned.stdout.setEncoding("utf8");
    let buffer = "";
    spawned.stdout.on("data", (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        const job = pending.get(message.id);
        if (!job) continue;
        pending.delete(message.id);
        clearTimeout(job.timer);
        if (message.ok) job.resolve();
        else job.reject(new Error(message.error || "缩略图生成失败"));
      }
    });
    spawned.stderr.setEncoding("utf8");
    spawned.stderr.on("data", (chunk) => {
      const text = String(chunk || "").trim();
      if (text) log(`SMB 缩略图进程：${text.slice(0, 600)}`);
    });
    spawned.on("error", (error) => {
      if (child === spawned) child = null;
      unavailableReason = `缩略图进程启动失败：${error.message}`;
      failPending(new Error(unavailableReason));
    });
    spawned.on("exit", (code, signal) => {
      if (child === spawned) child = null;
      if (code !== 0 && code !== null) log(`SMB 缩略图进程退出：code=${code} signal=${signal || ""}`);
      failPending(new Error("缩略图进程已退出"));
    });
    spawned.stdin.on("error", () => {});
    return spawned;
  }

  function generate({ source, out, size, kind = "image" }) {
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = ensureChild();
      } catch (error) {
        reject(error);
        return;
      }
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("缩略图生成超时"));
      }, THUMB_GENERATION_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      try {
        worker.stdin.write(`${JSON.stringify({ id, path: source, out, size, kind })}\n`);
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  function shutdown() {
    const current = child;
    child = null;
    if (current) {
      try {
        current.stdin.end();
      } catch {
        // ignore
      }
      try {
        current.kill();
      } catch {
        // ignore
      }
    }
    failPending(new Error("缩略图进程已停止"));
  }

  return { generate, shutdown };
}

export function createSmbGallery({ cacheDir, workerScript, pythonExe = "", ffmpegExe = "", log = () => {} }) {
  const thumbsDir = path.join(cacheDir, "thumbs");
  fs.mkdirSync(thumbsDir, { recursive: true });
  const worker = createThumbnailWorker({ pythonExe, workerScript, ffmpegExe, log });
  const pendingThumbs = new Map();

  async function handleList(req, res, url) {
    const target = await resolveShareTarget(url.searchParams.get("path"));
    const offset = parseInteger(url.searchParams.get("offset"), 0, 0, 1000000);
    const limit = parseInteger(url.searchParams.get("limit"), DEFAULT_LIMIT, 1, MAX_LIMIT);
    const needle = String(url.searchParams.get("q") || "").trim().toLowerCase().slice(0, 200);
    // 旧版画布插件不传 kind，默认只返回图片，保持兼容；新版可传 image / video / all。
    const kindParam = String(url.searchParams.get("kind") || "image").toLowerCase();
    const kind = kindParam === "video" ? "video" : kindParam === "all" || kindParam === "media" ? "all" : "image";

    let stats;
    try {
      stats = await fsp.stat(target.normalized);
    } catch (error) {
      throw mapFsError(error, target.normalized);
    }
    if (!stats.isDirectory()) throw new GalleryError(400, "这个路径不是文件夹");

    let dirents;
    try {
      dirents = await fsp.readdir(target.normalized, { withFileTypes: true });
    } catch (error) {
      throw mapFsError(error, target.normalized);
    }
    if (dirents.length > MAX_FILES_PER_DIRECTORY) {
      throw new GalleryError(400, "这个文件夹里的条目太多，请换一个更小的目录");
    }

    const folderNames = [];
    const imageNames = [];
    const videoNames = [];
    for (const entry of dirents) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory()) {
        folderNames.push(entry.name);
        continue;
      }
      if (!entry.isFile()) continue;
      if (needle && !entry.name.toLowerCase().includes(needle)) continue;
      if (isImageName(entry.name)) imageNames.push(entry.name);
      else if (isVideoName(entry.name)) videoNames.push(entry.name);
    }
    folderNames.sort(collator.compare);
    imageNames.sort(collator.compare);
    videoNames.sort(collator.compare);
    const counts = { image: imageNames.length, video: videoNames.length };
    const listedNames =
      kind === "video" ? videoNames : kind === "image" ? imageNames : [...imageNames, ...videoNames].sort(collator.compare);

    const shownFolders = folderNames.slice(0, MAX_FOLDERS);
    const pageNames = listedNames.slice(offset, offset + limit);
    const items = (
      await mapWithConcurrency(pageNames, 12, async (name) => {
        const filePath = path.win32.join(target.normalized, name);
        const itemKind = isVideoName(name) ? "video" : "image";
        try {
          const info = await fsp.stat(filePath);
          if (!info.isFile()) return null;
          return {
            kind: itemKind,
            name,
            path: filePath,
            size: info.size,
            mtimeMs: info.mtimeMs,
            mimeType: mimeTypeFor(filePath),
            url: itemKind === "video" ? videoUrl(filePath) : imageUrl(filePath),
            thumb: thumbUrl(filePath),
          };
        } catch {
          return null;
        }
      })
    ).filter(Boolean);
    const pageImages = items.filter((item) => item.kind === "image");
    const pageVideos = items.filter((item) => item.kind === "video");

    writeJson(res, 200, {
      ok: true,
      path: target.normalized,
      realPath: target.realPath,
      parent: parentOfWindowsPath(target.normalized),
      folders: shownFolders.map((name) => ({ name, path: path.win32.join(target.normalized, name) })),
      foldersTruncated: folderNames.length > MAX_FOLDERS,
      kind,
      items,
      images: pageImages,
      videos: pageVideos,
      total: listedNames.length,
      totalImages: counts.image,
      totalVideos: counts.video,
      counts,
      offset,
      limit,
      hasMore: offset + limit < listedNames.length,
      query: needle,
    });
  }

  async function handleImage(req, res, url) {
    const target = await resolveShareTarget(url.searchParams.get("path"));
    if (!isImageName(target.normalized)) throw new GalleryError(400, "只能读取图片文件");
    let stats;
    try {
      stats = await fsp.stat(target.normalized);
    } catch (error) {
      throw mapFsError(error, target.normalized);
    }
    if (!stats.isFile()) throw new GalleryError(400, "这个路径不是图片文件");
    pipeFile(req, res, target.normalized, mimeTypeFor(target.normalized), stats.size, "no-cache");
  }

  async function handleVideo(req, res, url) {
    const target = await resolveShareTarget(url.searchParams.get("path"));
    if (!isVideoName(target.normalized)) throw new GalleryError(400, "只能读取视频文件");
    let stats;
    try {
      stats = await fsp.stat(target.normalized);
    } catch (error) {
      throw mapFsError(error, target.normalized);
    }
    if (!stats.isFile()) throw new GalleryError(400, "这个路径不是视频文件");
    pipeVideoFile(req, res, target.normalized, mimeTypeFor(target.normalized), stats.size);
  }

  async function handleThumb(req, res, url) {
    const target = await resolveShareTarget(url.searchParams.get("path"));
    const isVideo = isVideoName(target.normalized);
    if (!isImageName(target.normalized) && !isVideo) throw new GalleryError(400, "只能读取图片或视频文件");
    let stats;
    try {
      stats = await fsp.stat(target.normalized);
    } catch (error) {
      throw mapFsError(error, target.normalized);
    }
    if (!stats.isFile()) throw new GalleryError(400, "这个路径不是文件");
    const width = parseInteger(url.searchParams.get("w"), THUMB_WIDTH, 96, 512);
    // 图片沿用旧缓存键，避免升级后把已有缩略图缓存全部作废。
    const keyInput = isVideo
      ? `video|${target.realPath.toLowerCase()}|${stats.size}|${Math.trunc(stats.mtimeMs)}|${width}`
      : `${target.realPath.toLowerCase()}|${stats.size}|${Math.trunc(stats.mtimeMs)}|${width}`;
    const key = crypto.createHash("sha1").update(keyInput).digest("hex");
    const outPath = path.join(thumbsDir, `${key}.jpg`);

    let cached = false;
    try {
      const outStats = await fsp.stat(outPath);
      cached = outStats.isFile() && outStats.size > 0;
    } catch {
      cached = false;
    }
    if (!cached) {
      let job = pendingThumbs.get(key);
      if (!job) {
        job = worker.generate({ source: target.normalized, out: outPath, size: width, kind: isVideo ? "video" : "image" });
        pendingThumbs.set(key, job);
        job
          .catch(() => {})
          .finally(() => {
            if (pendingThumbs.get(key) === job) pendingThumbs.delete(key);
          });
      }
      await job;
    }

    let outStats;
    try {
      outStats = await fsp.stat(outPath);
    } catch {
      throw new GalleryError(500, "缩略图生成失败");
    }
    if (!outStats.isFile() || outStats.size === 0) throw new GalleryError(500, "缩略图生成失败");
    pipeFile(req, res, outPath, "image/jpeg", outStats.size, "public, max-age=3600");
  }

  async function handle(req, res) {
    let url;
    try {
      url = new URL(req.url || "/", "http://127.0.0.1");
    } catch {
      writeJson(res, 400, { ok: false, error: "请求地址不合法" });
      return true;
    }
    if (!url.pathname.startsWith(PREFIX)) return false;
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" });
        res.end("405 Method Not Allowed");
        return true;
      }
      const route = url.pathname.slice(PREFIX.length);
      if (route === "api/list") await handleList(req, res, url);
      else if (route === "api/image") await handleImage(req, res, url);
      else if (route === "api/video") await handleVideo(req, res, url);
      else if (route === "api/thumb") await handleThumb(req, res, url);
      else writeJson(res, 404, { ok: false, error: "未知接口" });
      return true;
    } catch (error) {
      const status = error instanceof GalleryError ? error.status : 500;
      if (status >= 500) log(`SMB 图库错误：${error?.message || error}`);
      if (!res.headersSent) writeJson(res, status, { ok: false, error: error?.message || "读取共享失败" });
      else res.destroy();
      return true;
    }
  }

  return { handle, shutdown: () => worker.shutdown() };
}

export const smbGalleryInternals = { normalizeSharePath, parentOfWindowsPath, isImageName, isVideoName, parseByteRange };
