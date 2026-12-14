import type { BookMetadata } from "../engine/protocol";
import type { SideData, SideKey } from "./app";
import { extensionOf, fileStem } from "./files";

export const COVER_TYPES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];
const EXTENSION_TYPES: ReadonlyMap<string, string> = new Map([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
]);
export const MAX_COVER_BYTES = 5 * 1024 * 1024;

const YEAR_PATTERN = /\b(\d{4})\b/;
const BASE64_CHUNK = 0x8000;
const NOT_AN_IMAGE = "Please choose a JPEG, PNG, WebP or GIF image.";
const TOO_BIG = "This image is larger than 5 MB. Please choose a smaller one.";

export interface DetailsEdits {
  title?: string;
  author?: string;
  year?: string;
  publisher?: string;
  description?: string;
  sourceLanguage?: string;
  targetLanguage?: string;
}

export interface BookDetails {
  title: string;
  author: string;
  year: string;
  publisher: string;
  description: string;
  sourceLanguage: string;
  targetLanguage: string;
}

export interface CoverImage {
  mediaType: string;
  base64: string;
}

export type CoverChoice =
  | { kind: "book"; side: SideKey }
  | { kind: "file"; image: CoverImage }
  | { kind: "none" };

function firstText(...values: readonly (string | null | undefined)[]): string {
  for (const value of values) {
    const text = value?.trim();
    if (text) return text;
  }
  return "";
}

function yearOf(meta: BookMetadata | null): string {
  return meta?.date?.match(YEAR_PATTERN)?.[1] ?? "";
}

function suggestedYear(a: BookMetadata | null, b: BookMetadata | null): string {
  if (a?.gutenberg === true || b?.gutenberg === true) return "";
  return firstText(yearOf(a), yearOf(b));
}

function fileTitle(side: SideData): string {
  const input = side.fileInput;
  return side.mode === "file" && input !== null ? fileStem(input.name) : "";
}

export function bookCover(side: SideData): CoverImage | null {
  const meta = side.metadata;
  if (meta === null || meta.cover_media_type === null || meta.cover_base64 === null) {
    return null;
  }
  return { mediaType: meta.cover_media_type, base64: meta.cover_base64 };
}

export function resolveDetails(
  source: SideData,
  target: SideData,
  edits: DetailsEdits,
): BookDetails {
  const a = source.metadata;
  const b = target.metadata;
  return {
    title:
      edits.title ??
      firstText(a?.title, b?.title, fileTitle(source), fileTitle(target)),
    author: edits.author ?? firstText(a?.author, b?.author),
    year: edits.year ?? suggestedYear(a, b),
    publisher: edits.publisher ?? firstText(a?.publisher, b?.publisher),
    description: edits.description ?? firstText(a?.description, b?.description),
    sourceLanguage: edits.sourceLanguage ?? source.language,
    targetLanguage: edits.targetLanguage ?? target.language,
  };
}

export function resolveCover(
  choice: CoverChoice | null,
  source: SideData,
  target: SideData,
): CoverImage | null {
  if (choice === null) return bookCover(source) ?? bookCover(target);
  if (choice.kind === "none") return null;
  if (choice.kind === "file") return choice.image;
  return bookCover(choice.side === "source" ? source : target);
}

export type CoverOption = "source" | "target" | "file" | "none";

export function activeCoverOption(
  choice: CoverChoice | null,
  source: SideData,
  target: SideData,
): CoverOption {
  if (choice === null) {
    if (bookCover(source) !== null) return "source";
    return bookCover(target) !== null ? "target" : "none";
  }
  if (choice.kind === "book") return choice.side;
  return choice.kind;
}

export function coverMediaType(file: { name: string; type: string }): string | null {
  if (COVER_TYPES.includes(file.type)) return file.type;
  return EXTENSION_TYPES.get(extensionOf(file.name)) ?? null;
}

export function checkCoverFile(file: {
  name: string;
  type: string;
  size: number;
}): string | null {
  if (coverMediaType(file) === null) return NOT_AN_IMAGE;
  if (file.size > MAX_COVER_BYTES) return TOO_BIG;
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let start = 0; start < bytes.length; start += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + BASE64_CHUNK));
  }
  return btoa(binary);
}

export function coverDataUrl(image: CoverImage): string {
  return `data:${image.mediaType};base64,${image.base64}`;
}

export function blankToNull(value: string): string | null {
  const text = value.trim();
  return text === "" ? null : text;
}
