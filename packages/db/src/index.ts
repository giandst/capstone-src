import { env } from "@capstone-src/env/server";
import { drizzle as drizzleBun } from "drizzle-orm/bun-sqlite";
import type { drizzle as drizzleLibsql } from "drizzle-orm/libsql";

import * as schema from "./schema";

/**
 * El driver nativo de libsql no puede embeberse en un ejecutable único de Bun, y
 * el despliegue portable es justamente un ejecutable único. SQLite viene
 * compilado dentro de Bun, así que para una base en archivo local se usa ese
 * driver y el paquete queda sin dependencias nativas.
 *
 * Turso remoto (libsql://, https://) sigue usando el driver de libsql, de modo
 * que el sustrato declarado en RNF-13 no cambia. Su carga es diferida a
 * propósito: un import estático se incluiría en el ejecutable y fallaría al
 * arrancar aunque nunca se use una base remota.
 */
type Base = ReturnType<typeof drizzleLibsql<typeof schema>>;

function esArchivoLocal(url: string): boolean {
	return url.startsWith("file:") || !url.includes("://");
}

function crearRemota(url: string): Base {
	const { createClient } = require("@libsql/client");
	const { drizzle } = require("drizzle-orm/libsql");
	return drizzle({ client: createClient({ url }), schema });
}

export function createDb(): Base {
	const url = env.DATABASE_URL;

	if (esArchivoLocal(url)) {
		const ruta = url.replace(/^file:/, "");
		// Ambos drivers exponen la misma superficie para las consultas que usa el
		// proyecto; se unifica el tipo declarado para no duplicar las firmas en
		// cada consulta del resto del código.
		return drizzleBun({ connection: ruta, schema }) as unknown as Base;
	}

	return crearRemota(url);
}

export const db = createDb();
