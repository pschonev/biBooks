import type { SideData } from "./app";
import type { CoverChoice, DetailsEdits } from "./details";
import { type History, createHistory } from "./history";
import type {
  Layout,
  ProjectFile,
  ProjectMetadata,
  ProjectPair,
  ProjectSettings,
  ProjectSide,
} from "./project";

export interface RestoredProject {
  source: SideData;
  target: SideData;
  settings: ProjectSettings;
  details: DetailsEdits;
  cover: CoverChoice;
  alignment: History<ProjectPair[]> | null;
}

function restoreSide(side: ProjectSide): SideData {
  return {
    mode: "file",
    fileInput: null,
    restoredName: side.file_name,
    pasted: "",
    pastedInput: null,
    language: side.language,
    languageTouched: true,
    languageSource: null,
    autoClean: true,
    status: "ready",
    error: null,
    removedSentences: 0,
    metadata: null,
    originalText: side.original_text,
    history: createHistory({
      sentences: side.sentences,
      chapter_starts: side.chapter_starts,
      cleanup: side.cleanup,
      deleted: side.deleted ?? [],
      marks: side.marks ?? [],
      notes: side.notes ?? {},
    }),
  };
}

function restoreDetails(metadata: ProjectMetadata): DetailsEdits {
  return {
    title: metadata.title,
    author: metadata.author ?? "",
    year: metadata.year ?? "",
    publisher: metadata.publisher ?? "",
    description: metadata.description ?? "",
    sourceLanguage: metadata.source_language,
    targetLanguage: metadata.target_language,
  };
}

function restoreCover(metadata: ProjectMetadata): CoverChoice {
  if (metadata.cover_media_type === null || metadata.cover_base64 === null) {
    return { kind: "none" };
  }
  return {
    kind: "file",
    image: { mediaType: metadata.cover_media_type, base64: metadata.cover_base64 },
  };
}

function restoreLayout(layout: string): Layout {
  return layout === "side-by-side" || layout === "footnotes" ? layout : "alternating";
}

export function restoreProject(project: ProjectFile): RestoredProject {
  return {
    source: restoreSide(project.source),
    target: restoreSide(project.target),
    settings: {
      ...project.settings,
      layout: restoreLayout(project.settings.layout),
      translation: {
        marker: project.settings.translation?.marker ?? "numbered",
        custom: project.settings.translation?.custom ?? "",
      },
      stress: project.settings.stress ?? false,
      join_short_pairs: project.settings.join_short_pairs ?? false,
    },
    details: restoreDetails(project.metadata),
    cover: restoreCover(project.metadata),
    alignment:
      project.alignment.length === 0
        ? null
        : createHistory(
            project.alignment.map((pair) => ({
              ...pair,
              approved: pair.approved ?? false,
            })),
          ),
  };
}
