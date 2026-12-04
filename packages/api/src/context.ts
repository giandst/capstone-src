import { auth } from "@capstone-src/auth";
import { db } from "@capstone-src/db";
import { perfil, type ROLES } from "@capstone-src/db/schema/mpd";
import { eq } from "drizzle-orm";
import type { Context as HonoContext } from "hono";

export type Rol = (typeof ROLES)[number];

export type CreateContextOptions = {
	context: HonoContext;
};

/**
 * The rol of a user, read from their perfil.
 *
 * No perfil means no rol, and no rol means no access. This used to fall back to
 * encargado, from when that was the only user that existed: with three roles
 * that fallback handed the modelo to any account without a perfil. It lives in
 * its own function so the line that grants or denies access can be tested
 * without going through HTTP.
 */
export async function rolDeUsuario(userId: string): Promise<Rol | null> {
	const row = await db.query.perfil.findFirst({
		where: eq(perfil.userId, userId),
	});
	return row?.rol ?? null;
}

export async function createContext({ context }: CreateContextOptions) {
	const session = await auth.api.getSession({
		headers: context.req.raw.headers,
	});

	const rol = session?.user?.id ? await rolDeUsuario(session.user.id) : null;

	return {
		auth: null,
		session,
		rol,
	};
}

export type Context = Awaited<ReturnType<typeof createContext>>;
