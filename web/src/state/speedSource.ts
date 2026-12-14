export type SpeedSource<T> =
  | { kind: "texts"; value: T }
  | { kind: "pending" }
  | { kind: "builtin" };

export function chooseSpeedSource<T>(hasTexts: boolean, ready: T | null): SpeedSource<T> {
  if (!hasTexts) return { kind: "builtin" };
  if (ready === null) return { kind: "pending" };
  return { kind: "texts", value: ready };
}
