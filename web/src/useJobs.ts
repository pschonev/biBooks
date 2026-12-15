import { type Dispatch, useCallback, useEffect, useRef, useState } from "react";
import { BUILTIN_SAMPLE } from "./engine/builtinSample";
import type { Engine } from "./engine/useEngine";
import { errorMessage } from "./engine/useEngine";
import type { SpeedRecord, SpeedSamples } from "./engine/protocol";
import { speedSamples } from "./engine/sampling";
import {
  type AppAction,
  type AppState,
  autoDevice,
  chapterIndices,
  sideSentences,
} from "./state/app";
import type { Job } from "./state/engineView";
import { friendlyError } from "./state/errors";
import { chooseSpeedSource } from "./state/speedSource";

const ESTIMATE_DEBOUNCE_MS = 400;
const ELAPSED_TICK_MS = 1000;

export interface OverlapInfo {
  count: number;
  speed: SpeedSamples;
}

export interface Jobs {
  job: Job;
  error: string | null;
  overlap: OverlapInfo | null;
  elapsedSeconds: number;
  downloadModel: () => void;
  testSpeed: () => void;
  startAlign: () => void;
  cancel: () => void;
}

function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const started = performance.now();
    setSeconds(0);
    const timer = window.setInterval(() => {
      setSeconds((performance.now() - started) / 1000);
    }, ELAPSED_TICK_MS);
    return () => window.clearInterval(timer);
  }, [running]);
  return seconds;
}

function useOverlapInfo(
  engine: Engine,
  state: AppState,
  enabled: boolean,
): OverlapInfo | null {
  const [info, setInfo] = useState<OverlapInfo | null>(null);
  const source = sideSentences(state.source);
  const target = sideSentences(state.target);
  const maxSize = state.settings.max_alignment_size;
  const { client, hasBooted } = engine;

  useEffect(() => {
    if (!enabled || client === null || !hasBooted) return;
    if (source.length === 0 || target.length === 0) {
      setInfo(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      client
        .call({ method: "estimate", source, target, maxSize })
        .then((result) => {
          if (active) setInfo(result);
        })
        .catch(() => {
          if (active) setInfo(null);
        });
    }, ESTIMATE_DEBOUNCE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [enabled, client, hasBooted, source, target, maxSize]);

  return info;
}

export function useJobs(
  engine: Engine,
  state: AppState,
  dispatch: Dispatch<AppAction>,
  onAlignStage: boolean,
): Jobs {
  const [job, setJob] = useState<Job>("idle");
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);
  const overlap = useOverlapInfo(engine, state, onAlignStage && job === "idle");
  const elapsedSeconds = useElapsed(job === "align");
  const { client, restart, clearProgress } = engine;

  const begin = useCallback(
    (next: Job): number => {
      run.current += 1;
      clearProgress();
      setJob(next);
      setError(null);
      return run.current;
    },
    [clearProgress],
  );

  const finish = useCallback((id: number, failure: string | null): void => {
    if (run.current !== id) return;
    setJob("idle");
    setError(failure);
  }, []);

  const device = state.device;
  const preferred = autoDevice(state.speed);

  const downloadModel = useCallback(() => {
    if (client === null) return;
    const id = begin("model");
    client
      .call({ method: "loadModel", device, autoDevice: preferred })
      .then(() => finish(id, null))
      .catch((err: unknown) => finish(id, friendlyError(errorMessage(err))));
  }, [client, begin, finish, device, preferred]);

  const source = sideSentences(state.source);
  const target = sideSentences(state.target);
  const maxSize = state.settings.max_alignment_size;
  const textSpeed = overlap?.speed ?? null;
  const testSpeed = useCallback(() => {
    if (client === null) return;
    const id = begin("speed");
    const choice = chooseSpeedSource(source.length > 0 && target.length > 0, textSpeed);
    const measure = async (): Promise<SpeedRecord> => {
      if (choice.kind === "builtin") {
        const result = await client.call({
          method: "speedTest",
          speed: speedSamples(BUILTIN_SAMPLE),
        });
        return { ...result, origin: "builtin" };
      }
      const speed =
        choice.kind === "texts"
          ? choice.value
          : (await client.call({ method: "estimate", source, target, maxSize })).speed;
      const result = await client.call({ method: "speedTest", speed });
      return { ...result, origin: "texts" };
    };
    measure()
      .then((result) => {
        if (run.current === id) dispatch({ type: "speed", result });
        finish(id, null);
      })
      .catch((err: unknown) => finish(id, friendlyError(errorMessage(err))));
  }, [client, begin, finish, dispatch, source, target, maxSize, textSpeed]);

  const startAlign = useCallback(() => {
    if (client === null) return;
    const id = begin("align");
    dispatch({ type: "alignStart" });
    client
      .call({
        method: "align",
        source: sideSentences(state.source),
        target: sideSentences(state.target),
        sourceStarts: chapterIndices(state.source),
        targetStarts: chapterIndices(state.target),
        maxSize: state.settings.max_alignment_size,
        device,
        autoDevice: preferred,
      })
      .then((output) => {
        if (run.current !== id) return;
        dispatch({ type: "alignDone", output });
        finish(id, null);
      })
      .catch((err: unknown) => {
        if (run.current !== id) return;
        const message = friendlyError(errorMessage(err));
        dispatch({ type: "alignFail", error: message });
        finish(id, message);
      });
  }, [client, begin, finish, dispatch, state, device, preferred]);

  const cancel = useCallback(() => {
    run.current += 1;
    setJob("idle");
    setError(null);
    dispatch({ type: "alignCancel" });
    restart();
  }, [dispatch, restart]);

  return {
    job,
    error,
    overlap,
    elapsedSeconds,
    downloadModel,
    testSpeed,
    startAlign,
    cancel,
  };
}
