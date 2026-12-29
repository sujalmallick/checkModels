import Link from "next/link";
import { CheckModelsApp } from "@/components/CheckModelsApp";
import { USE_PICKER_PRESETS } from "@/lib/data/models";
import { getCompanies, getLastUpdatedLabel, getModels } from "@/lib/data/repository";
import { getGitHubStars } from "@/lib/github/stars";
import { slimModelsForClient } from "@/lib/model-display";
import type { AppViewMode } from "@/lib/navigation";
import { buildWebSiteJsonLd } from "@/lib/seo";
import { safeJsonLdStringify } from "@/lib/security/sanitize";

export const revalidate = 300;

interface HomePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseInitialView(raw: string | undefined): AppViewMode | undefined {
  if (raw === "orbit" || raw === "list" || raw === "explore") return raw;
  return undefined;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const emptySearchParams: Record<string, string | string[] | undefined> = {};
  const [companies, models, githubStars, lastUpdatedLabel, resolvedSearchParams] =
    await Promise.all([
      getCompanies(),
      getModels(),
      getGitHubStars(),
      getLastUpdatedLabel(),
      searchParams ?? Promise.resolve(emptySearchParams),
    ]);

  const initialView = parseInitialView(firstParam(resolvedSearchParams.view));
  const rawCompany = firstParam(resolvedSearchParams.company)?.trim();
  const initialCompany = rawCompany || (initialView === "list" ? "all" : undefined);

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
            <h1 className="font-display text-xl font-semibold">checkModels — AI Model Directory</h1>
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
        initialView={initialView}
        initialCompany={initialCompany}
      />
    </>
  );
}
