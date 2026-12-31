import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/api/admin/",
        "/api/auth/",
        "/api/cron/",
        "/api/webhooks/",
        "/api/revalidate/",
        "/api/v1/",
        "/data/",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
