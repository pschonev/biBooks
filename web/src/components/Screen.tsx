import type { ReactNode } from "react";

interface ScreenProps {
  children: ReactNode;
  wide?: boolean;
}

export function Screen({ children, wide = false }: ScreenProps) {
  return (
    <div className="min-h-dvh bg-bezel p-2 sm:p-6">
      <div
        className={`mx-auto flex min-h-[calc(100dvh-1rem)] ${wide ? "max-w-7xl" : "max-w-6xl"} flex-col rounded-xl bg-screen px-4 py-5 text-ink shadow-[inset_0_2px_10px_rgba(0,0,0,0.14)] sm:min-h-[calc(100dvh-3rem)] sm:rounded-3xl sm:px-8 sm:py-8`}
      >
        {children}
      </div>
    </div>
  );
}
