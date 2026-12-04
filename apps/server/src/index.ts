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
	// Any file that exists in the built web directory is served as itself. Listing
	// them one by one was how favicon.ico stayed wired after the file became an
	// .svg, and the wildcard below silently answered it with the index instead.
	app.use("/*", serveStatic({ root: WEB_DIR }));

	// The app routes on the client, so a path with no file behind it returns the
	// index for the browser router to resolve. Two kinds of path are excluded and
	// get a 404 instead, because answering them with HTML hides the mistake: one
	// that looks like a file, and one under an API prefix, where a mistyped route
	// would otherwise come back as a 200 full of HTML for a caller expecting JSON.
	app.get("*", (c, next) => {
		const ruta = new URL(c.req.url).pathname;
		if (/\.[a-z0-9]+$/i.test(ruta)) return next();
		if (/^\/(api|trpc)\//.test(ruta)) return next();
		return serveStatic({ root: WEB_DIR, path: "index.html" })(c, next);
	});
} else {
	app.get("/", (c) => c.text("OK"));
}

export default app;
