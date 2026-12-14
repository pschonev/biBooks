import type { AppAction, AppState } from "../state/app";
import { SidePanel } from "./SidePanel";

interface TextsStepProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
}

export function TextsStep({ state, dispatch }: TextsStepProps) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Add your two texts</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          You need the same book in two languages. biBooks matches them
          sentence by sentence and makes one bilingual e-book.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <SidePanel
          sideKey="source"
          title="Book you are reading"
          hint="The language you are learning."
          languageLabel="Language of this book"
          side={state.source}
          dispatch={dispatch}
        />
        <SidePanel
          sideKey="target"
          title="Translation"
          hint="A translation in a language you know, to help you."
          languageLabel="Language of the translation"
          side={state.target}
          dispatch={dispatch}
        />
      </div>
    </div>
  );
}
