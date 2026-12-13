import type { Metadata } from "next";
import Link from "next/link";
import { AdminReviewClient } from "@/components/AdminReviewClient";
import { Logo } from "@/components/Logo";
import { getAdminAuthConfig, getAdminSession } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Review · checkModels",
  robots: { index: false, follow: false },
};

const ERROR_MESSAGES: Record<string, string> = {
  forbidden: "This GitHub account is not authorized to access admin review.",
  invalid_state: "Sign-in session expired or did not match. Please try again.",
  oauth_failed: "Could not complete GitHub sign-in. Please check your OAuth app settings.",
};

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const config = getAdminAuthConfig();
  const session = await getAdminSession();
  const params = await searchParams;
  const errorMessage = params.error ? ERROR_MESSAGES[params.error] : undefined;

  if (session) {
    return <AdminReviewClient userLogin={session.login} />;
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--paper)] px-4 py-12 text-[var(--ink)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">
        <div className="flex items-center gap-2.5">
          <Logo />
        </div>

        <h1 className="font-display mt-5 text-2xl font-semibold tracking-tight">
          Admin Review
        </h1>
        <p className="mt-2 text-sm text-[var(--mute)]">
          Sign in with the authorized GitHub account to review staged models, prices, and
          benchmark scores before they publish.
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
          >
            {errorMessage}
          </div>
        )}

        {!config ? (
          <div className="mt-5 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 text-xs text-[var(--mute)]">
            <p className="font-medium text-[var(--ink)]">Admin sign-in is not configured yet.</p>
            <p className="mt-1.5 leading-relaxed">
              Set <code className="text-[var(--ink)]">GITHUB_CLIENT_ID</code>,{" "}
              <code className="text-[var(--ink)]">GITHUB_CLIENT_SECRET</code>,{" "}
              <code className="text-[var(--ink)]">ADMIN_GITHUB_ID</code>, and{" "}
              <code className="text-[var(--ink)]">SESSION_SECRET</code> (32+ chars) in your server
              environment to enable login.
            </p>
          </div>
        ) : (
          <a
            href="/api/auth/github"
            className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] px-5 text-sm font-medium text-[var(--paper)] transition-transform hover:scale-[1.01]"
          >
            Sign in with GitHub
          </a>
        )}

        <div className="mt-5 text-center">
          <Link
            href="/"
            className="text-xs text-[var(--mute)] transition-colors hover:text-[var(--ink)]"
          >
            &larr; Back to checkModels
          </Link>
        </div>
      </div>
    </main>
  );
}
