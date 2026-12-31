/** The app icon's two joined lines, in the colours of the current theme. */
export function Logo() {
  return (
    <svg className="logo" viewBox="84 84 344 344" aria-hidden="true">
      <path d="M112 372c0-84 62-54 62-134s82-92 82 18" />
      <path className="logo-accent" d="M256 256c0 110 82 98 82 18s62-50 62-134" />
      <circle cx="256" cy="256" r="36" />
    </svg>
  );
}
