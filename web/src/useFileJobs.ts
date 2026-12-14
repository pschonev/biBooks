import { type Dispatch, useCallback, useEffect, useRef, useState } from "react";
import { downloadBytes } from "./download";
import { errorMessage, type Engine } from "./engine/useEngine";
import { type AppAction, type AppState, sideSentences } from "./state/app";
import { friendlyError } from "./state/errors";
import {
  bookFileName,
  toBookRequest,
  toEngineAlignment,
  toProjectFile,
} from "./state/projectFile";

const EPUB_MIME_TYPE = "application/epub+zip";
const JSON_MIME_TYPE = "application/json";

export interface FileJobs {
  busy: string | null;
  error: string | null;
  buildEpub: () => void;
  saveProject: () => void;
  downloadMatches: () => void;
  openProject: (file: File) => void;
}

export function useFileJobs(
  engine: Engine,
  state: AppState,
  dispatch: Dispatch<AppAction>,
): FileJobs {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const { client } = engine;

  useEffect(() => {
    setError(null);
  }, [state.step]);

  const run = useCallback(
    (label: string, work: () => Promise<void>): void => {
      if (client === null || running.current) return;
      running.current = true;
      setBusy(label);
      setError(null);
      work()
        .catch((err: unknown) => setError(friendlyError(errorMessage(err))))
        .finally(() => {
          running.current = false;
          setBusy(null);
        });
    },
    [client],
  );

  const buildEpub = () =>
    run("Building your e-book…", async () => {
      if (client === null) return;
      const bytes = await client.call({
        method: "buildEpub",
        pairs: toEngineAlignment(state),
        sourceSentences: sideSentences(state.source),
        request: toBookRequest(state),
      });
      downloadBytes(bytes, bookFileName(state, ".epub"), EPUB_MIME_TYPE);
    });

  const saveProject = () =>
    run("Saving your project…", async () => {
      if (client === null) return;
      const bytes = await client.call({
        method: "saveProject",
        project: toProjectFile(state),
      });
      downloadBytes(bytes, bookFileName(state, ".bibooks.json"), JSON_MIME_TYPE);
    });

  const downloadMatches = () =>
    run("Preparing the matches…", async () => {
      if (client === null) return;
      const bytes = await client.call({
        method: "alignmentJson",
        pairs: toEngineAlignment(state),
      });
      downloadBytes(bytes, bookFileName(state, ".matches.json"), JSON_MIME_TYPE);
    });

  const openProject = (file: File) =>
    run("Opening your project…", async () => {
      if (client === null) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const project = await client.call({ method: "openProject", bytes });
      dispatch({ type: "loadProject", project });
    });

  return { busy, error, buildEpub, saveProject, downloadMatches, openProject };
}
