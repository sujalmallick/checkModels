import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeonHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export function createDbClient(connectionString?: string) {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is required to connect to PostgreSQL.");
  }

  // Use Neon's HTTPS (port 443) driver for *.neon.tech URLs so queries work
  // even when outbound TCP port 5432 is firewalled.
  if (url.includes(".neon.tech")) {
    const sql = neon(url);
    const db = drizzleNeonHttp(sql, { schema }) as unknown as ReturnType<
      typeof drizzlePostgres<typeof schema>
    >;
    return {
      db,
      client: { end: async () => {} },
    };
  }

  const client = postgres(url, {
    max: 3,
    idle_timeout: 20,
    connect_timeout: 30,
  });

  const db = drizzlePostgres(client, { schema });
  return { db, client };
}

export type DbClient = ReturnType<typeof createDbClient>["db"];
