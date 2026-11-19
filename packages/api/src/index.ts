import { initTRPC, TRPCError } from "@trpc/server";

import type { Context, Rol } from "./context";

export const t = initTRPC.context<Context>().create();

export const router = t.router;

export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
	if (!ctx.session) {
		throw new TRPCError({
			code: "UNAUTHORIZED",
			message: "Authentication required",
			cause: "No session",
		});
	}
	return next({
		ctx: {
			...ctx,
			session: ctx.session,
			rol: ctx.rol ?? "encargado",
		},
	});
});

/**
 * Restringe un procedimiento a ciertos roles.
 *
 * El auditor queda fuera de todo lo que escribe, a proposito: su funcion es
 * evaluar el modelo, y un evaluador que pueda alterar lo que evalua no es
 * independiente. La restriccion es parte del argumento, no una limitacion de la
 * implementacion.
 */
function exigirRol(...permitidos: Rol[]) {
	return protectedProcedure.use(({ ctx, next }) => {
		if (!permitidos.includes(ctx.rol)) {
			throw new TRPCError({
				code: "FORBIDDEN",
				message: `Esta acción requiere el rol ${permitidos.join(" o ")}. La sesión actual es ${ctx.rol}.`,
			});
		}
		return next({ ctx });
	});
}

/** Lectura: los tres roles. El auditor existe para poder leerlo todo. */
export const lecturaProcedure = protectedProcedure;

/** Operación del modelo: ingesta, autoría de controles, revisión corriente. */
export const encargadoProcedure = exigirRol("encargado");

/** Resolución de lo escalado. Ver `flujo-del-encargado`: independencia. */
export const comiteProcedure = exigirRol("comite");

/** Acciones que cualquiera de los dos roles operativos puede ejecutar. */
export const operativoProcedure = exigirRol("encargado", "comite");
