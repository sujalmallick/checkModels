import type { Metadata } from "next";
import { GLOSSARY_TERMS } from "@/lib/glossary";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

export const metadata: Metadata = {
  title: "Glossary — Plain-Language AI Terms | checkModels",
  description:
    "Plain-language explanations of AI model pricing, tokens, context windows, open weights, and benchmarks.",
};

export default function GlossaryPage() {
  return (
    <div className="min-h-screen">
      <SubpageHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <header className="space-y-3 border-b border-[var(--line)] pb-8">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            Plain-language guide
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
            AI Model Glossary
          </h1>
          <p className="max-w-2xl text-base text-[var(--mute)]">
            Short, plain explanations for every pricing, memory, and benchmark term used across
            checkModels.
          </p>
        </header>

        <dl className="divide-y divide-[var(--line)]">
          {GLOSSARY_TERMS.map((item) => (
            <div key={item.id} id={item.id} className="py-6">
              <dt className="font-display text-lg font-semibold text-[var(--ink)]">{item.term}</dt>
              <dd className="mt-1 text-sm font-medium text-[var(--ink)]/90">{item.short}</dd>
              <dd className="mt-1.5 text-sm leading-relaxed text-[var(--mute)]">{item.detail}</dd>
            </div>
          ))}
        </dl>
      </main>
      <Footer />
    </div>
  );
}
