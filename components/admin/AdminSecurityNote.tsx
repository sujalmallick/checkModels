const SECURITY_ITEMS = [
  "Restricted to the single authorized numeric GitHub ID",
  "Signed HttpOnly session cookie (expires in 4 hours)",
  "Append-only prices & full audit log on every action",
];

export function AdminSecurityNote() {
  return (
    <div className="mt-6 border-t border-[var(--line)] pt-5">
      <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--mute)]">
        Protection
      </p>
      <ul className="mt-2.5 space-y-2 text-xs text-[var(--mute)]">
        {SECURITY_ITEMS.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--ink)]/50"
            />
            <span className="leading-snug">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
