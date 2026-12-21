interface LogoMarkProps {
  className?: string;
}

/** The biBooks e-reader mark; follows the text colour, so it works in light and dark mode. */
export function LogoMark({ className }: LogoMarkProps) {
  return (
    <svg viewBox="0 0 64 88" aria-hidden="true" className={className}>
      <rect
        x="3.25"
        y="3.25"
        width="57.5"
        height="81.5"
        rx="13"
        fill="none"
        stroke="currentColor"
        strokeWidth="6.5"
      />
      <g stroke="currentColor" strokeWidth="6" strokeLinecap="round">
        <path d="M15 24 H49" />
        <path d="M15 35 H41" opacity="0.45" />
        <path d="M15 51 H49" />
        <path d="M15 62 H37" opacity="0.45" />
      </g>
    </svg>
  );
}
