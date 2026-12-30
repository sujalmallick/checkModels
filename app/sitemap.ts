import type { MetadataRoute } from "next";
import { getCompanies, getModels } from "@/lib/data/repository";
import { logError } from "@/lib/logging";
import { SITE_URL, USE_CASE_PAGES } from "@/lib/seo";

export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/compare`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/changelog`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/benchmarks`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/glossary`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/privacy`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  const useCaseRoutes: MetadataRoute.Sitemap = USE_CASE_PAGES.map((u) => ({
    url: `${SITE_URL}/use/${u.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  try {
    const [companies, models] = await Promise.all([getCompanies(), getModels()]);

    // Skip legacy company slugs that 308-redirect in next.config.ts
    const companyRoutes: MetadataRoute.Sitemap = companies
      .filter((c) => c.slug !== "alibaba-qwen")
      .map((c) => ({
        url: `${SITE_URL}/c/${c.slug}`,
        lastModified: now,
        changeFrequency: "daily",
        priority: 0.8,
      }));

    const modelRoutes: MetadataRoute.Sitemap = models.map((m) => {
      const modDate = m.priceCheckedAt ?? m.releasedAt;
      return {
        url: `${SITE_URL}/m/${m.slug}`,
        lastModified: Number.isNaN(Date.parse(modDate)) ? now : new Date(modDate),
        changeFrequency: "daily",
        priority: 0.9,
      };
    });

    return [...staticRoutes, ...companyRoutes, ...modelRoutes, ...useCaseRoutes];
  } catch (err) {
    logError("sitemap_db_fetch_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return [...staticRoutes, ...useCaseRoutes];
  }
}
