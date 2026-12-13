import type { Metadata } from "next";
import { AdminReviewClient } from "@/components/AdminReviewClient";
import { AdminAuthAlert } from "@/components/admin/AdminAuthAlert";
import { AdminAuthLayout } from "@/components/admin/AdminAuthLayout";
import { AdminSecurityNote } from "@/components/admin/AdminSecurityNote";
import { AdminSetupNotice } from "@/components/admin/AdminSetupNotice";
import { GitHubSignInButton } from "@/components/admin/GitHubSignInButton";
import { getAdminAuthConfig, getAdminSession } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Review · checkModels",
  robots: { index: false, follow: false },
};

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const config = getAdminAuthConfig();
  const session = await getAdminSession();
  const params = await searchParams;

  if (session) {
    return <AdminReviewClient userLogin={session.login} />;
  }

  return (
    <AdminAuthLayout>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--ink)]">
        Authorize Admin Access
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--mute)]">
        Sign in with the owner GitHub account to review staged models, pricing updates, and
        benchmark scores before they publish.
      </p>

      <AdminAuthAlert error={params.error} />

      {config ? <GitHubSignInButton /> : <AdminSetupNotice />}

      <AdminSecurityNote />
    </AdminAuthLayout>
  );
}
