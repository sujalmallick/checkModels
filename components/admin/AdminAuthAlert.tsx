interface AdminAuthAlertProps {
  error?: string;
}

const ERROR_DETAILS: Record<string, { title: string; description: string }> = {
  forbidden: {
    title: "Access denied",
    description:
      "This GitHub account does not match the authorized admin ID for this deployment.",
  },
  invalid_state: {
    title: "Sign-in session expired",
    description:
      "The OAuth state check expired or did not match. Please try signing in again.",
  },
  oauth_failed: {
    title: "GitHub sign-in failed",
    description:
      "Could not complete the OAuth handshake. Double-check your callback URL and credentials.",
  },
};

export function AdminAuthAlert({ error }: AdminAuthAlertProps) {
  if (!error) return null;
  const info = ERROR_DETAILS[error] ?? {
    title: "Unable to sign in",
    description: "An unexpected error occurred during authorization. Please try again.",
  };

  return (
    <div
      role="alert"
      className="mt-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs"
    >
      <p className="font-medium text-amber-200">{info.title}</p>
      <p className="mt-1 leading-relaxed text-amber-100/80">{info.description}</p>
    </div>
  );
}
