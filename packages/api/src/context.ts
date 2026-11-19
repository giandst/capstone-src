import { auth } from "@capstone-src/auth";
import { db } from "@capstone-src/db";
import { perfil, type ROLES } from "@capstone-src/db/schema/mpd";
import { eq } from "drizzle-orm";
import type { Context as HonoContext } from "hono";

export type Rol = (typeof ROLES)[number];

export type CreateContextOptions = {
	context: HonoContext;
};

export async function createContext({ context }: CreateContextOptions) {
	const session = await auth.api.getSession({
		headers: context.req.raw.headers,
	});

	// The rol is resolved here rather than in each procedure, so the authorization
	// rules live in one place.
	let rol: Rol | null = null;
	if (session?.user?.id) {
		const row = await db.query.perfil.findFirst({
			where: eq(perfil.userId, session.user.id),
		});
		// A user with no perfil row falls back to encargado: that was the role of the
		// only user that existed before roles were introduced.
		rol = row?.rol ?? "encargado";
	}

	return {
		auth: null,
		session,
		rol,
	};
}

export type Context = Awaited<ReturnType<typeof createContext>>;
