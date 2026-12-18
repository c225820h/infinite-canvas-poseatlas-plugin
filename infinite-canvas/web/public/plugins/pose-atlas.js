// PoseAtlas gallery plugin for Infinite Canvas.
// Data / images come from RuiC-PoseAtlas (https://github.com/HRuiCcc/RuiC-PoseAtlas) via
// ComfyUI-PoseAtlas (https://github.com/mugicha-AI/ComfyUI-PoseAtlas). Image copyright: giaaibusi.
export default function (runtime) {
    const { React } = runtime;
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useRef, useState } = React;

    const NODE_TYPE = "poseatlas:gallery";
    const ASSET_BASE = "/plugins/pose-atlas-assets/";
    const DEPTH_API = "/plugins/pose-atlas-depth/api/ensure";
    const LANG_KEY = "poseatlas-canvas-lang";
    const PAGE_SIZE = 48;
    const COLLECTIONS = ["pose", "costume", "portrait"];

    const UI = {
        zh: {
            title: "PoseAtlas 图库",
            pose: "姿势",
            costume: "服饰",
            portrait: "肖像",
            search: "搜索名称、编号、分类、标签（中 / 英 / 日）",
            all: "全部",
            series: "系列",
            category: "分类",
            angle: "视角",
            season: "季节",
            group: "品类",
            color: "色系",
            section: "分区",
            hair: "发型",
            loading: "正在加载图集索引…",
            loadFailed: "图集索引加载失败",
            missing: "没找到素材。请确认 infinite-canvas/pose-atlas-data/index.json 已放好，并通过启动器打开画布（/plugins/pose-atlas-assets/ 由启动器提供）。",
            empty: "没有匹配的条目",
            groups: "组",
            items: "条",
            images: "张",
            loadMore: "加载更多",
            addToCanvas: "加入画布",
            useImage: "确认使用",
            inUse: "使用中",
            used: "已确认，连到的节点会直接读取这张图",
            useDepth: "使用深度图",
            depthLoading: "正在拉取深度图…",
            depthReady: "已拉取深度图，可以确认使用",
            depthSwitched: "已切换为深度图",
            lineartSwitched: "已切换回线稿",
            depthFailed: "深度图拉取失败：",
            depthTag: "（深度图）",
            depthHint: "仅姿势集有深度图；勾选后按需拉取这一张并缓存到本机。若这张已确认使用，勾选/取消会立即切换节点图片。",
            download: "下载原图",
            copyName: "复制名称",
            close: "关闭",
            added: "已加入画布",
            copied: "名称已复制",
            copyFailed: "复制失败",
            retry: "重试",
            selected: "已选",
            total: "共",
            hint: "点缩略图选择，再点「确认使用」直接给连到的节点读取，不会新建图片节点；仍可用「加入画布」生成图片节点。姿势选中后可勾选「使用深度图」，按需拉取这一张的深度图。",
            credit: "素材：RuiC-PoseAtlas / ComfyUI-PoseAtlas / POSE-DB-02（© giaaibusi）",
        },
        en: {
            title: "PoseAtlas Gallery",
            pose: "Poses",
            costume: "Costumes",
            portrait: "Portraits",
            search: "Search name, id, category or tags (zh / en / ja)",
            all: "All",
            series: "Series",
            category: "Category",
            angle: "Angle",
            season: "Season",
            group: "Type",
            color: "Color",
            section: "Section",
            hair: "Hair",
            loading: "Loading atlas index…",
            loadFailed: "Failed to load atlas index",
            missing: "Assets not found. Make sure infinite-canvas/pose-atlas-data/index.json exists and the canvas is served by the launcher (/plugins/pose-atlas-assets/).",
            empty: "No matching items",
            groups: "groups",
            items: "items",
            images: "images",
            loadMore: "Load more",
            addToCanvas: "Add to canvas",
            useImage: "Use this image",
            inUse: "In use",
            used: "Confirmed — connected nodes will read this image",
            useDepth: "Use depth map",
            depthLoading: "Fetching depth map…",
            depthReady: "Depth map ready — confirm to use it",
            depthSwitched: "Switched to the depth map",
            lineartSwitched: "Switched back to the line art",
            depthFailed: "Depth fetch failed: ",
            depthTag: " (depth)",
            depthHint: "Only poses have depth maps; checking fetches this one image on demand and caches it locally. If this pose is already in use, checking or unchecking switches the node image immediately.",
            download: "Download",
            copyName: "Copy name",
            close: "Close",
            added: "Added to canvas",
            copied: "Name copied",
            copyFailed: "Copy failed",
            retry: "Retry",
            selected: "Selected",
            total: "Total",
            hint: "Click a thumbnail, then Use this image so connected nodes read it directly (no image node is created). Add to canvas still creates an image node. For poses, check Use depth map after selecting to fetch that image's depth map on demand.",
            credit: "Data: RuiC-PoseAtlas / ComfyUI-PoseAtlas / POSE-DB-02 (© giaaibusi)",
        },
        ja: {
            title: "PoseAtlas ギャラリー",
            pose: "ポーズ",
            costume: "衣装",
            portrait: "ポートレート",
            search: "名前・番号・分類・タグで検索（中 / 英 / 日）",
            all: "すべて",
            series: "シリーズ",
            category: "分類",
            angle: "アングル",
            season: "シーズン",
            group: "アイテム",
            color: "カラー",
            section: "区分",
            hair: "ヘア",
            loading: "図集インデックスを読み込み中…",
            loadFailed: "インデックスの読み込みに失敗しました",
            missing: "素材が見つかりません。infinite-canvas/pose-atlas-data/index.json があることと、ランチャー経由でキャンバスを開いていることを確認してください（/plugins/pose-atlas-assets/ はランチャーが提供）。",
            empty: "一致する項目がありません",
            groups: "組",
            items: "件",
            images: "枚",
            loadMore: "もっと読み込む",
            addToCanvas: "キャンバスに追加",
            useImage: "この画像を使う",
            inUse: "使用中",
            used: "選択しました。接続先ノードがこの画像を読み込みます",
            useDepth: "深度マップを使う",
            depthLoading: "深度マップを取得中…",
            depthReady: "深度マップを取得しました。確認して使用できます",
            depthSwitched: "深度マップに切り替えました",
            lineartSwitched: "線画に戻しました",
            depthFailed: "深度マップの取得に失敗：",
            depthTag: "（深度マップ）",
            depthHint: "深度マップはポーズ集のみ。チェックすると、この1枚だけをオンデマンドで取得してローカルに保存します。このポーズが使用中の場合は、チェック/解除でノードの画像がすぐ切り替わります。",
            download: "原図ダウンロード",
            copyName: "名前をコピー",
            close: "閉じる",
            added: "キャンバスに追加しました",
            copied: "名前をコピーしました",
            copyFailed: "コピー失敗",
            retry: "再試行",
            selected: "選択中",
            total: "合計",
            hint: "サムネイルを選んで「この画像を使う」を押すと、接続先ノードが直接読み込みます（画像ノードは作りません）。「キャンバスに追加」で画像ノードを作ることもできます。ポーズは選択後に「深度マップを使う」をチェックすると、この1枚だけをオンデマンドで取得します。",
            credit: "素材：RuiC-PoseAtlas / ComfyUI-PoseAtlas / POSE-DB-02（© giaaibusi）",
        },
    };

    const ANGLE_SHORT = {
        front: { zh: "正", en: "F", ja: "正" },
        diagonal: { zh: "斜", en: "¾", ja: "斜" },
        side: { zh: "侧", en: "S", ja: "横" },
        high: { zh: "俯", en: "H", ja: "上" },
        low: { zh: "仰", en: "L", ja: "下" },
    };

    const tri = (value, lang) => {
        if (!value) return "";
        if (typeof value === "string") return value;
        return value[lang] || value.zh || value.en || value.ja || "";
    };

    const entryName = (entry, lang) => String(entry[lang] || entry.labels?.[lang] || entry.label || entry.id || "").trim();

    const entryTitle = (entry, lang) => {
        const name = entryName(entry, lang);
        const no = entry.no || entry.id || "";
        return `${no}${name ? ` ${name}` : ""}`.trim();
    };

    const entryRatio = (entry) => {
        if (entry.w && entry.h) return entry.w / entry.h;
        return entry.collection === "pose" ? 900 / 1200 : 1366 / 2048;
    };

    const assetUrl = (relative) => ASSET_BASE + String(relative || "").replace(/^\/+/, "");

    async function fetchPoseDepth(file) {
        const response = await fetch(`${DEPTH_API}?file=${encodeURIComponent(file)}`, { cache: "no-store" });
        const contentType = String(response.headers.get("content-type") || "");
        if (!contentType.includes("application/json")) {
            throw new Error("启动器还没有深度图接口，请重启启动器");
        }
        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }
        if (!response.ok || !data || data.ok === false || !data.url) {
            throw new Error((data && data.error) || `HTTP ${response.status}`);
        }
        return { file, url: String(data.url) };
    }

    // 图库节点本身作为上游资源：确认使用后，连到的生成节点/提示词桥可直接读取这张图。
    const selectedImageResource = (node) => {
        const selected = node?.metadata?.selectedImage;
        return selected && selected.url ? { kind: "image", url: String(selected.url) } : null;
    };

    const readLang = () => {
        try {
            const saved = window.localStorage.getItem(LANG_KEY);
            if (saved && UI[saved]) return saved;
        } catch {
            // storage may be unavailable
        }
        return "zh";
    };

    let indexPromise = null;

    function normalizeEntries(entries) {
        for (const entry of entries) {
            const labels = entry.labels || {};
            const tags = entry.tags || [];
            const tagsZh = entry.tags_zh || [];
            const tagsTri = entry.tags_tri || [];
            const parts = [
                entry.label,
                labels.zh,
                labels.en,
                labels.ja,
                entry.id,
                entry.no,
                entry.series,
                entry.category,
                entry.group,
                entry.color,
                entry.section,
                entry.hair,
                entry.style,
                entry.zh,
                entry.en,
                entry.ja,
                ...tags,
                ...tagsZh,
                ...tagsTri.map((tag) => `${tag.zh || ""} ${tag.en || ""} ${tag.ja || ""}`),
            ];
            entry._hay = parts.filter(Boolean).join(" ").toLowerCase();
        }
        return entries;
    }

    function loadIndex() {
        if (!indexPromise) {
            indexPromise = fetch(ASSET_BASE + "index.json", { cache: "force-cache" })
                .then((response) => {
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    return response.json();
                })
                .then((payload) => {
                    if (!payload || !Array.isArray(payload.entries)) throw new Error("invalid index");
                    normalizeEntries(payload.entries);
                    return payload;
                })
                .catch((error) => {
                    indexPromise = null;
                    throw error;
                });
        }
        return indexPromise;
    }

    function buttonStyle(theme, primary) {
        return {
            padding: "5px 10px",
            borderRadius: 6,
            border: `1px solid ${primary ? theme.node.activeStroke : theme.node.stroke}`,
            background: primary ? theme.node.activeStroke : "transparent",
            color: primary ? theme.node.panel : theme.node.text,
            fontSize: 11,
            fontWeight: 600,
            cursor: "pointer",
            whiteSpace: "nowrap",
            lineHeight: 1.3,
        };
    }

    function selectStyle(theme) {
        return {
            padding: "3px 6px",
            borderRadius: 6,
            border: `1px solid ${theme.node.stroke}`,
            background: theme.node.panel,
            color: theme.node.text,
            fontSize: 11,
            maxWidth: 190,
        };
    }

    function PoseCard({ variants, lang, theme, selectedKey, onSelect }) {
        const [activeIndex, setActiveIndex] = useState(0);
        const safeIndex = Math.min(activeIndex, variants.length - 1);
        const entry = variants[safeIndex] || variants[0];
        if (!entry) return null;
        const active = selectedKey === entry.file;
        return h(
            "div",
            {
                "data-poseatlas": "card",
                "data-poseatlas-file": entry.file,
                style: {
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    padding: 5,
                    borderRadius: 8,
                    border: `1px solid ${active ? theme.node.activeStroke : theme.node.stroke}`,
                    background: active ? theme.node.fill : "transparent",
                    cursor: "pointer",
                    minWidth: 0,
                },
                title: entry.labels?.[lang] || entry.label || "",
                onClick: () => onSelect(entry),
            },
            h(
                "div",
                { style: { width: "100%", aspectRatio: String(entryRatio(entry)), borderRadius: 6, overflow: "hidden", background: theme.node.fill } },
                h("img", {
                    src: assetUrl(entry.thumb),
                    alt: "",
                    draggable: false,
                    loading: "lazy",
                    decoding: "async",
                    style: { width: "100%", height: "100%", objectFit: "contain", display: "block", pointerEvents: "none" },
                }),
            ),
            h(
                "div",
                { style: { display: "flex", alignItems: "baseline", gap: 4, minWidth: 0, fontSize: 10, color: theme.node.muted } },
                h("span", { style: { fontWeight: 700, whiteSpace: "nowrap" } }, entry.no || entry.id),
                h(
                    "span",
                    { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                    entryName(entry, lang),
                ),
            ),
            h(
                "div",
                { style: { display: "flex", flexWrap: "wrap", gap: 3 } },
                variants.map((variant, index) =>
                    h(
                        "button",
                        {
                            key: variant.file,
                            type: "button",
                            "data-poseatlas-angle": variant.angle,
                            title: tri(variant.angle_tri, lang),
                            onClick: (event) => {
                                event.stopPropagation();
                                setActiveIndex(index);
                                onSelect(variant);
                            },
                            style: {
                                padding: "1px 5px",
                                borderRadius: 4,
                                border: `1px solid ${index === safeIndex ? theme.node.activeStroke : theme.node.stroke}`,
                                background: index === safeIndex ? theme.node.activeStroke : "transparent",
                                color: index === safeIndex ? theme.node.panel : theme.node.muted,
                                fontSize: 9,
                                lineHeight: 1.4,
                                cursor: "pointer",
                            },
                        },
                        ANGLE_SHORT[variant.angle]?.[lang] || tri(variant.angle_tri, lang).slice(0, 2),
                    ),
                ),
            ),
        );
    }

    function Content({ ctx }) {
        const theme = ctx.theme;
        const [loadState, setLoadState] = useState({ status: "loading", data: null, error: "" });
        const [lang, setLang] = useState(readLang);
        const [collection, setCollection] = useState("pose");
        const [query, setQuery] = useState("");
        const [filters, setFilters] = useState({});
        const [limit, setLimit] = useState(PAGE_SIZE);
        const [selected, setSelected] = useState(null);
        const [notice, setNotice] = useState("");
        const [depthChoice, setDepthChoice] = useState(false);
        const [depthInfo, setDepthInfo] = useState(null);
        const [depthLoading, setDepthLoading] = useState(false);
        const depthSeqRef = useRef(0);
        const placedRef = useRef([]);
        const T = UI[lang] || UI.zh;
        const confirmed = ctx.node?.metadata?.selectedImage;

        useEffect(() => {
            let alive = true;
            loadIndex()
                .then((data) => {
                    if (alive) setLoadState({ status: "ready", data, error: "" });
                })
                .catch((error) => {
                    if (alive) setLoadState({ status: "error", data: null, error: String(error?.message || error) });
                });
            return () => {
                alive = false;
            };
        }, []);

        useEffect(() => {
            if (!notice) return undefined;
            const timer = window.setTimeout(() => setNotice(""), 1800);
            return () => window.clearTimeout(timer);
        }, [notice]);

        useEffect(() => {
            const restore = Boolean(
                selected &&
                    selected.collection === "pose" &&
                    selected.depth_file &&
                    confirmed &&
                    confirmed.depth === true &&
                    confirmed.file === selected.file &&
                    confirmed.url,
            );
            depthSeqRef.current += 1;
            setDepthChoice(restore);
            setDepthInfo(restore ? { file: selected.file, url: confirmed.url } : null);
            setDepthLoading(false);
            setNotice("");
            // selected.file only: confirmed metadata changes after "确认使用" must not reset the checkbox.
        }, [selected?.file]);

        const data = loadState.data;
        const entries = data?.entries || [];
        const counts = useMemo(() => {
            const result = { pose: 0, costume: 0, portrait: 0 };
            for (const entry of entries) result[entry.collection] = (result[entry.collection] || 0) + 1;
            return result;
        }, [entries]);

        const collectionEntries = useMemo(() => entries.filter((entry) => entry.collection === collection), [entries, collection]);

        const filtered = useMemo(() => {
            const needle = query.trim().toLowerCase();
            return collectionEntries.filter((entry) => {
                if (needle && !(entry._hay || "").includes(needle)) return false;
                if (collection === "pose") {
                    if (filters.pSeries && entry.series !== filters.pSeries) return false;
                    if (filters.pCategory && entry.category !== filters.pCategory) return false;
                    if (filters.pAngle && entry.angle !== filters.pAngle) return false;
                    return true;
                }
                if (collection === "costume") {
                    if (filters.cSeason && entry.category_key !== filters.cSeason) return false;
                    if (filters.cGroup && entry.group_key !== filters.cGroup) return false;
                    if (filters.cColor && entry.color !== filters.cColor) return false;
                    return true;
                }
                if (filters.oSections && entry.section_key !== filters.oSections) return false;
                if (filters.oHair && entry.hair_key !== filters.oHair) return false;
                return true;
            });
        }, [collection, collectionEntries, filters, query]);

        const poseGroups = useMemo(() => {
            if (collection !== "pose") return null;
            const map = new Map();
            for (const entry of filtered) {
                const list = map.get(entry.id);
                if (list) list.push(entry);
                else map.set(entry.id, [entry]);
            }
            return Array.from(map.values());
        }, [collection, filtered]);

        const total = poseGroups ? poseGroups.length : filtered.length;
        const visible = poseGroups ? poseGroups.slice(0, limit) : filtered.slice(0, limit);

        useEffect(() => {
            setLimit(PAGE_SIZE);
        }, [collection, query, filters]);

        const categoryOptions = useMemo(() => {
            const seen = new Map();
            for (const entry of collectionEntries) {
                if (collection === "pose") {
                    if (filters.pSeries && entry.series !== filters.pSeries) continue;
                    if (!entry.category) continue;
                    if (!seen.has(entry.category)) seen.set(entry.category, tri(entry.category_tri, lang));
                } else if (collection === "costume") {
                    if (!entry.color) continue;
                    if (!seen.has(entry.color)) seen.set(entry.color, tri(entry.color_tri, lang));
                }
            }
            return Array.from(seen.entries()).map(([value, label]) => ({ value, label }));
        }, [collection, collectionEntries, filters.pSeries, lang]);

        const changeLang = (next) => {
            setLang(next);
            try {
                window.localStorage.setItem(LANG_KEY, next);
            } catch {
                // ignore
            }
        };

        const changeCollection = (next) => {
            setCollection(next);
            setFilters({});
            setSelected(null);
            setQuery("");
        };

        const setFilter = (key, value) => {
            setFilters((current) => {
                const next = { ...current, [key]: value };
                if (key === "pSeries") delete next.pCategory;
                return next;
            });
        };

        const depthPreviewUrl = selected && depthChoice && depthInfo && depthInfo.file === selected.file ? depthInfo.url : "";
        const effectiveImageUrl = selected ? depthPreviewUrl || assetUrl(selected.file) : "";

        const currentSelectedImage = () => ((ctx.getNode?.(ctx.node.id) || ctx.node)?.metadata || {}).selectedImage;

        const applySelectedImage = (entry, imageUrl, isDepth) => {
            if (!entry) return;
            const title = entryTitle(entry, lang).slice(0, 160);
            ctx.updateMetadata({
                selectedImage: {
                    kind: "image",
                    url: imageUrl || assetUrl(entry.file),
                    name: `${title}${isDepth ? T.depthTag : ""}`,
                    file: entry.file,
                    collection: entry.collection || "",
                    source: "poseatlas",
                    ...(isDepth ? { depth: true } : {}),
                },
            });
        };

        const toggleDepth = async (checked) => {
            if (!selected) return;
            const entry = selected;
            const file = entry.file;
            const lineartUrl = assetUrl(file);
            const seq = (depthSeqRef.current += 1);
            setDepthChoice(checked);
            if (!checked) {
                setDepthLoading(false);
                setDepthInfo(null);
                const latest = currentSelectedImage();
                if (latest && latest.file === file && latest.url !== lineartUrl) {
                    applySelectedImage(entry, lineartUrl, false);
                    setNotice(T.lineartSwitched);
                } else {
                    setNotice("");
                }
                return;
            }
            setDepthLoading(true);
            setNotice(T.depthLoading);
            try {
                const info = await fetchPoseDepth(file);
                if (depthSeqRef.current !== seq) return;
                setDepthInfo(info);
                const latest = currentSelectedImage();
                if (latest && latest.file === file) {
                    // 这张图已经在“使用中”：勾选深度后立即切换节点资源，不用再点一次确认。
                    if (latest.url !== info.url) applySelectedImage(entry, info.url, true);
                    setNotice(T.depthSwitched);
                } else {
                    setNotice(T.depthReady);
                }
            } catch (error) {
                if (depthSeqRef.current !== seq) return;
                setDepthChoice(false);
                setDepthInfo(null);
                setNotice(`${T.depthFailed}${String(error?.message || error)}`);
            } finally {
                if (depthSeqRef.current === seq) setDepthLoading(false);
            }
        };

        const addToCanvas = useCallback(
            (entry, imageUrl, isDepth) => {
                if (!entry) return;
                const url = imageUrl || assetUrl(entry.file);
                const ratio = entryRatio(entry);
                let width = entry.collection === "portrait" ? 300 : 320;
                let height = Math.round(width / ratio);
                if (height > 560) {
                    height = 560;
                    width = Math.round(height * ratio);
                }
                const currentNode = ctx.node;
                const existing = ctx.getNodes().map((node) => ({
                    x: node.position.x,
                    y: node.position.y,
                    width: node.width,
                    height: node.height,
                }));
                const rects = [...existing, ...placedRef.current];
                const startX = currentNode.position.x + currentNode.width + 70;
                let x = startX;
                let y = currentNode.position.y;
                for (let step = 0; step < 80; step += 1) {
                    const hit = rects.some(
                        (rect) =>
                            x < rect.x + rect.width + 24 &&
                            x + width + 24 > rect.x &&
                            y < rect.y + rect.height + 24 &&
                            y + height + 24 > rect.y,
                    );
                    if (!hit) break;
                    y += height + 48;
                }
                placedRef.current.push({ x, y, width, height });
                const id = `poseatlas-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                ctx.applyOps([
                    {
                        type: "add_node",
                        id,
                        nodeType: "image",
                        title: `${entryTitle(entry, lang).slice(0, 60)}${isDepth ? T.depthTag : ""}`,
                        position: { x, y },
                        width,
                        height,
                        metadata: { content: url, status: "success", prompt: "" },
                    },
                ]);
                setNotice(T.added);
            },
            [ctx, lang, T],
        );

        const useEntry = useCallback(
            (entry, imageUrl, isDepth) => {
                if (!entry) return;
                applySelectedImage(entry, imageUrl, isDepth);
                setNotice(T.used);
            },
            [ctx, lang, T],
        );

        const downloadEntry = (entry, imageUrl, isDepth) => {
            if (!entry) return;
            const url = imageUrl || assetUrl(entry.file);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download =
                String((isDepth && entry.depth_file) || entry.file || "poseatlas").split("/").pop() || "poseatlas-image";
            anchor.style.display = "none";
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
        };

        const copyEntryName = (entry) => {
            if (!entry) return;
            const text = entryTitle(entry, lang);
            const clipboard = navigator.clipboard;
            if (clipboard?.writeText) {
                clipboard
                    .writeText(text)
                    .then(() => setNotice(T.copied))
                    .catch(() => setNotice(T.copyFailed));
                return;
            }
            try {
                const area = document.createElement("textarea");
                area.value = text;
                area.style.position = "fixed";
                area.style.opacity = "0";
                document.body.appendChild(area);
                area.select();
                document.execCommand("copy");
                area.remove();
                setNotice(T.copied);
            } catch {
                setNotice(T.copyFailed);
            }
        };

        const header = h(
            "div",
            {
                style: {
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "8px 10px 6px",
                    borderBottom: `1px solid ${theme.node.stroke}`,
                    minWidth: 0,
                },
            },
            h("span", { style: { fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" } }, T.title),
            h(
                "span",
                { style: { flex: 1, minWidth: 0, fontSize: 11, color: theme.node.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                notice ? notice : confirmed?.name ? `${T.inUse}：${confirmed.name}` : `${T.total} ${entries.length || "…"} ${T.items}`,
            ),
            h(
                "select",
                {
                    value: lang,
                    "data-poseatlas-lang": "true",
                    onChange: (event) => changeLang(event.target.value),
                    style: selectStyle(theme),
                    title: "Language / 语言 / 言語",
                },
                h("option", { value: "zh" }, "中文"),
                h("option", { value: "en" }, "EN"),
                h("option", { value: "ja" }, "日本語"),
            ),
        );

        if (loadState.status === "loading") {
            return h(
                "div",
                { "data-poseatlas-root": "loading", style: { height: "100%", display: "flex", flexDirection: "column", color: theme.node.text, background: theme.node.panel, borderRadius: 8 } },
                header,
                h("div", { style: { flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: theme.node.muted } }, T.loading),
            );
        }

        if (loadState.status === "error") {
            return h(
                "div",
                { "data-poseatlas-root": "error", style: { height: "100%", display: "flex", flexDirection: "column", color: theme.node.text, background: theme.node.panel, borderRadius: 8 } },
                header,
                h(
                    "div",
                    { style: { flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 16, textAlign: "center" } },
                    h("div", { style: { fontSize: 12, fontWeight: 600 } }, `${T.loadFailed}: ${loadState.error}`),
                    h("div", { style: { fontSize: 11, color: theme.node.muted, maxWidth: 460, lineHeight: 1.5 } }, T.missing),
                    h(
                        "button",
                        {
                            type: "button",
                            style: buttonStyle(theme, true),
                            onClick: () => {
                                setLoadState({ status: "loading", data: null, error: "" });
                                loadIndex()
                                    .then((next) => setLoadState({ status: "ready", data: next, error: "" }))
                                    .catch((error) => setLoadState({ status: "error", data: null, error: String(error?.message || error) }));
                            },
                        },
                        T.retry,
                    ),
                ),
            );
        }

        const tabs = h(
            "div",
            { style: { display: "flex", gap: 4, padding: "6px 10px 0" } },
            COLLECTIONS.map((key) =>
                h(
                    "button",
                    {
                        key,
                        type: "button",
                        "data-poseatlas-tab": key,
                        onClick: () => changeCollection(key),
                        style: {
                            padding: "4px 10px",
                            borderRadius: 6,
                            border: `1px solid ${collection === key ? theme.node.activeStroke : theme.node.stroke}`,
                            background: collection === key ? theme.node.fill : "transparent",
                            color: collection === key ? theme.node.text : theme.node.muted,
                            fontSize: 12,
                            fontWeight: collection === key ? 700 : 500,
                            cursor: "pointer",
                        },
                    },
                    `${T[key]} ${counts[key] || 0}`,
                ),
            ),
        );

        const filterSelect = (key, label, options, current) =>
            h(
                "label",
                { style: { display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: theme.node.muted, whiteSpace: "nowrap" } },
                h("span", null, label),
                h(
                    "select",
                    {
                        value: current || "",
                        "data-poseatlas-filter": key,
                        onChange: (event) => setFilter(key, event.target.value),
                        style: selectStyle(theme),
                    },
                    h("option", { value: "" }, T.all),
                    options.map((option) => h("option", { key: option.value, value: option.value }, option.label)),
                ),
            );

        const filterRow = h(
            "div",
            { style: { display: "flex", flexWrap: "wrap", gap: "6px 10px", alignItems: "center" } },
            collection === "pose"
                ? [
                      filterSelect(
                          "pSeries",
                          T.series,
                          (data.series || []).map((item) => ({ value: item.key, label: `${tri(item.name_tri, lang)} (${item.poseCount})` })),
                          filters.pSeries,
                      ),
                      filterSelect(
                          "pCategory",
                          T.category,
                          categoryOptions,
                          filters.pCategory,
                      ),
                      filterSelect(
                          "pAngle",
                          T.angle,
                          (data.angles || []).map((item) => ({ value: item.key, label: tri(item.name_tri, lang) })),
                          filters.pAngle,
                      ),
                  ]
                : collection === "costume"
                  ? [
                        filterSelect(
                            "cSeason",
                            T.season,
                            (data.costumeCategories || []).map((item) => ({ value: item.key, label: tri(item.name_tri, lang) })),
                            filters.cSeason,
                        ),
                        filterSelect(
                            "cGroup",
                            T.group,
                            (data.costumeGroups || []).map((item) => ({ value: item.key, label: tri(item.name_tri, lang) })),
                            filters.cGroup,
                        ),
                        filterSelect("cColor", T.color, categoryOptions, filters.cColor),
                    ]
                  : [
                        filterSelect(
                            "oSections",
                            T.section,
                            (data.portraitSections || []).map((item) => ({ value: item.key, label: tri(item.name_tri, lang) })),
                            filters.oSections,
                        ),
                        filterSelect(
                            "oHair",
                            T.hair,
                            (data.portraitHairs || []).map((item) => ({ value: item.key, label: tri(item.name_tri, lang) })),
                            filters.oHair,
                        ),
                    ],
        );

        const searchRow = h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: 6, padding: "8px 10px" } },
            h("input", {
                type: "search",
                value: query,
                "data-poseatlas-search": "true",
                placeholder: T.search,
                onChange: (event) => setQuery(event.target.value),
                style: {
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "6px 8px",
                    borderRadius: 6,
                    border: `1px solid ${theme.node.stroke}`,
                    background: theme.node.fill,
                    color: theme.node.text,
                    fontSize: 12,
                    outline: "none",
                },
            }),
            filterRow,
        );

        const renderEntryCard = (entry) => {
            const active = selected?.file === entry.file;
            const title = entryTitle(entry, lang);
            return h(
                "div",
                {
                    key: entry.file,
                    "data-poseatlas": "card",
                    "data-poseatlas-file": entry.file,
                    title: entry.labels?.[lang] || entry.label || title,
                    onClick: () => setSelected(entry),
                    style: {
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        padding: 5,
                        borderRadius: 8,
                        border: `1px solid ${active ? theme.node.activeStroke : theme.node.stroke}`,
                        background: active ? theme.node.fill : "transparent",
                        cursor: "pointer",
                        minWidth: 0,
                    },
                },
                h(
                    "div",
                    { style: { width: "100%", aspectRatio: String(entryRatio(entry)), borderRadius: 6, overflow: "hidden", background: theme.node.fill } },
                    h("img", {
                        src: assetUrl(entry.thumb),
                        alt: "",
                        draggable: false,
                        loading: "lazy",
                        decoding: "async",
                        style: { width: "100%", height: "100%", objectFit: "contain", display: "block", pointerEvents: "none" },
                    }),
                ),
                h("div", { style: { fontSize: 10, color: theme.node.muted, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, entry.no || entry.id),
                h(
                    "div",
                    {
                        style: {
                            fontSize: 11,
                            lineHeight: 1.35,
                            color: theme.node.text,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            wordBreak: "break-word",
                        },
                    },
                    entryName(entry, lang),
                ),
            );
        };

        const grid = h(
            "div",
            {
                style: {
                    flex: 1,
                    minHeight: 0,
                    overflowY: "auto",
                    overflowX: "hidden",
                    padding: "8px 10px",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(116px, 1fr))",
                    gap: 8,
                    alignContent: "start",
                },
            },
            visible.length
                ? poseGroups
                    ? visible.map((variants) =>
                          h(PoseCard, {
                              key: variants[0].id,
                              variants,
                              lang,
                              theme,
                              selectedKey: selected?.file,
                              onSelect: setSelected,
                          }),
                      )
                    : visible.map(renderEntryCard)
                : h(
                      "div",
                      { style: { gridColumn: "1 / -1", padding: "28px 0", textAlign: "center", fontSize: 12, color: theme.node.muted } },
                      T.empty,
                  ),
        );

        const inUseNow = Boolean(selected && confirmed && confirmed.file === selected.file && confirmed.url === effectiveImageUrl);
        const footer = selected
            ? h(
                  "div",
                  {
                      style: {
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "8px 10px",
                          borderTop: `1px solid ${theme.node.stroke}`,
                          background: theme.node.fill,
                          borderRadius: "0 0 8px 8px",
                          minWidth: 0,
                      },
                  },
                  h("img", {
                      src: depthPreviewUrl || assetUrl(selected.thumb),
                      alt: "",
                      draggable: false,
                      "data-poseatlas-preview": depthPreviewUrl ? "depth" : "lineart",
                      style: { width: 48, height: 64, objectFit: "contain", borderRadius: 4, background: theme.node.panel, flex: "none" },
                  }),
                  h(
                      "div",
                      { style: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 } },
                      h("div", { style: { fontSize: 12, fontWeight: 600, color: theme.node.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, entryTitle(selected, lang)),
                      h(
                          "div",
                          { style: { fontSize: 10, color: theme.node.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } },
                          `${selected.label || ""}`,
                      ),
                      selected.collection === "pose" && selected.depth_file
                          ? h(
                                "label",
                                {
                                    title: T.depthHint,
                                    style: { display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: theme.node.muted, cursor: "pointer", whiteSpace: "nowrap" },
                                },
                                h("input", {
                                    type: "checkbox",
                                    checked: depthChoice,
                                    disabled: depthLoading,
                                    "data-poseatlas-depth-toggle": "true",
                                    onChange: (event) => {
                                        void toggleDepth(event.target.checked);
                                    },
                                    style: { margin: 0 },
                                }),
                                depthLoading ? T.depthLoading : T.useDepth,
                            )
                          : null,
                  ),
                  h(
                      "button",
                      {
                          type: "button",
                          "data-poseatlas-action": "use",
                          disabled: depthLoading,
                          style: { ...buttonStyle(theme, true), opacity: depthLoading ? 0.55 : 1 },
                          onClick: () => useEntry(selected, effectiveImageUrl, Boolean(depthPreviewUrl)),
                      },
                      inUseNow ? T.inUse : T.useImage,
                  ),
                  h(
                      "button",
                      {
                          type: "button",
                          "data-poseatlas-action": "add",
                          disabled: depthLoading,
                          style: { ...buttonStyle(theme), opacity: depthLoading ? 0.55 : 1 },
                          onClick: () => addToCanvas(selected, effectiveImageUrl, Boolean(depthPreviewUrl)),
                      },
                      T.addToCanvas,
                  ),
                  h(
                      "button",
                      {
                          type: "button",
                          "data-poseatlas-action": "download",
                          disabled: depthLoading,
                          style: { ...buttonStyle(theme), opacity: depthLoading ? 0.55 : 1 },
                          onClick: () => downloadEntry(selected, effectiveImageUrl, Boolean(depthPreviewUrl)),
                      },
                      T.download,
                  ),
                  h("button", { type: "button", "data-poseatlas-action": "copy", style: buttonStyle(theme), onClick: () => copyEntryName(selected) }, T.copyName),
                  h(
                      "button",
                      {
                          type: "button",
                          "data-poseatlas-action": "close",
                          title: T.close,
                          style: { ...buttonStyle(theme), padding: "4px 7px" },
                          onClick: () => setSelected(null),
                      },
                      "×",
                  ),
              )
            : h(
                  "div",
                  { style: { padding: "7px 10px", borderTop: `1px solid ${theme.node.stroke}`, fontSize: 10, color: theme.node.faint, lineHeight: 1.4 } },
                  h("div", null, T.hint),
                  h("div", { style: { marginTop: 2 } }, T.credit),
              );

        return h(
            "div",
            {
                "data-poseatlas-root": "ready",
                style: {
                    height: "100%",
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    boxSizing: "border-box",
                    color: theme.node.text,
                    background: theme.node.panel,
                    borderRadius: 8,
                    overflow: "hidden",
                    fontSize: 12,
                    userSelect: "none",
                },
            },
            header,
            tabs,
            searchRow,
            h(
                "div",
                { style: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 10px 4px", fontSize: 10, color: theme.node.muted } },
                h("span", null, `${total} ${poseGroups ? T.groups : T.items}${poseGroups ? ` / ${filtered.length} ${T.images}` : ""}`),
                limit < total
                    ? h(
                          "button",
                          {
                              type: "button",
                              "data-poseatlas-action": "more",
                              style: { ...buttonStyle(theme), padding: "2px 8px", fontSize: 10 },
                              onClick: () => setLimit((current) => current + PAGE_SIZE),
                          },
                          `${T.loadMore} (+${Math.min(PAGE_SIZE, total - limit)})`,
                      )
                    : null,
            ),
            grid,
            footer,
        );
    }

    return {
        id: "poseatlas",
        name: "PoseAtlas 图库",
        version: "1.2.1",
        description: "姿势 / 服饰 / 肖像三图鉴；确认使用后图库节点可直接作为图片输入给连到的节点，也可加入画布成为图片节点。姿势可选择按需拉取深度图并缓存到本机。素材来自 RuiC-PoseAtlas / ComfyUI-PoseAtlas（© giaaibusi）。",
        defaultEnabled: true,
        nodes: [
            {
                type: NODE_TYPE,
                title: "PoseAtlas 图库",
                icon: h("span", { style: { fontSize: 13, fontWeight: 800 } }, "姿"),
                showInCreateMenu: true,
                defaultSize: { width: 860, height: 680 },
                defaultMetadata: { collection: "pose" },
                hasSourceHandle: true,
                resource: selectedImageResource,
                Content,
            },
        ],
    };
}
