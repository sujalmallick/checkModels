import type { MetadataRoute } from "next";
import { COMPANIES, MODELS } from "@/lib/data/models";
import { SITE_URL, USE_CASE_PAGES } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/compare`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/changelog`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/benchmarks`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
  ];

  const companyRoutes: MetadataRoute.Sitemap = COMPANIES.map((c) => ({
    url: `${SITE_URL}/c/${c.slug}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.8,
  }));

  const modelRoutes: MetadataRoute.Sitemap = MODELS.map((m) => ({
    url: `${SITE_URL}/m/${m.slug}`,
    lastModified: new Date(m.priceCheckedAt),
    changeFrequency: "daily",
    priority: 0.9,
  }));

  const useCaseRoutes: MetadataRoute.Sitemap = USE_CASE_PAGES.map((u) => ({
    url: `${SITE_URL}/use/${u.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...staticRoutes, ...companyRoutes, ...modelRoutes, ...useCaseRoutes];
}
