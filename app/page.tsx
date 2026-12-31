import Link from "next/link";
import { CheckModelsApp } from "@/components/CheckModelsApp";
import { USE_PICKER_PRESETS } from "@/lib/data/models";
import { getCompanies, getLastUpdatedLabel, getModels } from "@/lib/data/repository";
import { getGitHubStars } from "@/lib/github/stars";
import { slimModelsForClient } from "@/lib/model-display";
import { buildWebSiteJsonLd } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";

export const revalidate = 3600;

export default async function HomePage() {
  const [companies, models, githubStars, lastUpdatedLabel] = await Promise.all([
    getCompanies(),
    getModels(),
    getGitHubStars(),
    getLastUpdatedLabel(),
  ]);

  const clientModels = slimModelsForClient(models);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(buildWebSiteJsonLd()) }}
      />
      <noscript>
        <div className="mx-auto max-w-3xl px-6 py-8">
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6 text-sm text-[var(--ink)]">
            <h2 className="font-display text-xl font-semibold">checkModels — AI Model Directory</h2>
            <p className="mt-2 text-[var(--mute)]">
              JavaScript is disabled. The interactive 3D orbit and live filters require JavaScript,
              but you can browse all {models.length} models across {companies.length} labs directly
              below.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {companies.map((c) => (
                <Link key={c.slug} href={`/c/${c.slug}`} className="underline">
                  {c.name}
                </Link>
              ))}
            </div>
            <ul className="mt-6 grid grid-cols-1 gap-1.5 border-t border-[var(--line)] pt-4 sm:grid-cols-2">
              {models.map((m) => (
                <li key={m.slug}>
                  <Link href={`/m/${m.slug}`} className="text-[var(--ink)]/90 hover:underline">
                    {m.name} ({m.companyName})
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </noscript>
      <CheckModelsApp
        companies={companies}
        models={clientModels}
        presets={USE_PICKER_PRESETS}
        lastUpdatedLabel={lastUpdatedLabel}
        githubStars={githubStars}
      />
    </>
  );
}
