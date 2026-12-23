import { writeFileSync } from "node:fs";

const BASE_URL = process.env.AUDIT_BASE_URL ?? "http://127.0.0.1:3005";

async function timedFetch(url, options = {}) {
  const start = performance.now();
  const res = await fetch(url, { redirect: "manual", ...options });
  const ms = Math.round(performance.now() - start);
  const text = await res.text();
  return { url, status: res.status, ms, headers: Object.fromEntries(res.headers.entries()), text };
}

function extractMatches(text, regex) {
  const out = [];
  let m;
  while ((m = regex.exec(text)) !== null) {
    out.push(m[1]);
  }
  return out;
}

async function main() {
  const report = {
    baseUrl: BASE_URL,
    routes: [],
    sitemapUrls: [],
    sitemapMissingOrBroken: [],
    internalLinksBroken: [],
    apiChecks: {},
    securityHeaders: {},
    seoChecks: [],
    nonExistentModel: null,
  };

  // 1. Core routes
  const corePaths = [
    "/",
    "/?view=list",
    "/?view=explore",
    "/benchmarks",
    "/changelog",
    "/compare",
    "/glossary",
    "/admin",
    "/api/admin/models",
    "/api/v1/models",
    "/data/models.json",
    "/api/cron/sync",
    "/sitemap.xml",
    "/robots.txt",
    "/rss.xml",
  ];

  const internalLinksToVisit = new Set();

  for (const p of corePaths) {
    const r = await timedFetch(`${BASE_URL}${p}`);
    report.routes.push({
      path: p,
      status: r.status,
      ms: r.ms,
      contentType: r.headers["content-type"] ?? "",
    });

    if (p === "/") {
      report.securityHeaders = {
        csp: r.headers["content-security-policy"] ?? null,
        cspReportOnly: r.headers["content-security-policy-report-only"] ?? null,
        hsts: r.headers["strict-transport-security"] ?? null,
        xContentTypeOptions: r.headers["x-content-type-options"] ?? null,
        referrerPolicy: r.headers["referrer-policy"] ?? null,
        permissionsPolicy: r.headers["permissions-policy"] ?? null,
        coop: r.headers["cross-origin-opener-policy"] ?? null,
      };
    }

    if (r.headers["content-type"]?.includes("text/html") && r.status === 200) {
      const title = extractMatches(r.text, /<title>([^<]*)<\/title>/gi)[0] ?? null;
      const metaDesc =
        extractMatches(
          r.text,
          /<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/gi,
        )[0] ??
        extractMatches(
          r.text,
          /<meta[^>]*content=["']([^"']*)["'][^>]*name=["']description["']/gi,
        )[0] ??
        null;
      const canonical =
        extractMatches(r.text, /<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/gi)[0] ??
        null;
      const ogTitle =
        extractMatches(
          r.text,
          /<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']*)["']/gi,
        )[0] ?? null;
      const hasJsonLd = /<script[^>]*type=["']application\/ld\+json["'][^>]*>/i.test(r.text);
      report.seoChecks.push({ path: p, title, metaDesc, canonical, ogTitle, hasJsonLd });

      const hrefs = extractMatches(r.text, /href=["'](\/[^"'#?]*)/gi);
      for (const h of hrefs) {
        if (!h.startsWith("/_next/")) internalLinksToVisit.add(h);
      }
    }
  }

  // 2. Sitemap crawl
  const sitemapRes = await timedFetch(`${BASE_URL}/sitemap.xml`);
  const locs = extractMatches(sitemapRes.text, /<loc>([^<]+)<\/loc>/gi);
  report.sitemapUrls = locs.map((loc) => {
    try {
      const u = new URL(loc);
      return u.pathname;
    } catch {
      return loc;
    }
  });

  for (const path of report.sitemapUrls) {
    const r = await timedFetch(`${BASE_URL}${path}`);
    if (r.status >= 400) {
      report.sitemapMissingOrBroken.push({ path, status: r.status });
    }
  }

  // 3. Check all models & companies from /api/v1/models have working pages + OG images
  const apiModelsRes = await timedFetch(`${BASE_URL}/api/v1/models`);
  const apiModelsJson = JSON.parse(apiModelsRes.text);
  const modelPages = [];
  const companyPages = [];
  for (const c of apiModelsJson.companies ?? []) {
    const r = await timedFetch(`${BASE_URL}/c/${c.slug}`);
    companyPages.push({ slug: c.slug, status: r.status, ms: r.ms });
  }
  for (const m of apiModelsJson.models ?? []) {
    const r = await timedFetch(`${BASE_URL}/m/${m.slug}`);
    modelPages.push({ slug: m.slug, status: r.status, ms: r.ms });
  }
  report.companyPagesSummary = {
    total: companyPages.length,
    ok: companyPages.filter((x) => x.status === 200).length,
    non200: companyPages.filter((x) => x.status !== 200),
  };
  report.modelPagesSummary = {
    total: modelPages.length,
    ok: modelPages.filter((x) => x.status === 200).length,
    non200: modelPages.filter((x) => x.status !== 200),
  };

  // Sample OG image check
  const firstModelSlug = apiModelsJson.models?.[0]?.slug;
  if (firstModelSlug) {
    const ogRes = await timedFetch(`${BASE_URL}/m/${firstModelSlug}/opengraph-image`);
    report.routes.push({
      path: `/m/${firstModelSlug}/opengraph-image`,
      status: ogRes.status,
      ms: ogRes.ms,
      contentType: ogRes.headers["content-type"] ?? "",
    });
  }

  // 4. Internal links check
  for (const link of internalLinksToVisit) {
    const r = await timedFetch(`${BASE_URL}${link}`);
    if (r.status >= 400 || (r.status >= 300 && r.status < 400)) {
      report.internalLinksBroken.push({ path: link, status: r.status });
    }
  }

  // 5. API checks: ETag/304, query validation, AA fields check, 429 rate limit
  const etag = apiModelsRes.headers["etag"] ?? null;
  let status304 = null;
  if (etag) {
    const r304 = await timedFetch(`${BASE_URL}/api/v1/models`, {
      headers: { "If-None-Match": etag },
    });
    status304 = r304.status;
  }

  const invalidQueryRes = await timedFetch(`${BASE_URL}/api/v1/models?unknown_param=1`);
  const dataJsonRes = await timedFetch(`${BASE_URL}/data/models.json`);
  const aaFieldLeakApi = /artificialanalysis|intelligenceIndex|intelligence_index/i.test(
    apiModelsRes.text,
  );
  const aaFieldLeakDataJson = /artificialanalysis|intelligenceIndex|intelligence_index/i.test(
    dataJsonRes.text,
  );

  // Rate limit test (61 requests with synthetic unique IP header? Check if x-forwarded-for is used)
  const rlStatuses = [];
  for (let i = 0; i < 62; i++) {
    const r = await fetch(`${BASE_URL}/api/v1/models`, {
      headers: { "x-forwarded-for": "198.51.100.42" },
    });
    rlStatuses.push(r.status);
  }
  const first429Index = rlStatuses.indexOf(429);

  report.apiChecks = {
    etag,
    status304,
    cacheControl: apiModelsRes.headers["cache-control"] ?? null,
    invalidQueryStatus: invalidQueryRes.status,
    invalidQueryBody: invalidQueryRes.text.slice(0, 300),
    aaFieldLeakApi,
    aaFieldLeakDataJson,
    rateLimitFirst429AtRequestNumber: first429Index >= 0 ? first429Index + 1 : null,
    rateLimit429Count: rlStatuses.filter((s) => s === 429).length,
  };

  // 6. Non-existent model slug
  const missingModel = await timedFetch(`${BASE_URL}/m/does-not-exist-xyz`);
  report.nonExistentModel = {
    status: missingModel.status,
    hasNextError: /Application error|Internal Server Error/i.test(missingModel.text),
    hasNotFoundCopy: /not found|404/i.test(missingModel.text),
  };

  writeFileSync("audit/route-api-report.json", JSON.stringify(report, null, 2));
  console.log("Wrote audit/route-api-report.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
