import { validateAlignment } from "./alignment";
import type { ProjectFile } from "./project";

export interface AutosaveRecord {
  savedAt: number;
  title: string;
  json: string;
}

export function makeAutosave(project: ProjectFile, now: number): AutosaveRecord {
  return { savedAt: now, title: project.metadata.title, json: JSON.stringify(project) };
}

export function isAutosaveRecord(value: unknown): value is AutosaveRecord {
  if (typeof value !== "object" || value === null) return false;
  return (
    "savedAt" in value &&
    typeof value.savedAt === "number" &&
    "title" in value &&
    typeof value.title === "string" &&
    "json" in value &&
    typeof value.json === "string"
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSide(value: unknown): boolean {
  return (
    isObject(value) &&
    Array.isArray(value.sentences) &&
    Array.isArray(value.chapter_starts) &&
    Array.isArray(value.cleanup) &&
    (value.marks === undefined ||
      (Array.isArray(value.marks) &&
        (value.marks.length === 0 || value.marks.length === value.sentences.length))) &&
    typeof value.language === "string"
  );
}

export function isProjectFile(value: unknown): value is ProjectFile {
  if (!isObject(value) || value.version !== 1) return false;
  return (
    isObject(value.metadata) &&
    isSide(value.source) &&
    isSide(value.target) &&
    Array.isArray(value.alignment) &&
    isObject(value.settings)
  );
}

export function parseAutosave(record: AutosaveRecord): ProjectFile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(record.json);
  } catch {
    return null;
  }
  if (!isProjectFile(parsed)) return null;
  const sourceCount = parsed.source.sentences.length;
  const targetCount = parsed.target.sentences.length;
  const empty = parsed.alignment.length === 0;
  if (!empty && validateAlignment(parsed.alignment, sourceCount, targetCount) !== null) {
    return null;
  }
  return parsed;
}
