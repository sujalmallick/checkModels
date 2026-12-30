import { logWarn } from "@/lib/logging";

/**
 * Triggers remote Next.js cache revalidation from CLI scripts when
 * `REVALIDATE_URL` and `REVALIDATE_SECRET` are set.
 */
export async function triggerRemoteRevalidate(): Promise<boolean> {
  const revalidateUrl = process.env.REVALIDATE_URL?.trim();
  const revalidateSecret = process.env.REVALIDATE_SECRET?.trim();
  if (!revalidateUrl || !revalidateSecret) return false;

  let parsed: URL;
  try {
    parsed = new URL(revalidateUrl);
  } catch {
    logWarn("remote_revalidate_invalid_url");
    return false;
  }

  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    logWarn("remote_revalidate_insecure_url");
    return false;
  }

  try {
    const res = await fetch(parsed.toString(), {
      method: "POST",
      headers: { Authorization: `Bearer ${revalidateSecret}` },
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status >= 300 && res.status < 400) {
      logWarn("remote_revalidate_redirect_blocked", { status: res.status });
      return false;
    }
    if (!res.ok) {
      logWarn("remote_revalidate_http_error", { status: res.status });
      return false;
    }
    return true;
  } catch (err) {
    logWarn("remote_revalidate_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return false;
  }
}
