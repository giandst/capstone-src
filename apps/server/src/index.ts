import { createContext } from "@capstone-src/api/context";
import { appRouter } from "@capstone-src/api/routers/index";
import { auth } from "@capstone-src/auth";
import { env } from "@capstone-src/env/server";
import { trpcServer } from "@hono/trpc-server";
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

const app = new Hono();

app.use(logger());
app.use(
	"/*",
	cors({
		origin: env.CORS_ORIGIN,
		allowMethods: ["GET", "POST", "OPTIONS"],
		allowHeaders: ["Content-Type", "Authorization"],
		credentials: true,
	}),
);

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.use(
	"/trpc/*",
	trpcServer({
		router: appRouter,
		createContext: (_opts, context) => {
			return createContext({ context });
		},
	}),
);

app.get("/salud", (c) => c.text("OK"));

// Portable mode: when WEB_DIR points at the built web app, this process serves
// it alongside the API. One port, one executable, no repository and no dev
// server. Without the variable, behaviour is unchanged.
const WEB_DIR = process.env.WEB_DIR;

if (WEB_DIR) {
	app.use("/assets/*", serveStatic({ root: WEB_DIR }));
	app.get("/favicon.ico", serveStatic({ root: WEB_DIR, path: "favicon.ico" }));

	// The app routes on the client: any path that is not API or asset returns the
	// index so the browser router can resolve it.
	app.get("*", serveStatic({ root: WEB_DIR, path: "index.html" }));
} else {
	app.get("/", (c) => c.text("OK"));
}

export default app;
