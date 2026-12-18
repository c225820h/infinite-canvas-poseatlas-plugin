import { afterAll, expect, test } from "bun:test";
import type { AiConfig, ModelCapability } from "../src/stores/use-config-store";
import type { CustomWorkflow } from "../src/stores/use-custom-workflow-store";
import type { CanvasNodeData } from "../src/types/canvas";

// Config and i18n use browser storage during module initialization.
const values = new Map<string, string>();
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
    },
});
afterAll(() => {
    if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
});

const { defaultConfig, resolveModelForCapability, useConfigStore } = await import("../src/stores/use-config-store");
const { buildGenerationConfig, nodePromptText, resolveModelForNode } = await import("../src/lib/canvas/canvas-generation-helpers");
const { buildNodeGenerationContext } = await import("../src/components/canvas/canvas-node-generation");
const { CanvasNodeType } = await import("../src/types/canvas");
const { useCustomWorkflowStore } = await import("../src/stores/use-custom-workflow-store");

const originalWorkflows = useCustomWorkflowStore.getState().workflows;
useCustomWorkflowStore.setState({
    workflows: [
        {
            id: "wf-image",
            freeId: "free-wf-image",
            name: "Image workflow",
            outputType: "image",
            kind: "image",
            mode: "t2i",
            enabled: true,
        } as unknown as CustomWorkflow,
    ],
});
afterAll(() => {
    useCustomWorkflowStore.setState({ workflows: originalWorkflows });
});

const config: AiConfig = {
    ...defaultConfig,
    videoModel: "replacement::video-b",
    channels: [
        {
            id: "replacement",
            name: "Replacement",
            baseUrl: "https://example.com",
            apiKey: "test-key",
            apiFormat: "openai",
            models: [
                { name: "video-b", capability: "video" },
                { name: "video-a", capability: "video" },
                { name: "image-a", capability: "image" },
            ],
        },
    ],
};
const ready = useConfigStore.getState().isAiConfigReady;
const videoNode = (model: string): CanvasNodeData => ({
    id: "saved-video",
    type: CanvasNodeType.Video,
    title: "Saved video",
    position: { x: 0, y: 0 },
    width: 320,
    height: 180,
    metadata: { model, videoTaskId: "original-task", videoTaskProvider: "openai", seconds: "4" },
});

test("a saved video on a removed provider is not replaced by the default video model", () => {
    const selected = buildGenerationConfig(config, videoNode("removed::video-a"), "video");
    expect(selected.model).toBe("removed::video-a");
    expect(ready(selected, selected.model)).toBe(false);
});

test("removing a model from an existing provider prevents retry even with valid credentials", () => {
    const selected = buildGenerationConfig(config, videoNode("replacement::deleted-video"), "video");
    expect(selected.model).toBe("replacement::deleted-video");
    expect(ready(selected, selected.model)).toBe(false);
});

test("task recovery rejects a missing provider instead of querying the first provider", () => {
    expect(ready(config, "removed::video-a")).toBe(false);
    expect(ready(config, "unknown-video")).toBe(false);
});

test("an explicitly selected unavailable default is not replaced by the built-in default", () => {
    const selected = buildGenerationConfig({ ...config, videoModel: "removed::video-a" }, undefined, "video");
    expect(selected.model).toBe("removed::video-a");
    expect(ready(selected, selected.model)).toBe(false);
});

test("a new node without a selection still uses its configured default", () => {
    const selected = buildGenerationConfig(config, undefined, "video");
    expect(selected.model).toBe("replacement::video-b");
    expect(ready(selected, selected.model)).toBe(true);
});

test("switching generation capability still selects a model of the new capability", () => {
    expect(resolveModelForCapability(config, "replacement::image-a", "video")).toBe("replacement::video-b");
});

test("changing only the key on the same provider preserves the saved model and task", () => {
    const node = videoNode("replacement::video-a");
    const selected = buildGenerationConfig({ ...config, channels: [{ ...config.channels[0], apiKey: "rotated-key" }] }, node, "video");
    expect(selected.model).toBe("replacement::video-a");
    expect(ready(selected, selected.model)).toBe(true);
    expect(node.metadata?.videoTaskId).toBe("original-task");
    expect(ready({ ...selected, channels: [{ ...config.channels[0], apiKey: "" }] }, selected.model)).toBe(false);
});

test("unavailable explicit selections are preserved for every generation capability", () => {
    for (const capability of ["image", "video", "text", "audio"] as ModelCapability[]) {
        expect(resolveModelForCapability(config, `removed::${capability}`, capability)).toBe(`removed::${capability}`);
    }
});

test("a custom workflow is kept for its own capability and dropped when switching capability", () => {
    expect(resolveModelForNode(config, "custom:wf-image", "image")).toBe("custom:wf-image");
    expect(resolveModelForNode(config, "custom:wf-image", "video")).toBe("replacement::video-b");
    expect(buildGenerationConfig(config, videoNode("custom:wf-image"), "video").model).toBe("replacement::video-b");
});

test("a missing custom workflow selection is preserved for validation", () => {
    expect(resolveModelForNode(config, "custom:removed-workflow", "image")).toBe("custom:removed-workflow");
});

test("empty composerContent does not hide a stored prompt", () => {
    expect(nodePromptText({ composerContent: "", prompt: "hello" })).toBe("hello");
    expect(nodePromptText({ composerContent: "   ", prompt: "hello" })).toBe("hello");
    expect(nodePromptText({ composerContent: "@[node:image-a]", prompt: "hello" })).toBe("@[node:image-a]");
});

const textInput = (id: string, content: string): CanvasNodeData => ({
    id,
    type: CanvasNodeType.Text,
    title: id,
    position: { x: 0, y: 0 },
    width: 320,
    height: 180,
    metadata: { content },
});
const configInput = (composerContent: string): CanvasNodeData => ({
    id: "config",
    type: CanvasNodeType.Config,
    title: "Config",
    position: { x: 0, y: 0 },
    width: 340,
    height: 240,
    metadata: { generationMode: "image", composerContent },
});
const connect = (fromNodeId: string, toNodeId: string) => ({ id: `${fromNodeId}->${toNodeId}`, fromNodeId, toNodeId });

test("a plain composer prompt still includes upstream text", () => {
    const context = buildNodeGenerationContext("config", [configInput("plain prompt"), textInput("t1", "upstream text")], [connect("t1", "config")], "plain prompt");
    expect(context.textCount).toBe(1);
    expect(context.prompt).toContain("plain prompt");
    expect(context.prompt).toContain("upstream text");
});

test("composer tokens still select only the referenced inputs", () => {
    const context = buildNodeGenerationContext(
        "config",
        [configInput("@[node:t1]"), textInput("t1", "first"), textInput("t2", "second")],
        [connect("t1", "config"), connect("t2", "config")],
        "@[node:t1]",
    );
    expect(context.textCount).toBe(1);
    expect(context.prompt).toContain("first");
    expect(context.prompt).not.toContain("second");
});
