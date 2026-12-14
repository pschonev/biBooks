import { useEffect, useState } from "react";
import type { EngineClient } from "./engine/client";

const DEBOUNCE_MS = 400;

interface UploadedFile {
  name: string;
  bytes: Uint8Array;
}

export interface CleanSettings {
  skipStart: number;
  skipEnd: number;
  dropRegex: string;
}

export interface TextState {
  file: UploadedFile | null;
  language: string;
  settings: CleanSettings;
  raw: string[];
  cleaned: string[];
  error: string | null;
  busy: boolean;
  setLanguage: (language: string) => void;
  setSettings: (settings: CleanSettings) => void;
  upload: (file: File) => Promise<void>;
}

const NO_CLEANING: CleanSettings = { skipStart: 0, skipEnd: 0, dropRegex: "" };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useText(
  client: EngineClient | null,
  defaultLanguage: string,
): TextState {
  const [file, setFile] = useState<UploadedFile | null>(null);
  const [language, setLanguage] = useState(defaultLanguage);
  const [settings, setSettings] = useState(NO_CLEANING);
  const [raw, setRaw] = useState<string[]>([]);
  const [cleaned, setCleaned] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (client === null || file === null) return;
    let active = true;
    setBusy(true);
    const timer = window.setTimeout(() => {
      client
        .call({
          method: "extract",
          bytes: file.bytes,
          filename: file.name,
          language,
        })
        .then((sentences) => {
          if (!active) return;
          setRaw(sentences);
          setError(null);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setRaw([]);
          setError(errorMessage(err));
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [client, file, language]);

  useEffect(() => {
    if (client === null || raw.length === 0) {
      setCleaned([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      client
        .call({
          method: "clean",
          sentences: raw,
          skipStart: settings.skipStart,
          skipEnd: settings.skipEnd,
          dropRegex: settings.dropRegex === "" ? null : settings.dropRegex,
        })
        .then((sentences) => {
          if (!active) return;
          setCleaned(sentences);
          setError(null);
        })
        .catch((err: unknown) => {
          if (active) setError(errorMessage(err));
        });
    }, DEBOUNCE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [client, raw, settings]);

  const upload = async (picked: File): Promise<void> => {
    const bytes = new Uint8Array(await picked.arrayBuffer());
    setSettings(NO_CLEANING);
    setFile({ name: picked.name, bytes });
  };

  return {
    file,
    language,
    settings,
    raw,
    cleaned,
    error,
    busy,
    setLanguage,
    setSettings,
    upload,
  };
}
