import React from "react";

interface LogoProps {
  /** Compact icon-only mode vs full mark + stacked wordmark */
  variant?: "full" | "mark";
  className?: string;
}

export function Logo({ variant = "full", className = "" }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Back layer card (comparison / directory stack) */}
        <rect
          x="6.5"
          y="3.5"
          width="18"
          height="18"
          rx="4"
          stroke="currentColor"
          strokeOpacity="0.35"
          strokeWidth="1.6"
        />
        {/* Front primary card */}
        <rect
          x="3.5"
          y="6.5"
          width="18"
          height="18"
          rx="4"
          fill="var(--paper, #f4f1ea)"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        {/* Precision check mark */}
        <path
          d="M8.5 15.75L11.25 18.5L16.75 12.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {variant === "full" && (
        <span className="font-display flex flex-col text-[22px] leading-[0.86] font-bold tracking-[-0.04em]">
          <span>check</span>
          <span>Models</span>
        </span>
      )}
    </span>
  );
}
