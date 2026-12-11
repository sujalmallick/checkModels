import { Suspense } from "react";
import { CheckModelsApp } from "@/components/CheckModelsApp";
import { LAST_UPDATED_LABEL, USE_PICKER_PRESETS } from "@/lib/data/models";
import { getCompanies, getModels } from "@/lib/data/repository";

export default async function HomePage() {
  const [companies, models] = await Promise.all([getCompanies(), getModels()]);

  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--paper)]" />}>
      <CheckModelsApp
        companies={companies}
        models={models}
        presets={USE_PICKER_PRESETS}
        lastUpdatedLabel={LAST_UPDATED_LABEL}
      />
    </Suspense>
  );
}
