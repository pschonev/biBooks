import { type AppState, toProjectSide } from "./app";
import { blankToNull, resolveCover, resolveDetails } from "./details";
import type { ProjectFile, ProjectMetadata } from "./project";

export const UNTITLED = "Untitled";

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
  return {
    version: 1,
    metadata: metadataOf(state),
    source: toProjectSide(state.source),
    target: toProjectSide(state.target),
    alignment: state.alignment?.present ?? [],
    settings: state.settings,
  };
}

export function hasProgress(state: AppState): boolean {
  return (
    state.source.history.present.sentences.length > 0 &&
    state.target.history.present.sentences.length > 0
  );
}
