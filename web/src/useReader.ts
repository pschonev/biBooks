import { type Dispatch, useEffect } from "react";
import { errorMessage, type Engine } from "./engine/useEngine";
import {
  type AppAction,
  FALLBACK_LANGUAGE,
  type SideData,
  type SideKey,
  activeInput,
} from "./state/app";
import { friendlyError } from "./state/errors";

const READ_DEBOUNCE_MS = 300;

export function useReader(
  engine: Engine,
  key: SideKey,
  side: SideData,
  dispatch: Dispatch<AppAction>,
): void {
  const input = activeInput(side);
  const { client, hasBooted } = engine;
  const { autoClean } = side;
  const splitLanguage = side.language || FALLBACK_LANGUAGE;

  useEffect(() => {
    if (client === null || !hasBooted || input === null) return;
    let active = true;
    dispatch({ type: "readStart", side: key });
    const timer = window.setTimeout(() => {
      client
        .call({
          method: "extractBook",
          bytes: input.bytes,
          filename: input.name,
          language: splitLanguage,
          autoClean,
        })
        .then((book) => {
          if (active) dispatch({ type: "readDone", side: key, book });
        })
        .catch((err: unknown) => {
          if (!active) return;
          dispatch({
            type: "readFail",
            side: key,
            error: friendlyError(errorMessage(err)),
          });
        });
    }, READ_DEBOUNCE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [client, hasBooted, input, splitLanguage, autoClean, key, dispatch]);
}
