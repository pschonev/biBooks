import { useEffect, useState } from "react";
import { EngineClient } from "./client";
import type { Progress } from "./protocol";

const INITIAL_PROGRESS: Progress = {
  kind: "boot",
  label: "Starting",
  percent: 0,
  etaSeconds: null,
};

export interface Engine {
  client: EngineClient | null;
  ready: boolean;
  progress: Progress;
  error: string | null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useEngine(attempt: number): Engine {
  const [client, setClient] = useState<EngineClient | null>(null);
  const [ready, setReady] = useState(false);
  const [progress, setProgress] = useState(INITIAL_PROGRESS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const created = new EngineClient();
    let active = true;
    setClient(created);
    setReady(false);
    setError(null);
    setProgress(INITIAL_PROGRESS);
    const unsubscribe = created.subscribe((p) => {
      if (active) setProgress(p);
    });
    created
      .boot()
      .then(() => {
        if (active) setReady(true);
      })
      .catch((err: unknown) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
      unsubscribe();
      created.dispose();
    };
  }, [attempt]);

  return { client, ready, progress, error };
}
