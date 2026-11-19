import { protectedProcedure, publicProcedure, router } from "../index";
import { mpdRouter } from "./mpd";

export const appRouter = router({
	healthCheck: publicProcedure.query(() => {
		return "OK";
	}),
	/** La interfaz consulta el rol para no ofrecer acciones que el servidor va a
	 *  rechazar. La autorizacion sigue siendo del servidor: esto es solo la vista. */
	miRol: protectedProcedure.query(({ ctx }) => ({
		rol: ctx.rol,
		nombre: ctx.session.user.name,
	})),
	privateData: protectedProcedure.query(({ ctx }) => {
		return {
			message: "This is private",
			user: ctx.session.user,
		};
	}),
	mpd: mpdRouter,
});
export type AppRouter = typeof appRouter;
