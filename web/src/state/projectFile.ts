import type { BookRequest } from "../engine/protocol";
import { toEnginePairs } from "./alignment";
import { type AppState, sideSentences, toProjectSide } from "./app";
import { blankToNull, resolveCover, resolveDetails } from "./details";
import type { ProjectFile, ProjectMetadata } from "./project";
import { STRESS_LANGUAGE } from "./stress";
import { safeFileName } from "./view";

export const UNTITLED = "Untitled";
export const UNKNOWN_AUTHOR = "Unknown";

function metadataOf(state: AppState): ProjectMetadata {
  const details = resolveDetails(state.source, state.target, state.details);
  const cover = resolveCover(state.cover, state.source, state.target);
  return {
    title: details.title.trim() || UNTITLED,
    author: blankToNull(details.author),
    year: blankToNull(details.year),
    publisher: blankToNull(details.publisher),
    description: blankToNull(details.description),
    cover_media_type: cover?.mediaType ?? null,
    cover_base64: cover?.base64 ?? null,
    source_language: details.sourceLanguage,
    target_language: details.targetLanguage,
  };
}

export function toProjectFile(state: AppState): ProjectFile {
  const metadata = metadataOf(state);
  return {
    version: 1,
    metadata,
    source: { ...toProjectSide(state.source), language: metadata.source_language },
    target: { ...toProjectSide(state.target), language: metadata.target_language },
    alignment: state.alignment?.present ?? [],
    settings: state.settings,
  };
}

export function toBookRequest(state: AppState): BookRequest {
  const { metadata } = toProjectFile(state);
  return {
    title: metadata.title,
    author: metadata.author ?? UNKNOWN_AUTHOR,
    source_language: metadata.source_language,
    target_language: metadata.target_language,
    chapter_regex: state.settings.chapter_regex,
    layout: state.settings.layout,
    translation: state.settings.translation,
    join_short_pairs: state.settings.join_short_pairs,
    year: metadata.year,
    publisher: metadata.publisher,
    description: metadata.description,
    cover_media_type: metadata.cover_media_type,
    cover_base64: metadata.cover_base64,
    chapter_starts: state.source.history.present.chapter_starts,
    target_chapter_starts: state.target.history.present.chapter_starts,
    source_notes: state.source.history.present.notes ?? {},
    target_notes: state.target.history.present.notes ?? {},
  };
}

export function toEngineAlignment(state: AppState) {
  return toEnginePairs(
    state.alignment?.present ?? [],
    sideSentences(state.source),
    sideSentences(state.target),
    state.source.history.present.marks,
    state.target.history.present.marks,
  );
}

export function addsStress(state: AppState): boolean {
  const { sourceLanguage } = resolveDetails(state.source, state.target, state.details);
  return state.settings.stress && sourceLanguage === STRESS_LANGUAGE;
}

export function bookFileName(state: AppState, extension: string): string {
  const { metadata } = toProjectFile(state);
  return `${safeFileName(metadata.title)}${extension}`;
}

export function hasProgress(state: AppState): boolean {
  return (
    sideSentences(state.source).length > 0 &&
    sideSentences(state.target).length > 0
  );
}
