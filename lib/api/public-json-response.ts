import { NextResponse } from "next/server";
import { z } from "zod";
import {
  PUBLIC_CACHE_CONTROL,
  buildPublicModelsPayload,
  computeEtag,
} from "@/lib/api/models-payload";
import { getCompanies, getLastUpdatedLabel, getModels } from "@/lib/data/repository";
import { getClientIp, getPublicApiRateLimiter } from "@/lib/rate-limit";
import { trackSecuritySpike } from "@/lib/logging";

const MAX_PUBLIC_JSON_BYTES = 5 * 1024 * 1024;

export function hasDuplicateQueryParams(searchParams: URLSearchParams): boolean {
  const seen = new Set<string>();
  for (const key of searchParams.keys()) {
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

export function etagMatches(ifNoneMatchHeader: string | null, etag: string): boolean {
  if (!ifNoneMatchHeader) return false;
  const normalizedTarget = etag.replace(/^W\//i, "").trim();
  return ifNoneMatchHeader
    .split(",")
    .map((part) => part.trim())
    .some((part) => part === "*" || part.replace(/^W\//i, "").trim() === normalizedTarget);
}

export const publicModelsQuerySchema = z
  .object({
    company: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9-]+$/i)
      .optional(),
    open_weights: z.enum(["true", "false"]).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    max_output_price: z
      .string()
      .trim()
      .max(16)
      .regex(/^\d+(\.\d+)?$/)
      .refine((v) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 && n <= 10_000;
      })
      .optional(),
    min_context: z
      .string()
      .trim()
      .max(12)
      .regex(/^\d+$/)
      .refine((v) => {
        const n = Number(v);
        return Number.isInteger(n) && n >= 1 && n <= 10_000_000;
      })
      .optional(),
    sort: z.enum(["default", "cheapest", "context"]).optional(),
  })
  .strict();

function apiError(status: number, code: string, message: string, headers?: HeadersInit) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store", ...headers } },
  );
}

export async function handlePublicModelsRequest(
  request: Request,
  rawQuery?: Record<string, string>,
): Promise<NextResponse> {
  const ip = getClientIp(request);
  const limiter = getPublicApiRateLimiter();
  const limitStatus = await limiter.check(ip);

  const rateHeaders = {
    "X-RateLimit-Limit": String(limitStatus.limit),
    "X-RateLimit-Remaining": String(limitStatus.remaining),
    "X-RateLimit-Reset": String(limitStatus.resetSeconds),
  };

  if (!limitStatus.allowed) {
    trackSecuritySpike("rate_limit_429");
    return apiError(429, "rate_limited", "Rate limit exceeded. Maximum 60 requests per minute.", {
      ...rateHeaders,
      "Retry-After": String(limitStatus.resetSeconds),
    });
  }

  let parsedQuery: z.infer<typeof publicModelsQuerySchema> | undefined;
  if (rawQuery) {
    const parsed = publicModelsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      return apiError(
        400,
        "invalid_query",
        "Invalid or unsupported query parameters.",
        rateHeaders,
      );
    }
    parsedQuery = parsed.data;
  }

  let models;
  let companies;
  let dbUpdatedLabel: string;
  try {
    [models, companies, dbUpdatedLabel] = await Promise.all([
      getModels(),
      getCompanies(),
      getLastUpdatedLabel(),
    ]);
  } catch {
    return apiError(
      503,
      "service_unavailable",
      "Database temporarily unavailable. Please retry shortly.",
      {
        ...rateHeaders,
        "Retry-After": "30",
      },
    );
  }
  const payload = buildPublicModelsPayload({
    company: parsedQuery?.company ?? null,
    openWeightsOnly: parsedQuery?.open_weights === "true",
    openWeights:
      parsedQuery?.open_weights === "true"
        ? true
        : parsedQuery?.open_weights === "false"
          ? false
          : undefined,
    q: parsedQuery?.q ?? null,
    maxOutputPrice: parsedQuery?.max_output_price ? Number(parsedQuery.max_output_price) : null,
    minContextTokens: parsedQuery?.min_context ? Number(parsedQuery.min_context) : null,
    sort: parsedQuery?.sort ?? "default",
    models,
    companies,
    updatedLabel: dbUpdatedLabel === "Static catalog" ? undefined : dbUpdatedLabel,
  });
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body, "utf8") > MAX_PUBLIC_JSON_BYTES) {
    return apiError(500, "payload_too_large", "Response exceeded maximum size limit.", rateHeaders);
  }

  const etag = computeEtag(body);
  if (etagMatches(request.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ...rateHeaders,
        "Cache-Control": PUBLIC_CACHE_CONTROL,
        ETag: etag,
      },
    });
  }

  return new NextResponse(body, {
    status: 200,
    headers: {
      ...rateHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": PUBLIC_CACHE_CONTROL,
      ETag: etag,
    },
  });
}
