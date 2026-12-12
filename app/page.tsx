import { Suspense } from "react";
import { CheckModelsApp } from "@/components/CheckModelsApp";
import { LAST_UPDATED_LABEL, USE_PICKER_PRESETS } from "@/lib/data/models";
import { getCompanies, getModels } from "@/lib/data/repository";
import { getGitHubStars } from "@/lib/github/stars";

export const revalidate = 300;

export default async function HomePage() {
  const [companies, models, githubStars] = await Promise.all([
    getCompanies(),
    getModels(),
    getGitHubStars(),
  ]);

  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--paper)]" />}>
      <CheckModelsApp
        companies={companies}
        models={models}
        presets={USE_PICKER_PRESETS}
        lastUpdatedLabel={LAST_UPDATED_LABEL}
        githubStars={githubStars}
      />
    </Suspense>
  );
}
