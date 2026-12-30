import { z } from "zod";
import { readBoundedText } from "@/lib/api/read-bounded-text";

export const GITHUB_REPO_URL = "https://github.com/sujalmallick/checkModels";
const GITHUB_REPO_API_URL = "https://api.github.com/repos/sujalmallick/checkModels";
const GITHUB_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const GITHUB_FETCH_TIMEOUT_MS = 4000;

const GitHubRepoSchema = z.object({
  stargazers_count: z.number().int().nonnegative(),
});

export function formatStarCount(count: number): string {
  if (count >= 1000) {
    const k = count / 1000;
    return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(count);
}

/**
 * Fetches the GitHub star count server-side with 5-minute revalidation.
 * Falls back to parsing the public repo page if api.github.com is rate-limited.
 */
export async function getGitHubStars(): Promise<number | null> {
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "checkModels-app",
    };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const res = await fetch(GITHUB_REPO_API_URL, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
      next: { revalidate: 300 },
    });
    if (res.ok) {
      const bounded = await readBoundedText(
        res as unknown as Request,
        GITHUB_MAX_RESPONSE_BYTES,
        GITHUB_FETCH_TIMEOUT_MS,
      );
      if (bounded.ok) {
        try {
          const json: unknown = JSON.parse(bounded.text);
          const parsed = GitHubRepoSchema.safeParse(json);
          if (parsed.success) return parsed.data.stargazers_count;
        } catch {
          // Malformed JSON falls through to HTML fallback
        }
      }
    }

    // Fallback when anonymous api.github.com hits rate limits
    const pageRes = await fetch(GITHUB_REPO_URL, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "manual",
      signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
      next: { revalidate: 300 },
    });
    if (!pageRes.ok) return null;
    const pageBounded = await readBoundedText(
      pageRes as unknown as Request,
      GITHUB_MAX_RESPONSE_BYTES,
      GITHUB_FETCH_TIMEOUT_MS,
    );
    if (!pageBounded.ok) return null;
    const html = pageBounded.text;
    const match = html.match(/"(?:star|stargazers)Count":(\d+)/);
    if (match?.[1]) {
      const count = Number.parseInt(match[1], 10);
      return Number.isFinite(count) && count >= 0 ? count : null;
    }
    return null;
  } catch {
    return null;
  }
}
