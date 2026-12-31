import type { MetadataRoute } from "next";
import { getCompanies, getModels } from "@/lib/data/repository";
import { logError } from "@/lib/logging";
import { SITE_URL, USE_CASE_PAGES } from "@/lib/seo";

export const revalidate = 3600;

const STATIC_LAST_MODIFIED = new Date("2026-12-30T00:00:00Z");

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified: STATIC_LAST_MODIFIED, changeFrequency: "daily", priority: 1 },
    {
      url: `${SITE_URL}/compare`,
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/changelog`,
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/benchmarks`,
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/glossary`,
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/privacy`,
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${SITE_URL}/terms`,
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];

  const useCaseRoutes: MetadataRoute.Sitemap = USE_CASE_PAGES.map((u) => ({
    url: `${SITE_URL}/use/${u.slug}`,
    lastModified: STATIC_LAST_MODIFIED,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  try {
    const [companies, models] = await Promise.all([getCompanies(), getModels()]);

    const companyLatestDate = new Map<string, Date>();
    const modelRoutes: MetadataRoute.Sitemap = models.map((m) => {
      const modDate = m.priceCheckedAt ?? m.releasedAt;
      const isValid = !Number.isNaN(Date.parse(modDate));
      const lastModified = isValid ? new Date(modDate) : STATIC_LAST_MODIFIED;
      if (isValid) {
        const prev = companyLatestDate.get(m.companySlug);
        if (!prev || lastModified.getTime() > prev.getTime()) {
          companyLatestDate.set(m.companySlug, lastModified);
        }
      }
      return {
        url: `${SITE_URL}/m/${m.slug}`,
        lastModified,
        changeFrequency: "daily",
        priority: 0.9,
      };
    });

    // Skip legacy company slugs that 308-redirect in next.config.ts
    const companyRoutes: MetadataRoute.Sitemap = companies
      .filter((c) => c.slug !== "alibaba-qwen")
      .map((c) => ({
        url: `${SITE_URL}/c/${c.slug}`,
        lastModified: companyLatestDate.get(c.slug) ?? STATIC_LAST_MODIFIED,
        changeFrequency: "daily",
        priority: 0.8,
      }));

    return [...staticRoutes, ...companyRoutes, ...modelRoutes, ...useCaseRoutes];
  } catch (err) {
    logError("sitemap_db_fetch_failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return [...staticRoutes, ...useCaseRoutes];
  }
}
