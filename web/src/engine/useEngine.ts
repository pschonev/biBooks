import { useCallback, useEffect, useRef, useState } from "react";
import { EngineClient } from "./client";
import type { EngineStatus, Progress } from "./protocol";

const INITIAL_PROGRESS: Progress = {
  kind: "boot",
  fraction: 0,
  done: 0,
  total: 0,
  etaSeconds: null,
  detail: "Starting",
};
const IDLE_PROGRESS: Progress = {
  kind: "prepare",
  fraction: null,
  done: 0,
  total: 0,
  etaSeconds: null,
  detail: "",
};

export interface Engine {
  client: EngineClient | null;
  ready: boolean;
  hasBooted: boolean;
  progress: Progress;
  status: EngineStatus | null;
  error: string | null;
  restart: () => void;
  clearProgress: () => void;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useEngine(): Engine {
  const [client, setClient] = useState<EngineClient | null>(null);
  const [ready, setReady] = useState(false);
  const [hasBooted, setHasBooted] = useState(false);
  const [progress, setProgress] = useState(INITIAL_PROGRESS);
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bootId = useRef(0);

  const track = useCallback((boot: Promise<null>) => {
    bootId.current += 1;
    const id = bootId.current;
    setReady(false);
    setError(null);
    setProgress(INITIAL_PROGRESS);
    setStatus(null);
    boot
      .then(() => {
        if (bootId.current !== id) return;
        setReady(true);
        setHasBooted(true);
      })
      .catch((err: unknown) => {
        if (bootId.current === id) setError(errorMessage(err));
      });
  }, []);

  useEffect(() => {
    const created = new EngineClient();
    setClient(created);
    const stops = [created.subscribe(setProgress), created.subscribeStatus(setStatus)];
    track(created.boot());
    return () => {
      bootId.current += 1;
      for (const stop of stops) stop();
      created.dispose();
    };
  }, [track]);

  const restart = useCallback(() => {
    if (client !== null) track(client.restart());
  }, [client, track]);

  const clearProgress = useCallback(() => setProgress(IDLE_PROGRESS), []);

  return {
    clearProgress,
    client,
    ready,
    hasBooted,
    progress,
    status,
    error,
    restart,
  };
}
