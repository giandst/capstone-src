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

	// El rol se resuelve en el contexto y no en cada procedimiento, para que las
	// reglas de autorizacion queden en un solo lugar.
	let rol: Rol | null = null;
	if (session?.user?.id) {
		const fila = await db.query.perfil.findFirst({
			where: eq(perfil.userId, session.user.id),
		});
		// Un usuario sin perfil asignado queda como encargado: es el rol del unico
		// usuario que existia antes de introducir los roles.
		rol = fila?.rol ?? "encargado";
	}

	return {
		auth: null,
		session,
		rol,
	};
}

export type Context = Awaited<ReturnType<typeof createContext>>;
