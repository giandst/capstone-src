import { env } from "@capstone-src/env/server";
import { drizzle as drizzleBun } from "drizzle-orm/bun-sqlite";
import type { drizzle as drizzleLibsql } from "drizzle-orm/libsql";

import * as schema from "./schema";

/**
 * libsql's native driver cannot be embedded in a Bun single-file executable, and
 * the portable deployment is exactly that. Bun ships SQLite compiled in, so a
 * local file database uses that driver and the package carries no native deps.
 *
 * Remote Turso (libsql://, https://) still uses the libsql driver, so the
 * substrate declared in RNF-13 does not change. It is loaded lazily on purpose:
 * a static import would be bundled into the executable and fail at startup even
 * when no remote database is ever used.
 */
type Database = ReturnType<typeof drizzleLibsql<typeof schema>>;

function isLocalFile(url: string): boolean {
	return url.startsWith("file:") || !url.includes("://");
}

function createRemote(url: string): Database {
	const { createClient } = require("@libsql/client");
	const { drizzle } = require("drizzle-orm/libsql");
	return drizzle({ client: createClient({ url }), schema });
}

export function createDb(): Database {
	const url = env.DATABASE_URL;

	if (isLocalFile(url)) {
		const path = url.replace(/^file:/, "");
		// Both drivers expose the same surface for the queries this project makes,
		// so the declared type is unified to avoid duplicating signatures at every
		// call site.
		return drizzleBun({ connection: path, schema }) as unknown as Database;
	}

	return createRemote(url);
}

export const db = createDb();
