import type { DeviceChoice, EmbeddingDevice } from "./protocol";

export const WEBGPU_UNAVAILABLE =
  "The graphics card option is not available in this browser. Choose Automatic or Processor instead.";

export function resolveDevice(
  choice: DeviceChoice,
  webgpuAvailable: boolean,
): EmbeddingDevice {
  const wanted = choice.device === "auto" ? choice.autoDevice : choice.device;
  if (wanted === "wasm") return "wasm";
  if (webgpuAvailable) return "webgpu";
  if (choice.device === "webgpu") throw new Error(WEBGPU_UNAVAILABLE);
  return "wasm";
}

export function mayFallBack(choice: DeviceChoice): boolean {
  return choice.device === "auto";
}
