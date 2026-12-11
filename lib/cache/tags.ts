import { revalidateTag } from "next/cache";

export const MODELS_PUBLIC_TAG = "models:public";

export function companyTag(slug: string): string {
  return `company:${slug}`;
}

export function modelTag(slug: string): string {
  return `model:${slug}`;
}

export function revalidateModelTags(companySlug: string, modelSlug?: string) {
  revalidateTag(MODELS_PUBLIC_TAG, "max");
  revalidateTag(companyTag(companySlug), "max");
  if (modelSlug) {
    revalidateTag(modelTag(modelSlug), "max");
  }
}
