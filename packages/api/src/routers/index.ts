import { protectedProcedure, publicProcedure, router } from "../index";
import { mpdRouter } from "./mpd";

export const appRouter = router({
	healthCheck: publicProcedure.query(() => {
		return "OK";
	}),
	privateData: protectedProcedure.query(({ ctx }) => {
		return {
			message: "This is private",
			user: ctx.session.user,
		};
	}),
	mpd: mpdRouter,
});
export type AppRouter = typeof appRouter;
