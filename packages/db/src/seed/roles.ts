/**
 * Asigna el rol a cada usuario de demostración.
 *
 * Los roles se asignan directamente en la base porque esta iteración no tiene
 * pantalla de administración de usuarios, y construirla no aporta al argumento
 * del prototipo. Queda declarado como trabajo futuro.
 *
 * Run: bun run db:roles
 */
import dotenv from "dotenv";

// Igual que en reset-demo.ts: bajo turbo el cwd es packages/db, donde no hay .env.
dotenv.config({ path: `${import.meta.dir}/../../../../apps/server/.env` });

const { eq } = await import("drizzle-orm");
const { db } = await import("../index");
const { user } = await import("../schema/auth");
const { perfil, ROLES } = await import("../schema/mpd");

type Rol = (typeof ROLES)[number];

const ASIGNACIONES: Array<[string, Rol]> = [
	["a@a.cl", "encargado"],
	["b@b.cl", "comite"],
	["c@c.cl", "auditor"],
];

export async function asignarRoles() {
	const aplicados: string[] = [];
	const faltantes: string[] = [];

	for (const [correo, rol] of ASIGNACIONES) {
		const u = await db.query.user.findFirst({ where: eq(user.email, correo) });
		if (!u) {
			faltantes.push(correo);
			continue;
		}
		await db
			.insert(perfil)
			.values({ userId: u.id, rol })
			.onConflictDoUpdate({ target: perfil.userId, set: { rol } });
		aplicados.push(`${correo} → ${rol}`);
	}

	return { aplicados, faltantes };
}

if (import.meta.main) {
	const r = await asignarRoles();
	for (const a of r.aplicados) console.log(`  ${a}`);
	if (r.faltantes.length) {
		console.log(`  sin usuario aún: ${r.faltantes.join(", ")}`);
	}
}
