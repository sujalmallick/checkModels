/**
 * Identity helpers for matching seed/catalog rows to OpenRouter listings.
 * Vendor prefixes (`deepseek/deepseek-chat`) and display-name punctuation
 * (`Qwen 2.5` vs `Qwen2.5`) must not create a second public model.
 */

export function stripVendorApiId(apiId: string | null | undefined): string {
  const trimmed = apiId?.trim() ?? "";
  if (!trimmed) return "";
  const slash = trimmed.indexOf("/");
  if (slash > 0 && slash < trimmed.length - 1) {
    return trimmed
      .slice(slash + 1)
      .trim()
      .toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function normalizeModelName(name: string, companyName?: string | null): string {
  let working = name.trim();
  const company = companyName?.trim();
  if (company) {
    const prefix = `${company}: `;
    if (working.toLowerCase().startsWith(prefix.toLowerCase())) {
      working = working.slice(prefix.length).trim();
    }
  }
  return working
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\+/g, " plus ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function companyNameKey(
  companySlug: string,
  name: string,
  companyName?: string | null,
): string {
  return `${companySlug.trim().toLowerCase()}::${normalizeModelName(name, companyName)}`;
}

export const MERGED_STATUS_PREFIX = "merged:";

export function isMergedModelStatus(status: string | null | undefined): boolean {
  return Boolean(status?.trim().toLowerCase().startsWith(MERGED_STATUS_PREFIX));
}

export function mergedTargetSlug(status: string | null | undefined): string | null {
  if (!isMergedModelStatus(status)) return null;
  const target = status!.trim().slice(MERGED_STATUS_PREFIX.length).trim().toLowerCase();
  return /^[a-z0-9-]+$/.test(target) ? target : null;
}

export function mergedStatusFor(canonicalSlug: string): string {
  return `${MERGED_STATUS_PREFIX}${canonicalSlug}`;
}
