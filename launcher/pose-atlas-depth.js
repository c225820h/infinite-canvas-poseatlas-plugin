// PoseAtlas depth helper for the canvas launcher.
// The original depth site forbids bulk downloading/redistribution: fetch only the single
// pose image the user explicitly asks for and cache it under pose-atlas-data/depth/img.
import fsp from "node:fs/promises";
import path from "node:path";

const PREFIX = "/plugins/pose-atlas-depth/";
const REMOTE_BASE = "https://ai-pose-depth-gallery.pages.dev/img/";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_BYTES = 20 * 1024 * 1024;
const FETCH_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function isPng(buffer) {
  return Boolean(buffer) && buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE);
}

function writeJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": body.length,
    "cache-control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

function assetUrl(relative) {
  return `/plugins/pose-atlas-assets/${String(relative).split("/").map(encodeURIComponent).join("/")}`;
}

export function createPoseAtlasDepth({ dataRoot, fetchImpl = (...args) => fetch(...args), log = () => {} } = {}) {
  if (!dataRoot) throw new Error("createPoseAtlasDepth: dataRoot is required");
  const root = path.resolve(dataRoot);
  const indexFile = path.join(root, "index.json");
  const depthImgDir = path.join(root, "depth", "img");
  let indexPromise = null;
  const inflight = new Map();

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fsp
        .readFile(indexFile, "utf8")
        .then((raw) => {
          const payload = JSON.parse(raw);
          const map = new Map();
          for (const entry of Array.isArray(payload.entries) ? payload.entries : []) {
            if (!entry || entry.collection !== "pose" || typeof entry.file !== "string" || typeof entry.depth_file !== "string") continue;
            map.set(entry.file, entry);
          }
          return map;
        })
        .catch((error) => {
          indexPromise = null;
          throw error;
        });
    }
    return indexPromise;
  }

  function localDepthPath(entry) {
    const relative = String(entry.depth_file || "").replace(/^\/+/, "");
    const match = /^depth\/img\/([^/\\]+\.png)$/i.exec(relative);
    if (!match) throw httpError(400, "索引里的深度图路径不合法");
    const name = match[1];
    const target = path.resolve(depthImgDir, name);
    if (!target.startsWith(depthImgDir + path.sep)) throw httpError(400, "深度图路径越界");
    return { relative, name, target };
  }

  async function ensure(file) {
    const key = String(file || "").trim();
    if (!key) throw httpError(400, "缺少 file 参数");
    const entries = await loadIndex();
    const entry = entries.get(key);
    if (!entry) throw httpError(404, "不是已知的 PoseAtlas 姿势文件");
    const { relative, name, target } = localDepthPath(entry);

    try {
      const cached = await fsp.readFile(target);
      if (isPng(cached)) {
        return { file: entry.file, depthFile: relative, url: assetUrl(relative), cached: true };
      }
    } catch {
      // Cache miss — fetch one explicit image below.
    }

    if (inflight.has(relative)) return inflight.get(relative);
    const job = (async () => {
      const remoteUrl = `${REMOTE_BASE}${encodeURIComponent(name)}`;
      let response;
      try {
        response = await fetchImpl(remoteUrl, {
          headers: { "user-agent": FETCH_UA, accept: "image/png" },
          signal: AbortSignal.timeout(30000),
        });
      } catch (error) {
        throw httpError(502, `深度图源站连不上：${error?.message || error}`);
      }
      if (!response.ok) throw httpError(502, `深度图源站返回 HTTP ${response.status}`);
      const announced = Number(response.headers.get("content-length") || 0);
      if (announced > MAX_BYTES) throw httpError(502, "深度图文件过大");
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_BYTES) throw httpError(502, "深度图文件过大");
      if (!isPng(bytes)) throw httpError(502, "深度图源站返回的不是 PNG");
      await fsp.mkdir(depthImgDir, { recursive: true });
      const tempFile = path.join(depthImgDir, `.${name}.${process.pid}.${Date.now()}.tmp`);
      await fsp.writeFile(tempFile, bytes);
      try {
        await fsp.rename(tempFile, target);
      } catch (error) {
        await fsp.rm(tempFile, { force: true }).catch(() => {});
        throw error;
      }
      return { file: entry.file, depthFile: relative, url: assetUrl(relative), cached: false, bytes: bytes.length };
    })().finally(() => inflight.delete(relative));

    inflight.set(relative, job);
    return job;
  }

  async function handle(req, res) {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname !== `${PREFIX}api/ensure`) {
      writeJson(res, 404, { ok: false, error: "not found" });
      return;
    }
    if (req.method !== "GET") {
      writeJson(res, 405, { ok: false, error: "仅支持 GET" }, { allow: "GET" });
      return;
    }
    try {
      const result = await ensure(url.searchParams.get("file") || "");
      writeJson(res, 200, { ok: true, ...result });
    } catch (error) {
      const status = Number(error && error.status) || 502;
      if (status >= 500) log(`[pose-atlas-depth] ${String(error?.message || error)}`);
      writeJson(res, status, { ok: false, error: String(error?.message || error) });
    }
  }

  return { ensure, handle };
}
