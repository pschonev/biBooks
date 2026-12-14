import type { TextState } from "../useText";
import { SentencePreview } from "./SentencePreview";

interface TextPanelProps {
  title: string;
  text: TextState;
}

const INPUT =
  "w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900";

function toCount(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
}

export function TextPanel({ title, text }: TextPanelProps) {
  const { settings } = text;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <h2 className="font-medium">{title}</h2>
      <div className="grid grid-cols-[1fr_5rem] gap-3">
        <label className="space-y-1 text-xs text-slate-500">
          File (.txt or .epub)
          <input
            type="file"
            accept=".txt,.epub"
            className={INPUT}
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) void text.upload(picked);
            }}
          />
        </label>
        <label className="space-y-1 text-xs text-slate-500">
          Language
          <input
            type="text"
            value={text.language}
            onChange={(e) => text.setLanguage(e.target.value.trim())}
            className={INPUT}
          />
        </label>
      </div>
      {text.error !== null && (
        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
          {text.error}
        </p>
      )}
      {text.file !== null && text.raw.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs text-slate-500">
              Skip first sentences
              <input
                type="number"
                min={0}
                value={settings.skipStart}
                onChange={(e) =>
                  text.setSettings({ ...settings, skipStart: toCount(e.target.value) })
                }
                className={INPUT}
              />
            </label>
            <label className="space-y-1 text-xs text-slate-500">
              Skip last sentences
              <input
                type="number"
                min={0}
                value={settings.skipEnd}
                onChange={(e) =>
                  text.setSettings({ ...settings, skipEnd: toCount(e.target.value) })
                }
                className={INPUT}
              />
            </label>
          </div>
          <label className="block space-y-1 text-xs text-slate-500">
            Drop sentences matching regex
            <input
              type="text"
              value={settings.dropRegex}
              placeholder="e.g. ^Page \d+$"
              onChange={(e) =>
                text.setSettings({ ...settings, dropRegex: e.target.value })
              }
              className={INPUT}
            />
          </label>
          <SentencePreview sentences={text.cleaned} />
        </>
      )}
      {text.busy && <p className="text-xs text-slate-500">Reading the file…</p>}
    </section>
  );
}
