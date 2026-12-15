import { useEffect, useRef, useState } from "react";
import type { EngineClient } from "./engine/client";
import { errorMessage } from "./engine/useEngine";
import type { Pair } from "./engine/protocol";
import { type AppState, sideSentences } from "./state/app";
import { friendlyError } from "./state/errors";
import { PREVIEW_DEBOUNCE_MS, PREVIEW_STRESS_PAIRS } from "./state/preview";
import { addsStress, toBookRequest, toEngineAlignment } from "./state/projectFile";
import { stressedPreviewPairs } from "./state/stress";

export interface PreviewView {
  html: string | null;
  loading: boolean;
  error: string | null;
  stressFailed: boolean;
}

const EMPTY_VIEW: PreviewView = {
  html: null,
  loading: false,
  error: null,
  stressFailed: false,
};

export function usePreview(client: EngineClient | null, state: AppState): PreviewView {
  const [view, setView] = useState<PreviewView>(EMPTY_VIEW);
  const stressed = useRef(new Map<string, string>());
  const hasPairs = (state.alignment?.present.length ?? 0) > 0;
  const stress = addsStress(state);

  useEffect(() => {
    if (client === null || !hasPairs) return;
    let active = true;
    setView((previous) => ({ ...previous, loading: true }));

    const pairsFor = async (): Promise<[Pair[], boolean]> => {
      const pairs = toEngineAlignment(state);
      if (!stress) return [pairs, false];
      const cache = stressed.current;
      const missing = [
        ...new Set(
          pairs
            .slice(0, PREVIEW_STRESS_PAIRS)
            .map((pair) => pair.source_text)
            .filter((text) => text !== "" && !cache.has(text)),
        ),
      ];
      try {
        if (missing.length > 0) {
          const displays = await client.call({ method: "addStress", texts: missing });
          missing.forEach((text, i) => cache.set(text, displays[i]));
        }
      } catch (err) {
        console.error("Adding stress marks to the preview failed", err);
        return [pairs, true];
      }
      return [stressedPreviewPairs(pairs, cache, PREVIEW_STRESS_PAIRS), false];
    };

    const timer = window.setTimeout(() => {
      pairsFor()
        .then(([pairs, stressFailed]) =>
          client
            .call({
              method: "previewHtml",
              pairs,
              sourceSentences: sideSentences(state.source),
              request: { ...toBookRequest(state), cover_media_type: null, cover_base64: null },
            })
            .then((html) => {
              if (active) setView({ html, loading: false, error: null, stressFailed });
            }),
        )
        .catch((err: unknown) => {
          if (active) {
            setView({
              ...EMPTY_VIEW,
              error: friendlyError(errorMessage(err)),
            });
          }
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    client,
    hasPairs,
    stress,
    state.alignment,
    state.source,
    state.target,
    state.details,
    state.settings,
  ]);

  return view;
}
