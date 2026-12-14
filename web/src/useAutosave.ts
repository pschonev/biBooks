import { type Dispatch, useCallback, useEffect, useState } from "react";
import { clearAutosave, loadAutosave, saveAutosave } from "./storage";
import type { AppAction, AppState } from "./state/app";
import {
  type AutosaveRecord,
  makeAutosave,
  parseAutosave,
} from "./state/autosave";
import { hasProgress, toProjectFile } from "./state/projectFile";

const AUTOSAVE_DELAY_MS = 2000;

export interface Autosave {
  offer: AutosaveRecord | null;
  accept: () => void;
  decline: () => void;
  forget: () => void;
}

export function useAutosave(state: AppState, dispatch: Dispatch<AppAction>): Autosave {
  const [offer, setOffer] = useState<AutosaveRecord | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    void loadAutosave().then((record) => {
      if (!active) return;
      setOffer(record);
      setChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const waiting = !checked || offer !== null;
  const busy = state.align.status === "running";
  const worthSaving = hasProgress(state);

  useEffect(() => {
    if (waiting || busy || !worthSaving) return;
    const timer = window.setTimeout(() => {
      void saveAutosave(makeAutosave(toProjectFile(state), Date.now()));
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [state, waiting, busy, worthSaving]);

  const accept = useCallback(() => {
    if (offer === null) return;
    const project = parseAutosave(offer);
    setOffer(null);
    if (project === null) {
      void clearAutosave();
      return;
    }
    dispatch({ type: "loadProject", project });
  }, [offer, dispatch]);

  const decline = useCallback(() => {
    setOffer(null);
    void clearAutosave();
  }, []);

  const forget = useCallback(() => {
    void clearAutosave();
  }, []);

  return { offer, accept, decline, forget };
}
