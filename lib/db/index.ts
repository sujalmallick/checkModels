import { neon, Pool } from "@neondatabase/serverless";
import { drizzle as drizzleNeonHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzleNeonServerless } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { logError } from "@/lib/logging";
import * as schema from "./schema";

const STATEMENT_TIMEOUT_MS = 15_000;

export function isNeonHostname(urlString: string): boolean {
  try {
    const { hostname } = new URL(urlString);
    return hostname.toLowerCase().endsWith(".neon.tech");
  } catch {
    return false;
  }
}
const sharedPostgresClients = new Map<
  string,
  {
    db: ReturnType<typeof drizzlePostgres<typeof schema>>;
    client: { end: () => Promise<void> };
  }
>();

function getSharedPostgresClient(url: string) {
  const existing = sharedPostgresClients.get(url);
  if (existing) return existing;

  const pgClient = postgres(url, {
    max: 3,
    idle_timeout: 20,
    connect_timeout: 15,
    connection: {
      statement_timeout: STATEMENT_TIMEOUT_MS,
    },
  });
  const db = drizzlePostgres(pgClient, { schema });
  const entry = {
    db,
    // Shared singleton persists across requests; callers invoke end() as a safe no-op
    client: { end: async () => {} },
  };
  sharedPostgresClients.set(url, entry);
  return entry;
}

export function createDbClient(connectionString?: string) {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is required to connect to PostgreSQL.");
  }

  // Use Neon's HTTPS (port 443) driver for *.neon.tech URLs so queries work
  // even when outbound TCP port 5432 is firewalled.
  if (isNeonHostname(url)) {
    const sql = neon(url);
    const db = drizzleNeonHttp(sql, { schema }) as unknown as ReturnType<
      typeof drizzlePostgres<typeof schema>
    >;
    return {
      db,
      client: { end: async () => {} },
    };
  }

  return getSharedPostgresClient(url);
}

/**
 * Creates a Neon serverless WebSocket Pool compatible with pooled PgBouncer endpoints.
 * Neon `-pooler` rejects startup `options` (such as `-c statement_timeout=...`),
 * so omit startup options and attach an error listener to prevent unhandled WebSocket crashes.
 */
export function createNeonPool(connectionString: string, opts?: { max?: number }): Pool {
  const pool = new Pool({
    connectionString,
    ...(opts?.max !== undefined ? { max: opts.max } : {}),
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: STATEMENT_TIMEOUT_MS,
  });
  if (typeof pool.on === "function") {
    pool.on("error", (err: unknown) => {
      logError("neon_pool_error", {
        message: err instanceof Error ? err.message : "unknown",
      });
    });
  }
  return pool;
}

/**
 * Transactional write client supporting ACID `db.transaction(...)` on both
 * Neon (Pool over serverless driver) and standard PostgreSQL.
 */
export function createWriteDbClient(connectionString?: string) {
  const url = (connectionString ?? process.env.DATABASE_WRITE_URL)?.trim();
  if (!url || url.includes("replace-with")) {
    throw new Error(
      "DATABASE_WRITE_URL environment variable is required for writes (never falls back to DATABASE_URL).",
    );
  }

  if (isNeonHostname(url)) {
    const pool = createNeonPool(url);
    const db = drizzleNeonServerless(pool, { schema }) as unknown as ReturnType<
      typeof drizzlePostgres<typeof schema>
    >;
    return {
      db,
      client: { end: () => pool.end() },
    };
  }

  return getSharedPostgresClient(url);
}

export type DbClient = ReturnType<typeof createDbClient>["db"];
