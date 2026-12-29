type AtlasMarkProps = {
  size?: number;
  className?: string;
};

/** Atlas's original geometric A lettermark, shared by the app shell and browser icon. */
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
      <path d="M15 45 29 17h6l14 28h-8L32 28l-9 17z" fill="currentColor" />
      <path d="M23 38h20" stroke="#69c2ae" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
