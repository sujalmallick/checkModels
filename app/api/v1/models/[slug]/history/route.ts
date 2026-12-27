import { NextResponse } from "next/server";
import {
  getCachedPublicModelHistory,
  HistoryQuerySchema,
  HistorySlugSchema,
} from "@/lib/api/model-history";
import { computeEtag, PUBLIC_CACHE_CONTROL } from "@/lib/api/models-payload";
import { etagMatches, hasDuplicateQueryParams } from "@/lib/api/public-json-response";
import { DatabaseUnavailableError } from "@/lib/data/repository";
import { trackSecuritySpike } from "@/lib/logging";
import { getClientIp, getPublicApiRateLimiter } from "@/lib/rate-limit";

const MAX_RESPONSE_BYTES = 512 * 1024;

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const ip = getClientIp(request);
  const rl = await getPublicApiRateLimiter().check(`history:${ip}`);
  const rateHeaders = {
    "X-RateLimit-Limit": String(rl.limit),
    "X-RateLimit-Remaining": String(rl.remaining),
    "X-RateLimit-Reset": String(rl.resetSeconds),
  };

  if (!rl.allowed) {
    trackSecuritySpike("rate_limit_429");
    return NextResponse.json(
      { error: { code: "rate_limited", message: "Too many requests. Please slow down." } },
      {
        status: 429,
        headers: {
          ...rateHeaders,
          "Cache-Control": "no-store",
          "Retry-After": String(rl.resetSeconds),
        },
      },
    );
  }

  const { slug: rawSlug } = await context.params;
  const parsedSlug = HistorySlugSchema.safeParse(rawSlug);
  if (!parsedSlug.success) {
    return NextResponse.json(
      { error: { code: "bad_request", message: "Invalid model slug." } },
      { status: 400, headers: { ...rateHeaders, "Cache-Control": "no-store" } },
    );
  }

  const { searchParams } = new URL(request.url);
  if (hasDuplicateQueryParams(searchParams)) {
    return NextResponse.json(
      { error: { code: "bad_request", message: "Duplicate query parameters are not allowed." } },
      { status: 400, headers: { ...rateHeaders, "Cache-Control": "no-store" } },
    );
  }
  const rawQuery = Object.fromEntries(searchParams.entries());
  const parsedQuery = HistoryQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    return NextResponse.json(
      { error: { code: "bad_request", message: "Invalid query parameters." } },
      { status: 400, headers: { ...rateHeaders, "Cache-Control": "no-store" } },
    );
  }

  try {
    const payload = await getCachedPublicModelHistory({
      slug: parsedSlug.data,
      type: parsedQuery.data.type,
      limit: parsedQuery.data.limit,
    });

    if (!payload) {
      return NextResponse.json(
        { error: { code: "not_found", message: "Model not found." } },
        { status: 404, headers: { ...rateHeaders, "Cache-Control": "no-store" } },
      );
    }

    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body, "utf8") > MAX_RESPONSE_BYTES) {
      return NextResponse.json(
        {
          error: {
            code: "payload_too_large",
            message: "History payload exceeds maximum size; pass a smaller limit parameter.",
          },
        },
        { status: 413, headers: { ...rateHeaders, "Cache-Control": "no-store" } },
      );
    }

    const etag = computeEtag(body);
    if (etagMatches(request.headers.get("if-none-match"), etag)) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ...rateHeaders,
          ETag: etag,
          "Cache-Control": PUBLIC_CACHE_CONTROL,
        },
      });
    }

    return new NextResponse(body, {
      status: 200,
      headers: {
        ...rateHeaders,
        "Content-Type": "application/json; charset=utf-8",
        ETag: etag,
        "Cache-Control": PUBLIC_CACHE_CONTROL,
      },
    });
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: { code: "service_unavailable", message: "Database is temporarily unavailable." } },
        {
          status: 503,
          headers: {
            ...rateHeaders,
            "Cache-Control": "no-store",
            "Retry-After": "30",
          },
        },
      );
    }
    return NextResponse.json(
      { error: { code: "internal_error", message: "Unable to load model history." } },
      { status: 500, headers: { ...rateHeaders, "Cache-Control": "no-store" } },
    );
  }
}
