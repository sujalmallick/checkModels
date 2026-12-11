import { Suspense } from "react";
import type { Metadata } from "next";
import { getModels } from "@/lib/data/repository";
import { ComparePageClient } from "@/components/ComparePageClient";
import { SubpageHeader } from "@/components/SubpageHeader";

export const metadata: Metadata = {
  title: "Compare AI Models Side by Side | checkModels",
  description:
    "Compare up to three AI models side by side across pricing, 3:1 blended cost, context window, modalities, and open-weights access.",
};

export default async function ComparePage() {
  const models = await getModels();
  return (
    <div className="min-h-screen">
      <SubpageHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <Suspense fallback={<p className="text-sm text-[var(--mute)]">Loading comparison…</p>}>
          <ComparePageClient models={models} />
        </Suspense>
      </main>
    </div>
  );
}
