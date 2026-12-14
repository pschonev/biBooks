import type { Progress, ProgressKind } from "./protocol";

export function makeProgress(
  kind: ProgressKind,
  detail: string,
  fraction: number | null,
  extra: Partial<Pick<Progress, "done" | "total" | "etaSeconds">> = {},
): Progress {
  return {
    kind,
    detail,
    fraction,
    done: extra.done ?? 0,
    total: extra.total ?? 0,
    etaSeconds: extra.etaSeconds ?? null,
  };
}
