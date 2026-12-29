type AtlasMarkProps = {
  size?: number;
  className?: string;
};

/** Compact Atlas lettermark: a precise A with a teal market-signal crossbar. */
export function AtlasMark({ size = 24, className }: AtlasMarkProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
    >
      <path
        d="M8 52 24.5 12h15L56 52H43.5L32 24 20.5 52H8Zm18-18h12l-6-12-6 12Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        d="M21 38h22"
        stroke="#69c2ae"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
