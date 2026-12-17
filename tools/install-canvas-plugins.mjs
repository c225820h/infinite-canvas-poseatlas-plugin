#!/usr/bin/env node
// 把仓库里的画布本地插件登记到本地画布并部署到 web/dist。
// 只在应用更新覆盖了 dist/plugins、或需要重新登记插件时运行；不复制任何图库素材。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const CANVAS = path.join(ROOT, "infinite-canvas");
const DIST_PLUGINS = path.join(CANVAS, "web", "dist", "plugins");
const PUBLIC_PLUGINS = path.join(CANVAS, "web", "public", "plugins");
const PLUGIN_FILES = ["pose-atlas.js", "smb-gallery.js"];

fs.mkdirSync(DIST_PLUGINS, { recursive: true });

const deployed = [];
for (const file of PLUGIN_FILES) {
    const source = path.join(PUBLIC_PLUGINS, file);
    if (!fs.existsSync(source)) {
        console.warn(`[plugins] 跳过不存在的插件源码：${path.relative(ROOT, source)}`);
        continue;
    }
    const target = path.join(DIST_PLUGINS, file);
    fs.copyFileSync(source, target);
    deployed.push(`/plugins/${file}`);
    console.log(`[plugins] 已部署：${path.relative(ROOT, target)}`);
}

if (!deployed.length) {
    console.error("[plugins] 没有可部署的插件");
    process.exit(1);
}

for (const manifest of [path.join(PUBLIC_PLUGINS, "index.json"), path.join(DIST_PLUGINS, "index.json")]) {
    let list = [];
    if (fs.existsSync(manifest)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(manifest, "utf8"));
            if (Array.isArray(parsed)) list = parsed.filter((item) => typeof item === "string");
        } catch {
            list = [];
        }
    }
    let changed = false;
    for (const url of deployed) {
        if (!list.includes(url)) {
            list.push(url);
            changed = true;
        }
    }
    if (changed) {
        fs.writeFileSync(manifest, JSON.stringify(list), "utf8");
        console.log(`[plugins] 已登记到 ${path.relative(ROOT, manifest)}`);
    }
}

console.log("[plugins] 完成。刷新画布（Ctrl+F5）即可。PoseAtlas 素材保持在 infinite-canvas/pose-atlas-data/；SMB 图库直接读 Windows 已连接的共享。");
