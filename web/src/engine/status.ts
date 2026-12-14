import type { EngineStatus } from "./protocol";

export function mergeStatus(
  status: EngineStatus,
  patch: Partial<EngineStatus>,
): EngineStatus | null {
  const next = { ...status, ...patch };
  const same =
    next.threads === status.threads &&
    next.isolated === status.isolated &&
    next.webgpu === status.webgpu &&
    next.modelCached === status.modelCached &&
    next.modelDevice === status.modelDevice;
  return same ? null : next;
}
