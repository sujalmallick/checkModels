import { revalidateTag } from "next/cache";

export const MODELS_PUBLIC_TAG = "models:public";

/**
 * Immediate expiration profile for Next.js 16 Route Handlers and sync jobs so
 * the very next read after an admin sync/approval sees fresh data instead of
 * serving stale content under stale-while-revalidate ("max").
 */
export const IMMEDIATE_REVALIDATE_PROFILE = { expire: 0 } as const;

export function companyTag(slug: string): string {
  return `company:${slug}`;
}

export function modelTag(slug: string): string {
  return `model:${slug}`;
}

export function revalidateModelTags(companySlug: string, modelSlug?: string) {
  revalidateTag(MODELS_PUBLIC_TAG, IMMEDIATE_REVALIDATE_PROFILE);
  revalidateTag(companyTag(companySlug), IMMEDIATE_REVALIDATE_PROFILE);
  if (modelSlug) {
    revalidateTag(modelTag(modelSlug), IMMEDIATE_REVALIDATE_PROFILE);
  }
}
