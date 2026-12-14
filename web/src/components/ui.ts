const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500";
const BUTTON_BASE = `inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;

export const BUTTON_PRIMARY = `${BUTTON_BASE} bg-indigo-600 text-white hover:bg-indigo-500 disabled:hover:bg-indigo-600`;
export const BUTTON_SECONDARY = `${BUTTON_BASE} border border-slate-300 hover:bg-slate-100 disabled:hover:bg-transparent dark:border-slate-700 dark:hover:bg-slate-800`;
export const BUTTON_SMALL = `inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:border-slate-700 dark:hover:bg-slate-800 ${FOCUS}`;
export const BUTTON_SMALL_PRIMARY = `inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-indigo-600 ${FOCUS}`;
export const INPUT = `w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 ${FOCUS}`;
export const CARD =
  "rounded-xl border border-slate-200 p-4 dark:border-slate-800 sm:p-5";
export const MUTED = "text-slate-600 dark:text-slate-400";
export const LINK = `underline underline-offset-2 hover:text-indigo-600 dark:hover:text-indigo-400 ${FOCUS}`;
export const ERROR_TEXT = "text-sm text-rose-700 dark:text-rose-400";
export { FOCUS };
