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
 * Restricts a procedure to a set of roles.
 *
 * The auditor is excluded from everything that writes, deliberately: their job
 * is to evaluate the modelo, and an evaluator who can alter what they evaluate
 * is not independent. The restriction is part of the argument, not a limitation
 * of the implementation.
 */
function requireRole(...allowed: Rol[]) {
	return protectedProcedure.use(({ ctx, next }) => {
		if (!allowed.includes(ctx.rol)) {
			throw new TRPCError({
				code: "FORBIDDEN",
				message: `Esta acción requiere el rol ${allowed.join(" o ")}. La sesión actual es ${ctx.rol}.`,
			});
		}
		return next({ ctx });
	});
}

/** Read access: all three roles. The auditor exists in order to read everything. */
export const lecturaProcedure = protectedProcedure;

/** Operating the modelo: ingesta, authoring controles, routine review. */
export const encargadoProcedure = requireRole("encargado");

/** Actions either operating role may take. The comité's exclusive hold on
 *  escalated alertas is not a role gate: it depends on the alerta's estado, so
 *  it is enforced in the handler. */
export const operativoProcedure = requireRole("encargado", "comite");
