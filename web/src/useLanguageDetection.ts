import { type Dispatch, useEffect } from "react";
import { detectLanguage } from "./detectLanguage";
import { type AppAction, type SideData, type SideKey, hasEdits } from "./state/app";
import { detectionSample } from "./state/language";

export function useLanguageDetection(
  key: SideKey,
  side: SideData,
  dispatch: Dispatch<AppAction>,
): void {
  const { status, languageTouched, languageSource } = side;
  const { sentences } = side.history.present;
  const edited = hasEdits(side);

  useEffect(() => {
    if (status !== "ready" || languageTouched || languageSource !== null) return;
    if (sentences.length === 0 || edited) return;
    let active = true;
    detectLanguage(detectionSample(sentences))
      .then((language) => {
        if (active && language !== "") {
          dispatch({ type: "languageDetected", side: key, language, sentences });
        }
      })
      .catch((err: unknown) => console.warn("Language detection failed", err));
    return () => {
      active = false;
    };
  }, [status, languageTouched, languageSource, sentences, edited, key, dispatch]);
}
