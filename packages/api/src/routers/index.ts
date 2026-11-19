import { protectedProcedure, publicProcedure, router } from "../index";
import { mpdRouter } from "./mpd";

export const appRouter = router({
	healthCheck: publicProcedure.query(() => {
		return "OK";
	}),
	/** The interface reads the rol only to avoid offering actions the server would
	 *  reject. Authorization stays on the server; this is just the view. */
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
