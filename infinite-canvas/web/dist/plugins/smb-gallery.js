// SMB 图库插件：浏览 Windows 已连接的 SMB 共享（UNC 或映射盘），支持图片和视频；确认使用后可直接作为图片/视频输入给连到的节点，也可加入画布成为对应媒体节点。
// 浏览器不直连 SMB；由启动器的 /plugins/smb-gallery/ 接口只读读取，缩略图由启动器缓存到本机。
export default function (runtime) {
    const { React } = runtime;
    const h = React.createElement;
    const { useCallback, useEffect, useRef, useState } = React;

    const NODE_TYPE = "smb-gallery:gallery";
    const API_BASE = "/plugins/smb-gallery/api";
    const PAGE_SIZE = 48;
    const LAST_PATH_KEY = "lastPath";

    // 图库节点本身作为上游资源：确认使用后，连到的生成节点/提示词桥可直接读取这张图或视频。
    const selectedMediaResource = (node) => {
        const image = node?.metadata?.selectedImage;
        if (image && image.url) return { kind: "image", url: String(image.url) };
        const video = node?.metadata?.selectedVideo;
        if (video && video.url) return { kind: "video", url: String(video.url) };
        return null;
    };

    const UI = {
        title: "SMB 图库",
        setupTitle: "连接 Windows 共享",
        setupHint: "读取这台 Windows 电脑已经连好的 SMB 共享（UNC 或映射盘），支持图片和视频，不需要在这里输入账号密码。",
        pathLabel: "共享路径",
        pathPlaceholder: "例如 Z:\\图片 或 \\\\192.168.3.100\\share\\图片",
        connect: "连接",
        connecting: "正在连接…",
        cancel: "返回图库",
        setupRemember: "路径会保存在这个节点里。下次打开这个节点直接进图库，新节点会带出上次用过的路径。",
        setupCredentialHint: "凭据沿用当前 Windows 登录。如果资源管理器能直接打开这个目录，这里一般也能读；打不开时先在 Windows 里保存共享凭据或映射盘符。",
        loading: "正在读取文件夹…",
        loadMore: "加载更多",
        loadingMore: "加载中…",
        refresh: "刷新",
        change: "更换路径",
        up: "↑ 上一级",
        searchPlaceholder: "在当前文件夹按文件名搜索图片或视频",
        addToCanvas: "加入画布",
        useImage: "确认使用",
        inUse: "使用中",
        used: "已确认，连到的节点会直接读取所选文件",
        adding: "正在读取原文件…",
        confirming: "正在读取视频信息…",
        reading: "读取中…",
        download: "下载原文件",
        close: "关闭",
        added: "已加入画布",
        emptyFolder: "这个文件夹里没有图片或视频",
        emptyFolderWithSubfolders: "这个文件夹里没有图片或视频，点上面的文件夹继续",
        emptySearch: "没有匹配的文件名",
        hint: "点击缩略图选择，再点「确认使用」直接给连到的节点读取（不新建节点）；双击也会确认使用。视频可在底部试播；「加入画布」会生成对应的图片或视频节点。",
        errorTitle: "读取失败",
        retry: "重试",
        notImageFolder: "这里不是图片/视频文件夹",
        offline: "连接不到画布本机接口，请确认画布由启动器打开，并重启过启动器",
        oldLauncher: "画布启动器没有提供 SMB 图库接口，请重启启动器后再试",
        kindAll: "全部",
        kindImage: "图片",
        kindVideo: "视频",
        videoHint: "浏览器无法播放的格式，仍可下载，或加入画布后交给工作流处理。",
    };

    function listUrl(pathValue, options = {}) {
        const params = new URLSearchParams();
        params.set("path", pathValue);
        params.set("offset", String(options.offset || 0));
        params.set("limit", String(options.limit || PAGE_SIZE));
        params.set("kind", options.kind || "all");
        if (options.q) params.set("q", options.q);
        return `${API_BASE}/list?${params.toString()}`;
    }

    async function getJson(url) {
        let response;
        try {
            response = await fetch(url, { cache: "no-store" });
        } catch {
            throw new Error(UI.offline);
        }
        const contentType = String(response.headers.get("content-type") || "");
        let payload = null;
        if (contentType.includes("application/json")) {
            try {
                payload = await response.json();
            } catch {
                payload = null;
            }
        }
        if (!payload) {
            if (response.ok && contentType.includes("text/html")) throw new Error(UI.oldLauncher);
            throw new Error(`请求失败（HTTP ${response.status}）`);
        }
        if (!response.ok || payload.ok === false) throw new Error(payload.error || `请求失败（HTTP ${response.status}）`);
        return payload;
    }

    function samePath(a, b) {
        const norm = (value) => String(value || "").replace(/\\+$/g, "").toLowerCase();
        return norm(a) === norm(b);
    }

    function measureImage(url) {
        return new Promise((resolve) => {
            const image = new Image();
            image.onload = () => resolve({ width: image.naturalWidth || 0, height: image.naturalHeight || 0 });
            image.onerror = () => resolve({ width: 0, height: 0 });
            image.src = url;
        });
    }

    function measureVideo(url) {
        return new Promise((resolve) => {
            const video = document.createElement("video");
            let settled = false;
            const timer = window.setTimeout(() => finish({ width: 0, height: 0, durationMs: 0 }), 15000);
            const finish = (meta) => {
                if (settled) return;
                settled = true;
                window.clearTimeout(timer);
                video.removeAttribute("src");
                try {
                    video.load();
                } catch {
                    // ignore
                }
                resolve(meta);
            };
            video.preload = "metadata";
            video.muted = true;
            video.playsInline = true;
            video.onloadedmetadata = () =>
                finish({
                    width: video.videoWidth || 0,
                    height: video.videoHeight || 0,
                    durationMs: Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : 0,
                });
            video.onerror = () => finish({ width: 0, height: 0, durationMs: 0 });
            video.src = url;
        });
    }

    function inputStyle(theme) {
        return {
            width: "100%",
            boxSizing: "border-box",
            padding: "6px 8px",
            borderRadius: 6,
            border: `1px solid ${theme.node.stroke}`,
            background: theme.node.fill,
            color: theme.node.text,
            fontSize: 12,
            outline: "none",
        };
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

    function SetupView({ theme, initialPath, canCancel, onCancel, onConnected }) {
        const [pathValue, setPathValue] = useState(initialPath || "");
        const [busy, setBusy] = useState(false);
        const [error, setError] = useState("");

        useEffect(() => {
            if (!initialPath) return;
            setPathValue((current) => current || initialPath);
        }, [initialPath]);

        const connect = async () => {
            const value = pathValue.trim();
            if (!value || busy) return;
            setBusy(true);
            setError("");
            try {
                const payload = await getJson(listUrl(value, { offset: 0, limit: PAGE_SIZE }));
                onConnected(payload);
            } catch (err) {
                setError(String(err?.message || err));
            } finally {
                setBusy(false);
            }
        };

        return h(
            "div",
            {
                "data-smbgallery-root": "setup",
                style: {
                    height: "100%",
                    width: "100%",
                    boxSizing: "border-box",
                    display: "flex",
                    flexDirection: "column",
                    color: theme.node.text,
                    background: theme.node.panel,
                    borderRadius: 8,
                    overflow: "hidden",
                },
            },
            h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: 8, padding: "8px 10px 6px", borderBottom: `1px solid ${theme.node.stroke}` } },
                h("span", { style: { fontSize: 13, fontWeight: 700 } }, UI.title),
                h("span", { style: { fontSize: 11, color: theme.node.muted } }, UI.setupTitle),
            ),
            h(
                "div",
                { style: { flex: 1, overflowY: "auto", padding: "18px 24px", display: "flex", flexDirection: "column", gap: 14 } },
                h("div", { style: { fontSize: 12, lineHeight: 1.6, color: theme.node.muted, maxWidth: 620 } }, UI.setupHint),
                h(
                    "div",
                    { style: { display: "flex", flexDirection: "column", gap: 6, maxWidth: 640 } },
                    h("label", { style: { fontSize: 11, fontWeight: 600, color: theme.node.muted } }, UI.pathLabel),
                    h(
                        "div",
                        { style: { display: "flex", gap: 8 } },
                        h("input", {
                            type: "text",
                            value: pathValue,
                            "data-smbgallery-path": "true",
                            placeholder: UI.pathPlaceholder,
                            disabled: busy,
                            onChange: (event) => {
                                setPathValue(event.target.value);
                                setError("");
                            },
                            onKeyDown: (event) => {
                                if (event.key === "Enter") void connect();
                            },
                            style: { ...inputStyle(theme), flex: 1, minWidth: 0, userSelect: "text" },
                        }),
                        h(
                            "button",
                            {
                                type: "button",
                                "data-smbgallery-action": "connect",
                                disabled: busy || !pathValue.trim(),
                                onClick: () => void connect(),
                                style: { ...buttonStyle(theme, true), opacity: busy || !pathValue.trim() ? 0.55 : 1 },
                            },
                            busy ? UI.connecting : UI.connect,
                        ),
                    ),
                    error
                        ? h("div", { "data-smbgallery-error": "true", style: { fontSize: 11, color: "#dc2626", lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word" } }, `${UI.errorTitle}：${error}`)
                        : null,
                ),
                canCancel
                    ? h(
                          "button",
                          {
                              type: "button",
                              "data-smbgallery-action": "cancel",
                              onClick: onCancel,
                              style: { ...buttonStyle(theme), alignSelf: "flex-start" },
                          },
                          UI.cancel,
                      )
                    : null,
                h("div", { style: { fontSize: 11, lineHeight: 1.6, color: theme.node.faint, maxWidth: 640 } }, UI.setupRemember),
                h("div", { style: { fontSize: 11, lineHeight: 1.6, color: theme.node.faint, maxWidth: 640 } }, UI.setupCredentialHint),
            ),
        );
    }

    function Content({ ctx }) {
        const theme = ctx.theme;
        const storedPath = String(ctx.node.metadata?.smbPath || "").trim();
        const confirmed = ctx.node?.metadata?.selectedImage || ctx.node?.metadata?.selectedVideo;
        const [rootPath, setRootPath] = useState(storedPath);
        const [currentPath, setCurrentPath] = useState(storedPath);
        const [configuring, setConfiguring] = useState(!storedPath);
        const [prefill, setPrefill] = useState(storedPath);
        const [queryInput, setQueryInput] = useState("");
        const [query, setQuery] = useState("");
        const [kindFilter, setKindFilter] = useState("all");
        const [list, setList] = useState({
            loaded: false,
            loading: Boolean(storedPath),
            loadingMore: false,
            error: "",
            items: [],
            folders: [],
            counts: { image: 0, video: 0 },
            parent: null,
            total: 0,
            hasMore: false,
        });
        const [selected, setSelected] = useState(null);
        const [notice, setNotice] = useState("");
        const [adding, setAdding] = useState(false);
        const [confirming, setConfirming] = useState(false);
        const requestSeq = useRef(0);
        const placedRef = useRef([]);
        const addingRef = useRef(false);
        const confirmingRef = useRef(false);
        const videoMetaRef = useRef(new Map());

        useEffect(() => {
            if (storedPath) return undefined;
            let alive = true;
            ctx.storage
                .get(LAST_PATH_KEY)
                .then((value) => {
                    if (alive && typeof value === "string" && value.trim()) setPrefill(value.trim());
                })
                .catch(() => {});
            return () => {
                alive = false;
            };
        }, [storedPath, ctx]);

        useEffect(() => {
            const timer = window.setTimeout(() => setQuery(queryInput.trim()), 250);
            return () => window.clearTimeout(timer);
        }, [queryInput]);

        useEffect(() => {
            if (!notice) return undefined;
            const timer = window.setTimeout(() => setNotice(""), 2200);
            return () => window.clearTimeout(timer);
        }, [notice]);

        const getVideoMeta = useCallback((entry) => {
            const cached = videoMetaRef.current.get(entry.path);
            if (cached) return Promise.resolve(cached);
            return measureVideo(entry.url).then((meta) => {
                videoMetaRef.current.set(entry.path, meta);
                return meta;
            });
        }, []);

        const loadPage = useCallback(async (pathValue, queryValue, kindValue, offset, append) => {
            const seq = (requestSeq.current += 1);
            if (append) {
                setList((current) => ({ ...current, loadingMore: true, error: "" }));
            } else {
                setList({
                    loaded: false,
                    loading: true,
                    loadingMore: false,
                    error: "",
                    items: [],
                    folders: [],
                    counts: { image: 0, video: 0 },
                    parent: null,
                    total: 0,
                    hasMore: false,
                });
            }
            try {
                const payload = await getJson(listUrl(pathValue, { offset, limit: PAGE_SIZE, q: queryValue, kind: kindValue }));
                if (seq !== requestSeq.current) return;
                const rawItems = Array.isArray(payload.items)
                    ? payload.items
                    : (payload.images || []).map((item) => ({ ...item, kind: "image" }));
                const pageItems = rawItems.filter((item) => kindValue === "all" || (item.kind || "image") === kindValue);
                const fallbackImageTotal =
                    Number(payload.totalImages ?? (payload.totalVideos == null ? payload.total : 0)) ||
                    rawItems.filter((item) => (item.kind || "image") === "image").length;
                const fallbackVideoTotal =
                    Number(payload.totalVideos) || rawItems.filter((item) => item.kind === "video").length;
                const counts =
                    payload.counts && typeof payload.counts === "object"
                        ? {
                              image: Number(payload.counts.image) || 0,
                              video: Number(payload.counts.video) || 0,
                          }
                        : { image: fallbackImageTotal, video: fallbackVideoTotal };
                setList((current) => ({
                    loaded: true,
                    loading: false,
                    loadingMore: false,
                    error: "",
                    items: append ? [...current.items, ...pageItems] : pageItems,
                    folders: payload.folders || [],
                    counts,
                    parent: payload.parent || null,
                    total: Number(payload.total) || 0,
                    hasMore: Boolean(payload.hasMore),
                }));
            } catch (error) {
                if (seq !== requestSeq.current) return;
                setList((current) => ({
                    ...current,
                    loaded: true,
                    loading: false,
                    loadingMore: false,
                    error: String(error?.message || error),
                }));
            }
        }, []);

        useEffect(() => {
            if (!rootPath || configuring || !currentPath) return;
            void loadPage(currentPath, query, kindFilter, 0, false);
        }, [rootPath, configuring, currentPath, query, kindFilter, loadPage]);

        const goTo = useCallback((target) => {
            setCurrentPath(target);
            setQueryInput("");
            setQuery("");
            setSelected(null);
            setNotice("");
        }, []);

        const handleConnected = useCallback(
            (payload) => {
                const nextPath = String(payload?.path || "").trim();
                if (!nextPath) return;
                setRootPath(nextPath);
                setCurrentPath(nextPath);
                setPrefill(nextPath);
                setQueryInput("");
                setQuery("");
                setKindFilter("all");
                setSelected(null);
                setNotice("");
                setConfiguring(false);
                ctx.updateMetadata({ smbPath: nextPath });
                Promise.resolve(ctx.storage.set(LAST_PATH_KEY, nextPath)).catch(() => {});
            },
            [ctx],
        );

        const refresh = () => {
            if (!currentPath) return;
            videoMetaRef.current.clear();
            void loadPage(currentPath, query, kindFilter, 0, false);
        };

        const loadMore = () => {
            if (!currentPath || list.loadingMore || !list.hasMore) return;
            void loadPage(currentPath, query, kindFilter, list.items.length, true);
        };

        const downloadEntry = (entry) => {
            if (!entry) return;
            const anchor = document.createElement("a");
            anchor.href = entry.url;
            anchor.download = entry.name || "image";
            anchor.style.display = "none";
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
        };

        const addEntry = useCallback(
            async (entry) => {
                if (!entry || addingRef.current) return;
                addingRef.current = true;
                setAdding(true);
                setNotice("");
                try {
                    const isVideo = entry.kind === "video";
                    const measured = isVideo ? await getVideoMeta(entry) : await measureImage(entry.url);
                    let width = 300;
                    let height = 300;
                    if (measured.width > 0 && measured.height > 0) {
                        height = Math.round((width * measured.height) / measured.width);
                        if (height > 560) {
                            height = 560;
                            width = Math.round((height * measured.width) / measured.height);
                        }
                    }
                    const my = ctx.node;
                    const rects = [
                        ...ctx.getNodes().map((node) => ({
                            x: node.position.x,
                            y: node.position.y,
                            width: node.width,
                            height: node.height,
                        })),
                        ...placedRef.current,
                    ];
                    let x = my.position.x + my.width + 70;
                    let y = my.position.y;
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
                    const id = `smb-gallery-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                    const metadata = {
                        content: entry.url,
                        status: "success",
                        prompt: "",
                        bytes: entry.size,
                        mimeType: entry.mimeType || (isVideo ? "video/mp4" : "image/png"),
                    };
                    if (measured.width > 0 && measured.height > 0) {
                        metadata.naturalWidth = measured.width;
                        metadata.naturalHeight = measured.height;
                    }
                    if (isVideo) metadata.durationMs = measured.durationMs || 0;
                    ctx.applyOps([
                        {
                            type: "add_node",
                            id,
                            nodeType: isVideo ? "video" : "image",
                            title: entry.name || (isVideo ? "SMB 视频" : "SMB 图片"),
                            position: { x, y },
                            width,
                            height,
                            metadata,
                        },
                    ]);
                    setNotice(UI.added);
                } catch (error) {
                    setNotice(`加入失败：${String(error?.message || error)}`);
                } finally {
                    addingRef.current = false;
                    setAdding(false);
                }
            },
            [ctx, getVideoMeta],
        );

        const useEntry = useCallback(
            async (entry) => {
                if (!entry || confirmingRef.current) return;
                confirmingRef.current = true;
                setConfirming(true);
                setNotice("");
                try {
                    const isVideo = entry.kind === "video";
                    let videoMeta = { width: 0, height: 0, durationMs: 0 };
                    if (isVideo) {
                        setNotice(UI.confirming);
                        videoMeta = await getVideoMeta(entry);
                    }
                    const mimeType = entry.mimeType || (isVideo ? "video/mp4" : "image/png");
                    const selectedMedia = {
                        kind: isVideo ? "video" : "image",
                        url: entry.url,
                        name: entry.name || (isVideo ? "SMB 视频" : "SMB 图片"),
                        path: entry.path || "",
                        source: "smb",
                        bytes: entry.size,
                        mimeType,
                    };
                    if (isVideo) {
                        selectedMedia.width = videoMeta.width;
                        selectedMedia.height = videoMeta.height;
                        selectedMedia.durationMs = videoMeta.durationMs;
                    }
                    ctx.updateMetadata({
                        ...(isVideo
                            ? { selectedVideo: selectedMedia, selectedImage: null }
                            : { selectedImage: selectedMedia, selectedVideo: null }),
                        // 画布核心读取插件视频资源时会用这两个顶层字段。
                        mimeType,
                        durationMs: isVideo ? videoMeta.durationMs : null,
                        naturalWidth: isVideo ? videoMeta.width : null,
                        naturalHeight: isVideo ? videoMeta.height : null,
                    });
                    setNotice(UI.used);
                } catch (error) {
                    setNotice(`确认失败：${String(error?.message || error)}`);
                } finally {
                    confirmingRef.current = false;
                    setConfirming(false);
                }
            },
            [ctx, getVideoMeta],
        );

        if (configuring) {
            return h(SetupView, {
                theme,
                initialPath: prefill,
                canCancel: Boolean(rootPath),
                onCancel: () => setConfiguring(false),
                onConnected: handleConnected,
            });
        }

        const header = h(
            "div",
            {
                style: {
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "8px 10px 6px",
                    borderBottom: `1px solid ${theme.node.stroke}`,
                    minWidth: 0,
                },
            },
            h("span", { style: { fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" } }, UI.title),
            h(
                "span",
                { style: { flex: 1, minWidth: 0, fontSize: 11, color: theme.node.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                notice || (confirmed?.name ? `${UI.inUse}：${confirmed.name}` : rootPath),
            ),
            h(
                "button",
                { type: "button", "data-smbgallery-action": "refresh", style: { ...buttonStyle(theme), padding: "3px 8px" }, onClick: refresh },
                UI.refresh,
            ),
            h(
                "button",
                {
                    type: "button",
                    "data-smbgallery-action": "change",
                    style: { ...buttonStyle(theme), padding: "3px 8px" },
                    onClick: () => {
                        setPrefill(rootPath || currentPath);
                        setConfiguring(true);
                    },
                },
                UI.change,
            ),
        );

        const canGoUp = Boolean(list.parent) && !samePath(currentPath, rootPath);
        const pathRow = h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: 6, padding: "6px 10px 0", minWidth: 0 } },
            canGoUp
                ? h(
                      "button",
                      {
                          type: "button",
                          "data-smbgallery-action": "up",
                          style: { ...buttonStyle(theme), padding: "2px 7px", fontSize: 10 },
                          onClick: () => goTo(list.parent),
                      },
                      UI.up,
                  )
                : null,
            h(
                "span",
                {
                    title: currentPath,
                    "data-smbgallery-current-path": currentPath,
                    style: {
                        flex: 1,
                        minWidth: 0,
                        fontSize: 11,
                        color: theme.node.muted,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        textAlign: "left",
                    },
                },
                currentPath,
            ),
        );

        const searchRow = h(
            "div",
            { style: { padding: "6px 10px" } },
            h("input", {
                type: "search",
                value: queryInput,
                "data-smbgallery-search": "true",
                placeholder: UI.searchPlaceholder,
                onChange: (event) => {
                    setQueryInput(event.target.value);
                    setSelected(null);
                },
                style: inputStyle(theme),
            }),
        );

        const kindLabels = { all: UI.kindAll, image: UI.kindImage, video: UI.kindVideo };
        const filterRow = h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: 6, padding: "0 10px 6px" } },
            ["all", "image", "video"].map((kind) => {
                const active = kindFilter === kind;
                const count = kind === "all" ? list.counts.image + list.counts.video : list.counts[kind] || 0;
                return h(
                    "button",
                    {
                        key: kind,
                        type: "button",
                        "data-smbgallery-filter": kind,
                        "aria-pressed": active,
                        onClick: () => {
                            if (active) return;
                            setKindFilter(kind);
                            setSelected(null);
                            setNotice("");
                        },
                        style: { ...buttonStyle(theme, active), padding: "2px 8px", fontSize: 10 },
                    },
                    `${kindLabels[kind]} ${count}`,
                );
            }),
        );

        const rows = [];
        if (list.folders.length) {
            rows.push(
                h(
                    "div",
                    {
                        key: "folders",
                        style: { display: "flex", flexWrap: "wrap", gap: 6, padding: "0 10px 6px" },
                    },
                    list.folders.map((folder) =>
                        h(
                            "button",
                            {
                                key: folder.path,
                                type: "button",
                                "data-smbgallery-folder": folder.path,
                                onClick: () => goTo(folder.path),
                                title: folder.path,
                                style: {
                                    ...buttonStyle(theme),
                                    fontWeight: 500,
                                    maxWidth: 240,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                },
                            },
                            `📁 ${folder.name}`,
                        ),
                    ),
                ),
            );
        }

        const totalItems = list.items.length;
        const emptyError = Boolean(list.error) && totalItems === 0 && list.folders.length === 0;
        const kindLabel = kindFilter === "video" ? UI.kindVideo : kindFilter === "image" ? UI.kindImage : "图片或视频";
        const emptyText = query
            ? UI.emptySearch
            : list.folders.length
              ? `这个文件夹里没有${kindLabel}，点上面的文件夹继续`
              : `这个文件夹里没有${kindLabel}`;
        if (!(list.loading && !list.loaded) && !emptyError) {
            rows.push(
                h(
                    "div",
                    {
                        key: "status",
                        style: {
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            padding: "0 10px 4px",
                            fontSize: 10,
                            color: theme.node.muted,
                        },
                    },
                    h("span", null, `${totalItems} / ${list.total} 项`),
                    list.hasMore
                        ? h(
                              "button",
                              {
                                  type: "button",
                                  "data-smbgallery-action": "more",
                                  disabled: list.loadingMore,
                                  style: { ...buttonStyle(theme), padding: "2px 8px", fontSize: 10, opacity: list.loadingMore ? 0.55 : 1 },
                                  onClick: loadMore,
                              },
                              list.loadingMore ? UI.loadingMore : `${UI.loadMore} (+${Math.min(PAGE_SIZE, list.total - totalItems)})`,
                          )
                        : null,
                ),
            );
            if (list.error) {
                rows.push(
                    h(
                        "div",
                        { key: "inline-error", style: { margin: "0 10px 6px", fontSize: 11, color: "#dc2626", wordBreak: "break-word" } },
                        `${UI.errorTitle}：${list.error}`,
                    ),
                );
            }
            rows.push(
                h(
                    "div",
                    {
                        key: "grid",
                        className: "thin-scrollbar",
                        style: {
                            flex: 1,
                            minHeight: 0,
                            overflowY: "auto",
                            overflowX: "hidden",
                            padding: "4px 10px 8px",
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fill, minmax(132px, 1fr))",
                            gap: 8,
                            alignContent: "start",
                        },
                    },
                    totalItems === 0
                        ? h(
                              "div",
                              { style: { gridColumn: "1 / -1", padding: "30px 0", textAlign: "center", fontSize: 12, color: theme.node.muted } },
                              emptyText,
                          )
                        : list.items.map((entry) => {
                              const active = selected?.path === entry.path;
                              const isVideo = entry.kind === "video";
                              return h(
                                  "div",
                                  {
                                      key: entry.path,
                                      "data-smbgallery-card": entry.path,
                                      "data-smbgallery-kind": entry.kind || "image",
                                      title: `${isVideo ? "视频：" : ""}${entry.name}\n${entry.path}`,
                                      onClick: () => {
                                          setSelected(entry);
                                          setNotice("");
                                      },
                                      onDoubleClick: (event) => {
                                          event.stopPropagation();
                                          void useEntry(entry);
                                      },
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
                                      {
                                          style: {
                                              width: "100%",
                                              aspectRatio: "1",
                                              borderRadius: 6,
                                              overflow: "hidden",
                                              background: theme.node.fill,
                                              position: "relative",
                                          },
                                      },
                                      isVideo
                                          ? h(
                                                "div",
                                                {
                                                    style: {
                                                        position: "absolute",
                                                        inset: 0,
                                                        display: "flex",
                                                        alignItems: "center",
                                                        justifyContent: "center",
                                                        fontSize: 26,
                                                        color: theme.node.muted,
                                                    },
                                                },
                                                "🎬",
                                            )
                                          : null,
                                      h("img", {
                                          src: entry.thumb,
                                          alt: "",
                                          "data-smbgallery-thumb": "true",
                                          draggable: false,
                                          loading: "lazy",
                                          decoding: "async",
                                          onError: (event) => {
                                              const image = event.currentTarget;
                                              if (isVideo) {
                                                  image.style.visibility = "hidden";
                                                  return;
                                              }
                                              if (image.dataset.fallback !== "1") {
                                                  image.dataset.fallback = "1";
                                                  image.src = entry.url;
                                              }
                                          },
                                          style: {
                                              position: isVideo ? "absolute" : "static",
                                              inset: isVideo ? 0 : undefined,
                                              width: "100%",
                                              height: "100%",
                                              objectFit: "contain",
                                              display: "block",
                                              pointerEvents: "none",
                                          },
                                      }),
                                      isVideo
                                          ? h(
                                                "div",
                                                {
                                                    style: {
                                                        position: "absolute",
                                                        left: 6,
                                                        bottom: 6,
                                                        padding: "2px 6px",
                                                        borderRadius: 999,
                                                        background: "rgba(0,0,0,.65)",
                                                        color: "#fff",
                                                        fontSize: 10,
                                                        fontWeight: 700,
                                                        lineHeight: 1.3,
                                                        pointerEvents: "none",
                                                    },
                                                },
                                                `▶ ${UI.kindVideo}`,
                                            )
                                          : null,
                                  ),
                                  h(
                                      "div",
                                      {
                                          style: {
                                              fontSize: 10,
                                              lineHeight: 1.35,
                                              color: theme.node.text,
                                              display: "-webkit-box",
                                              WebkitLineClamp: 2,
                                              WebkitBoxOrient: "vertical",
                                              overflow: "hidden",
                                              wordBreak: "break-all",
                                          },
                                      },
                                      entry.name,
                                  ),
                              );
                          }),
                ),
            );
        }

        let body;
        if (list.loading && !list.loaded) {
            body = h(
                "div",
                { style: { flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: theme.node.muted } },
                UI.loading,
            );
        } else if (emptyError) {
            body = h(
                "div",
                {
                    "data-smbgallery-error": "true",
                    style: { flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 18, textAlign: "center" },
                },
                h("div", { style: { fontSize: 12, fontWeight: 600, color: "#dc2626" } }, `${UI.errorTitle}：${list.error}`),
                h(
                    "div",
                    { style: { display: "flex", gap: 8 } },
                    h("button", { type: "button", style: buttonStyle(theme, true), onClick: refresh }, UI.retry),
                    h(
                        "button",
                        {
                            type: "button",
                            "data-smbgallery-action": "change",
                            style: buttonStyle(theme),
                            onClick: () => {
                                setPrefill(rootPath || currentPath);
                                setConfiguring(true);
                            },
                        },
                        UI.change,
                    ),
                ),
            );
        } else {
            body = h("div", { style: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" } }, rows);
        }

        const selectedIsVideo = selected?.kind === "video";
        const footerInfo = selected
            ? h(
                  "div",
                  { style: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 } },
                  h("div", { style: { fontSize: 12, fontWeight: 600, color: theme.node.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, selected.name),
                  h("div", { style: { fontSize: 10, color: theme.node.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, selected.path),
              )
            : null;
        const footerButtons = selected
            ? [
                  h(
                      "button",
                      {
                          key: "use",
                          type: "button",
                          "data-smbgallery-action": "use",
                          disabled: confirming,
                          style: { ...buttonStyle(theme, true), opacity: confirming ? 0.55 : 1 },
                          onClick: () => void useEntry(selected),
                      },
                      confirmed?.path === selected.path ? UI.inUse : confirming ? UI.reading : UI.useImage,
                  ),
                  h(
                      "button",
                      {
                          key: "add",
                          type: "button",
                          "data-smbgallery-action": "add",
                          disabled: adding,
                          style: { ...buttonStyle(theme), opacity: adding ? 0.55 : 1 },
                          onClick: () => void addEntry(selected),
                      },
                      adding ? UI.adding : UI.addToCanvas,
                  ),
                  h(
                      "button",
                      { key: "download", type: "button", "data-smbgallery-action": "download", style: buttonStyle(theme), onClick: () => downloadEntry(selected) },
                      UI.download,
                  ),
                  h(
                      "button",
                      {
                          key: "close",
                          type: "button",
                          "data-smbgallery-action": "close",
                          title: UI.close,
                          style: { ...buttonStyle(theme), padding: "4px 7px" },
                          onClick: () => setSelected(null),
                      },
                      "×",
                  ),
              ]
            : null;
        const selectedImagePreview =
            selected && !selectedIsVideo
                ? h(
                      "div",
                      { style: { width: 48, height: 48, borderRadius: 4, overflow: "hidden", background: theme.node.panel, flex: "none" } },
                      h("img", {
                          src: selected.thumb,
                          alt: "",
                          draggable: false,
                          onError: (event) => {
                              const image = event.currentTarget;
                              if (image.dataset.fallback !== "1") {
                                  image.dataset.fallback = "1";
                                  image.src = selected.url;
                              }
                          },
                          style: { width: "100%", height: "100%", objectFit: "contain", display: "block" },
                      }),
                  )
                : null;
        const selectedVideoPlayer = selectedIsVideo
            ? h("video", {
                  key: selected.path,
                  src: selected.url,
                  poster: selected.thumb || undefined,
                  controls: true,
                  preload: "metadata",
                  playsInline: true,
                  "data-smbgallery-video": "true",
                  style: { width: "100%", maxHeight: 220, borderRadius: 6, background: "#000", display: "block" },
              })
            : null;

        const footer = selected
            ? selectedIsVideo
                ? h(
                      "div",
                      {
                          style: {
                              display: "flex",
                              flexDirection: "column",
                              gap: 8,
                              padding: "8px 10px",
                              borderTop: `1px solid ${theme.node.stroke}`,
                              background: theme.node.fill,
                              borderRadius: "0 0 8px 8px",
                              minWidth: 0,
                          },
                      },
                      selectedVideoPlayer,
                      h("div", { style: { display: "flex", alignItems: "center", gap: 10, minWidth: 0 } }, footerInfo, footerButtons),
                      h("div", { style: { fontSize: 10, color: theme.node.faint, lineHeight: 1.4 } }, UI.videoHint),
                  )
                : h(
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
                      selectedImagePreview,
                      footerInfo,
                      footerButtons,
                  )
            : h(
                  "div",
                  { style: { padding: "7px 10px", borderTop: `1px solid ${theme.node.stroke}`, fontSize: 10, color: theme.node.faint, lineHeight: 1.5 } },
                  UI.hint,
              );

        return h(
            "div",
            {
                "data-smbgallery-root": list.loading && !list.loaded ? "loading" : emptyError ? "error" : "ready",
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
            pathRow,
            searchRow,
            filterRow,
            body,
            footer,
        );
    }

    return {
        id: "smb-gallery",
        name: "SMB 图库",
        version: "1.2.0",
        description: "浏览 Windows 已连接的 SMB 共享（UNC 或映射盘）。首次连接填共享路径；支持图片和视频，缩略图缓存在本机。确认使用后图库节点可直接作为图片/视频输入给连到的节点，也可加入画布成为对应的图片/视频节点。",
        defaultEnabled: true,
        nodes: [
            {
                type: NODE_TYPE,
                title: "SMB 图库",
                icon: h("span", { style: { fontSize: 9, fontWeight: 800, letterSpacing: "-.03em" } }, "SMB"),
                showInCreateMenu: true,
                defaultSize: { width: 860, height: 680 },
                hasSourceHandle: true,
                resource: selectedMediaResource,
                Content,
            },
        ],
    };
}
