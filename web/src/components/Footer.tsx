import { REPOSITORY_URL } from "../state/estimate";
import { LINK } from "./ui";

export function Footer() {
  return (
    <footer className="mt-10 border-t border-slate-200 py-6 text-center text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
      <p>
        Free and open source — view or build it yourself on{" "}
        <a
          href={REPOSITORY_URL}
          target="_blank"
          rel="noreferrer"
          className={LINK}
        >
          GitHub
        </a>
      </p>
      <p className="mt-1">
        Everything runs in your browser; your texts are never uploaded.
      </p>
    </footer>
  );
}
