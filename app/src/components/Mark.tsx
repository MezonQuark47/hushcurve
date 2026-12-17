/** The rising curve with its censor bar. The bar's outline is cut in the paper colour. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="40 60 432 400" aria-hidden="true">
      <path d="M88 408 C224 406 334 356 424 104" fill="none" stroke="currentColor" strokeWidth="38" strokeLinecap="round" />
      <circle cx="424" cy="104" r="28" fill="currentColor" />
      <path
        transform="translate(290 336) rotate(-42.9)"
        fill="currentColor"
        stroke="var(--paper)"
        strokeWidth="18"
        paintOrder="stroke"
        d="M-90 -37 L-30 -39 L30 -37 L90 -39 L88 0 L90 39 L30 37 L-30 39 L-90 37 L-88 0 Z"
      />
    </svg>
  );
}
