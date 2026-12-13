import { Suspense } from "react";
import Link from "next/link";
import { CheckModelsApp } from "@/components/CheckModelsApp";
import { USE_PICKER_PRESETS } from "@/lib/data/models";
import { getCompanies, getLastUpdatedLabel, getModels } from "@/lib/data/repository";
import { getGitHubStars } from "@/lib/github/stars";
import { buildWebSiteJsonLd } from "@/lib/seo";

export const revalidate = 300;

export default async function HomePage() {
  const [companies, models, githubStars, lastUpdatedLabel] = await Promise.all([
    getCompanies(),
    getModels(),
    getGitHubStars(),
    getLastUpdatedLabel(),
  ]);

  const noJsDirectory = (
    <div className="sr-only">
      <h1>checkModels — AI Model Directory</h1>
      <p>
        Compare {models.length} AI models across {companies.length} labs by pricing, context window,
        and benchmarks.
      </p>
      <ul>
        {companies.map((c) => (
          <li key={c.slug}>
            <Link href={`/c/${c.slug}`}>{c.name}</Link>
          </li>
        ))}
      </ul>
      <ul>
        {models.map((m) => (
          <li key={m.slug}>
            <Link href={`/m/${m.slug}`}>
              {m.name} ({m.companyName})
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildWebSiteJsonLd()) }}
      />
      <noscript>
        <div className="mx-auto max-w-3xl px-6 py-8">
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6 text-sm text-[var(--ink)]">
            <h1 className="font-display text-xl font-semibold">checkModels — AI Model Directory</h1>
            <p className="mt-2 text-[var(--mute)]">
              JavaScript is disabled. The interactive 3D orbit and live filters require JavaScript,
              but you can browse every lab and model directly below.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {companies.map((c) => (
                <Link key={c.slug} href={`/c/${c.slug}`} className="underline">
                  {c.name}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </noscript>
      <Suspense fallback={<main className="min-h-screen bg-[var(--paper)]">{noJsDirectory}</main>}>
        <CheckModelsApp
          companies={companies}
          models={models}
          presets={USE_PICKER_PRESETS}
          lastUpdatedLabel={lastUpdatedLabel}
          githubStars={githubStars}
        />
      </Suspense>
    </>
  );
}
