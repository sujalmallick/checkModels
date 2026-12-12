import { z } from "zod";

export const GITHUB_REPO_URL = "https://github.com/sujalmallick/checkModels";
const GITHUB_REPO_API_URL = "https://api.github.com/repos/sujalmallick/checkModels";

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
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 300 },
    });
    if (res.ok) {
      const json: unknown = await res.json();
      const parsed = GitHubRepoSchema.safeParse(json);
      if (parsed.success) return parsed.data.stargazers_count;
    }

    // Fallback when anonymous api.github.com hits rate limits
    const pageRes = await fetch(GITHUB_REPO_URL, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 300 },
    });
    if (!pageRes.ok) return null;
    const html = await pageRes.text();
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
