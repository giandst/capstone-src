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
	// The rol is deliberately left as it came: it may be null, and `requireRole`
	// is what refuses. Only `miRol` reads it without one, so the interface can say
	// the account has no rol instead of failing on every screen.
	return next({ ctx: { ...ctx, session: ctx.session } });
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
		// Fails closed. A session with no perfil has no rol and gets nothing, rather
		// than being granted one by default.
		if (!ctx.rol) {
			throw new TRPCError({
				code: "FORBIDDEN",
				message:
					"La cuenta no tiene un rol asignado en el modelo. El encargado de cumplimiento debe asignarlo.",
			});
		}
		if (!allowed.includes(ctx.rol)) {
			throw new TRPCError({
				code: "FORBIDDEN",
				message: `Esta acción requiere el rol ${allowed.join(" o ")}. La sesión actual es ${ctx.rol}.`,
			});
		}
		// Narrowed for the handlers: past this point ctx.rol is a Rol, not null.
		return next({ ctx: { ...ctx, rol: ctx.rol } });
	});
}

/** Read access: all three roles. The auditor exists in order to read everything.
 *  Listed one by one on purpose: a new rol has to decide about read access. */
export const lecturaProcedure = requireRole("encargado", "comite", "auditor");

/** Operating the modelo: ingesta, authoring controles, routine review. */
export const encargadoProcedure = requireRole("encargado");

/** Actions either operating role may take. The comité's exclusive hold on
 *  escalated alertas is not a role gate: it depends on the alerta's estado, so
 *  it is enforced in the handler. */
export const operativoProcedure = requireRole("encargado", "comite");
