import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { StressEngine } from "./models";

const MODELS_DIR = process.env.RUACCENT_MODELS;
const FIXTURE = join(import.meta.dirname, "fixtures", "ruaccent_tiny_cases.json");
const MIN_AGREEMENT = 0.9;
const LOAD_TIMEOUT_MS = 600_000;

interface Case {
  input: string;
  output: string;
}

let engine: StressEngine;
let cases: Case[];

beforeAll(async () => {
  if (MODELS_DIR === undefined) return;
  const { loadStressEngine } = await import("./loader");
  cases = JSON.parse(await readFile(FIXTURE, "utf-8")) as Case[];
  engine = await loadStressEngine(
    {
      modelRoot: MODELS_DIR,
      device: "cpu",
      readBytes: async (path) =>
        new Uint8Array(await readFile(join(MODELS_DIR, path))),
    },
    () => undefined,
  );
}, LOAD_TIMEOUT_MS);

describe.skipIf(MODELS_DIR === undefined)("ruaccent tiny parity (RUACCENT_MODELS)", () => {
  it("agrees with the Python output on the fixture cases", async () => {
    const { stressText } = await import("./pipeline");
    const differing: { input: string; expected: string; actual: string }[] = [];
    for (const { input, output } of cases) {
      const actual = await stressText(input, engine);
      if (actual !== output) differing.push({ input, expected: output, actual });
    }
    const agreement = (cases.length - differing.length) / cases.length;
    console.log(
      `ruaccent parity: ${cases.length - differing.length} of ${cases.length} cases agree (${(agreement * 100).toFixed(1)}%)`,
    );
    for (const diff of differing) {
      console.log(
        `input:    ${diff.input}\nexpected: ${diff.expected}\nactual:   ${diff.actual}\n`,
      );
    }
    expect(agreement).toBeGreaterThanOrEqual(MIN_AGREEMENT);
  }, LOAD_TIMEOUT_MS);
});
