const REQUIRED_VARS = [
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "ADMIN_GITHUB_ID",
  "SESSION_SECRET",
] as const;

export function AdminSetupNotice() {
  return (
    <div className="mt-5 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 text-xs text-[var(--mute)]">
      <p className="font-medium text-[var(--ink)]">Admin sign-in is not configured yet.</p>
      <p className="mt-1.5 leading-relaxed">
        Add these environment variables on the server to enable GitHub authorization:
      </p>
      <ul className="mt-2.5 space-y-1 font-mono text-[11px] text-[var(--ink)]">
        {REQUIRED_VARS.map((name) => (
          <li key={name}>&bull; {name}</li>
        ))}
      </ul>
    </div>
  );
}
