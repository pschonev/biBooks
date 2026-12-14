import type { Device, Layout } from "../engine/protocol";

export const MIN_ALIGNMENT_SIZE = 2;
export const MAX_ALIGNMENT_SIZE = 8;

export interface BookSettings {
  title: string;
  author: string;
  chapterRegex: string;
  layout: Layout;
  maxSize: number;
  device: Device;
}

interface BookFormProps {
  settings: BookSettings;
  titlePlaceholder: string;
  onChange: (settings: BookSettings) => void;
}

const INPUT =
  "w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900";
const LABEL = "block space-y-1 text-xs text-slate-500";

export function BookForm({ settings, titlePlaceholder, onChange }: BookFormProps) {
  const set = <K extends keyof BookSettings>(key: K, value: BookSettings[K]) =>
    onChange({ ...settings, [key]: value });
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <h2 className="font-medium">Book</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          Title
          <input
            type="text"
            value={settings.title}
            placeholder={titlePlaceholder}
            onChange={(e) => set("title", e.target.value)}
            className={INPUT}
          />
        </label>
        <label className={LABEL}>
          Author
          <input
            type="text"
            value={settings.author}
            onChange={(e) => set("author", e.target.value)}
            className={INPUT}
          />
        </label>
        <label className={LABEL}>
          Chapter regex (optional)
          <input
            type="text"
            value={settings.chapterRegex}
            placeholder="CHAPTER .{1,4} .*"
            onChange={(e) => set("chapterRegex", e.target.value)}
            className={INPUT}
          />
        </label>
        <label className={LABEL}>
          Layout
          <select
            value={settings.layout}
            onChange={(e) => set("layout", e.target.value as Layout)}
            className={INPUT}
          >
            <option value="vertical">Vertical</option>
            <option value="side-by-side">Side by side</option>
          </select>
        </label>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-500">Advanced</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>
            Maximum alignment size ({MIN_ALIGNMENT_SIZE} to {MAX_ALIGNMENT_SIZE})
            <input
              type="number"
              min={MIN_ALIGNMENT_SIZE}
              max={MAX_ALIGNMENT_SIZE}
              value={settings.maxSize}
              onChange={(e) =>
                set(
                  "maxSize",
                  Math.min(
                    MAX_ALIGNMENT_SIZE,
                    Math.max(MIN_ALIGNMENT_SIZE, Number(e.target.value) || MIN_ALIGNMENT_SIZE),
                  ),
                )
              }
              className={INPUT}
            />
            <span className="block">
              Largest n+m of an n:m match. Smaller is much faster to embed.
            </span>
          </label>
          <label className={LABEL}>
            Embedding device
            <select
              value={settings.device}
              onChange={(e) => set("device", e.target.value as Device)}
              className={INPUT}
            >
              <option value="auto">Auto (WebGPU if available)</option>
              <option value="webgpu">WebGPU</option>
              <option value="wasm">WebAssembly (CPU)</option>
            </select>
          </label>
        </div>
      </details>
    </section>
  );
}
