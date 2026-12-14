import { describe, expect, it } from "vitest";
import { WEBGPU_UNAVAILABLE, mayFallBack, resolveDevice } from "./device";
import { mergeStatus } from "./status";
import { chooseThreads } from "./threads";

describe("device choice", () => {
  it("follows the automatic preference when the graphics card exists", () => {
    expect(resolveDevice({ device: "auto", autoDevice: "webgpu" }, true)).toBe("webgpu");
    expect(resolveDevice({ device: "auto", autoDevice: "wasm" }, true)).toBe("wasm");
  });

  it("falls back to the processor silently only in automatic mode", () => {
    expect(resolveDevice({ device: "auto", autoDevice: "webgpu" }, false)).toBe("wasm");
    expect(() => resolveDevice({ device: "webgpu", autoDevice: "wasm" }, false)).toThrow(
      WEBGPU_UNAVAILABLE,
    );
    expect(resolveDevice({ device: "wasm", autoDevice: "webgpu" }, true)).toBe("wasm");
    expect(mayFallBack({ device: "auto", autoDevice: "wasm" })).toBe(true);
    expect(mayFallBack({ device: "webgpu", autoDevice: "wasm" })).toBe(false);
  });
});

describe("threads and status", () => {
  it("keeps two cores free, caps at 12 and needs isolation", () => {
    expect(chooseThreads(false, 16)).toBe(1);
    expect(chooseThreads(true, 16)).toBe(12);
    expect(chooseThreads(true, 8)).toBe(6);
    expect(chooseThreads(true, 2)).toBe(1);
    expect(chooseThreads(true, Number.NaN)).toBe(1);
  });

  it("reports a status only when something changed", () => {
    const status = {
      threads: 4,
      isolated: true,
      webgpu: false,
      modelCached: false,
      modelDevice: null,
    } as const;
    expect(mergeStatus(status, { webgpu: false })).toBeNull();
    expect(mergeStatus(status, { modelDevice: "wasm" })?.modelDevice).toBe("wasm");
  });
});
