export type ModelToolIconId = "compare" | "picker" | "benchmarks" | "glossary" | "analytics";

export function ModelToolIcon({
  id,
  size = 13,
  className = "shrink-0",
}: {
  id: ModelToolIconId;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {id === "compare" && (
        <>
          <rect x="2.5" y="3" width="4.5" height="10" rx="1" />
          <rect x="9" y="3" width="4.5" height="10" rx="1" />
        </>
      )}
      {id === "picker" && (
        <>
          <path d="M2.5 5h11M2.5 11h11" />
          <circle cx="6" cy="5" r="1.6" fill="var(--surface)" />
          <circle cx="10" cy="11" r="1.6" fill="var(--surface)" />
        </>
      )}
      {id === "benchmarks" && (
        <>
          <circle cx="8" cy="6" r="3.2" />
          <path d="M5.8 8.6 5 13.5 8 12l3 1.5-.8-4.9" />
        </>
      )}
      {id === "glossary" && (
        <path d="M8 4.2C6.9 3.4 5.2 3 3 3v8.8c2.2 0 3.9.4 5 1.2m0-8.8c1.1-.8 2.8-1.2 5-1.2v8.8c-2.2 0-3.9.4-5 1.2m0-8.8V13" />
      )}
      {id === "analytics" && <path d="M3.5 13V9.5M8 13V3.5M12.5 13V6.5" />}
    </svg>
  );
}
