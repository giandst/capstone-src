/**
 * Resets the demo database to a clean starting state, so the demo can be rehearsed
 * repeatedly and run from a known point.
 *
 * Leaves: the senal catalog, the seeded control `cep-compras-01`, and all users and their
 * credentials — a reset must never lock you out of the app.
 * Clears: every evento, alerta, breakdown, revision, caso, lote, proveedor and persona,
 * plus any control authored during rehearsal.
 *
 * The CSV is deliberately NOT ingested: the demo starts from an empty queue so the upload
 * is part of what gets shown. The offline fallback database is built by resetting and then
 * uploading through the running app, which exercises the real path.
 *
 * Run: bun run db:reset-demo
 */
import dotenv from "dotenv";

// Loaded explicitly, like drizzle.config.ts: under turbo the cwd is packages/db, where
// there is no .env, so the env package would find nothing and fail validation.
// The imports below are dynamic for a reason — a static import is hoisted above this call
// and would read env before it exists.
dotenv.config({ path: `${import.meta.dir}/../../../../apps/server/.env` });

const { eq } = await import("drizzle-orm");
const { db } = await import("../index");
const schema = await import("../schema/mpd");
const { seedMpd } = await import("./mpd");

const CONTROL_SEMILLA = "cep-compras-01";

export async function resetDemo() {
	// Children before parents: no cascade is assumed.
	await db.delete(schema.alertaSenal);
	await db.delete(schema.revision);
	await db.delete(schema.caso);
	await db.delete(schema.alerta);
	await db.delete(schema.evento);
	await db.delete(schema.loteIngesta);
	await db.delete(schema.proveedor);
	await db.delete(schema.persona);

	// Controles authored during rehearsal go; the seeded one is restored by seedMpd.
	const sobrantes = await db
		.select({ id: schema.control.id, codigo: schema.control.codigo })
		.from(schema.control);
	for (const c of sobrantes) {
		if (c.codigo !== CONTROL_SEMILLA) {
			await db
				.delete(schema.controlSenal)
				.where(eq(schema.controlSenal.controlId, c.id));
			await db.delete(schema.control).where(eq(schema.control.id, c.id));
		}
	}

	return seedMpd();
}

if (import.meta.main) {
	const r = await resetDemo();
	console.log(
		`Reset demo: ${r.senales} senales, ${r.controles} control (${CONTROL_SEMILLA}). Usuarios intactos.`,
	);
	console.log(
		"Sin eventos: la cola arranca vacia y la carga del CSV es parte de la demo.",
	);
}
