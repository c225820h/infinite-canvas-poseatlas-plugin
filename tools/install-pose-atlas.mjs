#!/usr/bin/env node
// 把 PoseAtlas 画布插件登记到本地画布并部署到 web/dist。
// 图库素材只从一个位置读取：infinite-canvas/pose-atlas-data/（不随仓库分发，重启画布即可，不需要这个脚本）。
// 这个脚本只在需要重新登记插件时运行，例如重新 build 或更新覆盖了 dist/plugins。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const CANVAS = path.join(ROOT, "infinite-canvas");
const DATA_DIR = path.join(CANVAS, "pose-atlas-data");
const DIST_PLUGINS = path.join(CANVAS, "web", "dist", "plugins");
const PUBLIC_PLUGINS = path.join(CANVAS, "web", "public", "plugins");
const PLUGIN_FILE = "pose-atlas.js";
const PLUGIN_URL = `/plugins/${PLUGIN_FILE}`;

if (!fs.existsSync(path.join(DATA_DIR, "index.json"))) {
    console.error(`[pose-atlas] 缺少素材：${path.relative(ROOT, DATA_DIR)}\\index.json`);
    console.error("请把 PoseAtlas 图集的 index.json、img/thumbs、costume、portrait 放到 infinite-canvas/pose-atlas-data/ 下。");
    process.exit(1);
}

const sourcePlugin = path.join(PUBLIC_PLUGINS, PLUGIN_FILE);
if (!fs.existsSync(sourcePlugin)) {
    console.error(`[pose-atlas] 缺少插件源码：${path.relative(ROOT, sourcePlugin)}`);
    process.exit(1);
}

fs.mkdirSync(DIST_PLUGINS, { recursive: true });
const distPlugin = path.join(DIST_PLUGINS, PLUGIN_FILE);
fs.copyFileSync(sourcePlugin, distPlugin);
console.log(`[pose-atlas] 插件已部署：${path.relative(ROOT, distPlugin)}`);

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
    if (!list.includes(PLUGIN_URL)) {
        list.push(PLUGIN_URL);
        fs.writeFileSync(manifest, JSON.stringify(list), "utf8");
        console.log(`[pose-atlas] 已登记到 ${path.relative(ROOT, manifest)}`);
    }
}

console.log("[pose-atlas] 完成。素材目录：infinite-canvas/pose-atlas-data/。刷新画布（Ctrl+F5），在创建菜单里选择「PoseAtlas 图库」。");
