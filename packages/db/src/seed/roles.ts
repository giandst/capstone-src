/**
 * Assigns a rol to each demo user.
 *
 * Roles are written straight to the database because this iteration has no user
 * administration screen, and building one adds nothing to the prototype's
 * argument. Declared as trabajo futuro.
 *
 * Run: bun run db:roles
 */
import dotenv from "dotenv";

// Same as reset-demo.ts: under turbo the cwd is packages/db, which has no .env.
dotenv.config({ path: `${import.meta.dir}/../../../../apps/server/.env` });

const { eq } = await import("drizzle-orm");
const { db } = await import("../index");
const { user } = await import("../schema/auth");
const { perfil, ROLES } = await import("../schema/mpd");

type Rol = (typeof ROLES)[number];

const ASSIGNMENTS: Array<[string, Rol]> = [
	["a@a.cl", "encargado"],
	["b@b.cl", "comite"],
	["c@c.cl", "auditor"],
];

export async function assignRoles() {
	const applied: string[] = [];
	const missing: string[] = [];

	for (const [email, rol] of ASSIGNMENTS) {
		const u = await db.query.user.findFirst({ where: eq(user.email, email) });
		if (!u) {
			missing.push(email);
			continue;
		}
		await db
			.insert(perfil)
			.values({ userId: u.id, rol })
			.onConflictDoUpdate({ target: perfil.userId, set: { rol } });
		applied.push(`${email} → ${rol}`);
	}

	return { applied, missing };
}

if (import.meta.main) {
	const r = await assignRoles();
	for (const a of r.applied) console.log(`  ${a}`);
	if (r.missing.length) {
		console.log(`  sin usuario aún: ${r.missing.join(", ")}`);
	}
}
