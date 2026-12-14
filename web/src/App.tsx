import { Download } from "lucide-react";
import { useState } from "react";
import { BookForm, type BookSettings } from "./components/BookForm";
import { BootScreen } from "./components/BootScreen";
import { PairsTable } from "./components/PairsTable";
import { ProgressBar } from "./components/ProgressBar";
import { TextPanel } from "./components/TextPanel";
import { downloadBytes } from "./download";
import type { Pair } from "./engine/protocol";
import { useEngine } from "./engine/useEngine";
import { useText } from "./useText";

const DEFAULT_SETTINGS: BookSettings = {
  title: "",
  author: "Unknown",
  chapterRegex: "",
  layout: "vertical",
  maxSize: 4,
  device: "auto",
};
const EPUB_MIME_TYPE = "application/epub+zip";
const JSON_MIME_TYPE = "application/json";
const BUTTON =
  "inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function fileStem(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export default function App() {
  const [attempt, setAttempt] = useState(0);
  const engine = useEngine(attempt);
  const source = useText(engine.client, "en");
  const target = useText(engine.client, "de");
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [aligning, setAligning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!engine.ready || engine.client === null) {
    return (
      <BootScreen
        progress={engine.progress}
        error={engine.error}
        onRetry={() => setAttempt((n) => n + 1)}
      />
    );
  }
  const client = engine.client;
  const defaultTitle = source.file === null ? "" : fileStem(source.file.name);
  const title = settings.title.trim() === "" ? defaultTitle : settings.title.trim();
  const canAlign =
    !aligning && source.cleaned.length > 0 && target.cleaned.length > 0;

  const runAlign = async () => {
    setAligning(true);
    setError(null);
    setPairs(null);
    try {
      setPairs(
        await client.call({
          method: "align",
          source: source.cleaned,
          target: target.cleaned,
          maxSize: settings.maxSize,
          device: settings.device,
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAligning(false);
    }
  };

  const downloadEpub = async (aligned: Pair[]) => {
    setError(null);
    try {
      const bytes = await client.call({
        method: "buildEpub",
        pairs: aligned,
        sourceSentences: source.cleaned,
        request: {
          title,
          author: settings.author.trim() || "Unknown",
          source_language: source.language,
          target_language: target.language,
          chapter_regex: settings.chapterRegex === "" ? null : settings.chapterRegex,
          layout: settings.layout,
        },
      });
      downloadBytes(bytes, `${title || "book"}.epub`, EPUB_MIME_TYPE);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const downloadAlignment = async (aligned: Pair[]) => {
    setError(null);
    try {
      const bytes = await client.call({ method: "alignmentJson", pairs: aligned });
      downloadBytes(bytes, `${title || "book"}.align.json`, JSON_MIME_TYPE);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">biBooks</h1>
        <p className="text-sm text-slate-500">
          Align two texts of the same book and download a bilingual EPUB. Everything runs
          in your browser; your files are never uploaded. Russian stress marks are only
          available in the command-line tool.
        </p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <TextPanel title="Source text" text={source} />
        <TextPanel title="Target text" text={target} />
      </div>
      <BookForm
        settings={settings}
        titlePlaceholder={defaultTitle}
        onChange={setSettings}
      />
      <div className="space-y-3">
        <button type="button" disabled={!canAlign} onClick={() => void runAlign()} className={BUTTON}>
          Align
        </button>
        {aligning && engine.progress.kind !== "boot" && (
          <ProgressBar label={engine.progress.label} percent={engine.progress.percent} />
        )}
        {error !== null && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}
      </div>
      {pairs !== null && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-medium">{pairs.length.toLocaleString()} aligned pairs</h2>
            <button type="button" onClick={() => void downloadEpub(pairs)} className={BUTTON}>
              <Download className="h-4 w-4" />
              .epub
            </button>
            <button
              type="button"
              onClick={() => void downloadAlignment(pairs)}
              className={BUTTON}
            >
              <Download className="h-4 w-4" />
              .align.json
            </button>
          </div>
          <PairsTable pairs={pairs} />
        </section>
      )}
    </main>
  );
}
