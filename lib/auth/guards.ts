import { trackSecuritySpike } from "@/lib/logging";

export function isAllowlistedGithubId(
  githubId: string | number | null | undefined,
  allowlistEnv: string | undefined = process.env.ADMIN_GITHUB_ALLOWLIST,
): boolean {
  const allowlisted = allowlistEnv?.trim();
  if (!allowlisted || !/^\d+$/.test(allowlisted)) return false;
  if (githubId === null || githubId === undefined) return false;
  return String(githubId).trim() === allowlisted;
}

export type AdminAuthResult =
  { ok: true; githubId: string } | { ok: false; status: 401 | 403; message: string };

export async function verifyAdminSession(
  getSession: () => Promise<{ user?: { githubId?: string | null } } | null>,
): Promise<AdminAuthResult> {
  const session = await getSession();
  if (!session?.user) {
    trackSecuritySpike("auth_401");
    return { ok: false, status: 401, message: "Authentication required." };
  }

  const githubId = session.user.githubId ?? null;
  if (!isAllowlistedGithubId(githubId)) {
    trackSecuritySpike("auth_403");
    return { ok: false, status: 403, message: "Forbidden: GitHub ID not allowlisted." };
  }

  return { ok: true, githubId: String(githubId) };
}

export function assertSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const reqOrigin = new URL(request.url).origin;
    const allowedOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim() || reqOrigin;
    return origin === reqOrigin || origin === allowedOrigin;
  } catch {
    return false;
  }
}
