import type { Metadata } from "next";
import Link from "next/link";
import { GLOSSARY_CATEGORIES, GLOSSARY_TERMS } from "@/lib/glossary";
import { Footer } from "@/components/Footer";
import { SubpageHeader } from "@/components/SubpageHeader";

export const metadata: Metadata = {
  title: "Glossary — Plain-Language AI Terms & Examples | checkModels",
  description:
    "Beginner-friendly explanations and concrete examples for AI model tokens, context windows, pricing, speed, open weights, and benchmarks.",
};

export default function GlossaryPage() {
  return (
    <div className="min-h-screen">
      <SubpageHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <header className="space-y-4 border-b border-[var(--line)] pb-8">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--mute)]">
            Beginner guide
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
            AI Buzzwords, Explained Simply
          </h1>
          <p className="max-w-2xl text-base text-[var(--mute)]">
            Short plain-English definitions and real numbers for every pricing, speed, and
            benchmark term on checkModels.
          </p>
          <nav aria-label="Glossary sections" className="flex flex-wrap gap-2 pt-1">
            {GLOSSARY_CATEGORIES.map((cat) => (
              <a
                key={cat.id}
                href={`#${cat.id}`}
                className="touch-target-44 inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
              >
                {cat.title}
              </a>
            ))}
            <Link
              href="/use/coding-agents"
              className="touch-target-44 inline-flex items-center rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs text-[var(--mute)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
            >
              Which model should I pick? &rarr;
            </Link>
          </nav>
        </header>

        <div className="mt-8 space-y-10">
          {GLOSSARY_CATEGORIES.map((cat) => {
            const terms = GLOSSARY_TERMS.filter((t) => t.category === cat.id);
            return (
              <section key={cat.id} id={cat.id} aria-labelledby={`heading-${cat.id}`}>
                <div className="mb-4">
                  <h2
                    id={`heading-${cat.id}`}
                    className="font-display text-xl font-semibold text-[var(--ink)]"
                  >
                    {cat.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--mute)]">{cat.subtitle}</p>
                </div>

                <dl className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {terms.map((item) => (
                    <div
                      key={item.id}
                      id={item.id}
                      className="flex flex-col justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"
                    >
                      <div>
                        <dt className="font-display text-base font-semibold text-[var(--ink)]">
                          {item.term}
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-[var(--ink)]/90">
                          {item.short}
                        </dd>
                        <dd className="mt-1.5 text-xs leading-relaxed text-[var(--mute)]">
                          {item.detail}
                        </dd>
                      </div>
                      <dd className="mt-3.5 border-t border-dashed border-[var(--line)] pt-2.5 text-xs text-[var(--ink)]/90">
                        <span className="font-medium text-[var(--mute)]">Example: </span>
                        {item.example}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          })}
        </div>
      </main>
      <Footer />
    </div>
  );
}
