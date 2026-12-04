import { createDb } from "@capstone-src/db";
import * as schema from "@capstone-src/db/schema/auth";
import { env } from "@capstone-src/env/server";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

export function createAuth() {
	const db = createDb();

	// SameSite=None requires Secure, and Secure requires HTTPS. Over plain http — local
	// dev and LAN demos — the browser refuses the cookie and the session never sticks,
	// so fall back to lax there and keep the cross-origin behaviour when served over TLS.
	const sobreHttps = env.BETTER_AUTH_URL.startsWith("https://");

	return betterAuth({
		database: drizzleAdapter(db, {
			provider: "sqlite",

			schema: schema,
		}),
		trustedOrigins: [env.CORS_ORIGIN],
		emailAndPassword: {
			enabled: true,
			// Registration stays open because provisioning the demo users goes through
			// this endpoint. It is not what grants access: a rol comes from a perfil
			// row, and an account without one is refused everything, down to reading
			// the queue. The roles are appointments — the encargado de prevención is
			// designated by the administración under Ley 20.393 art. 4 N°1 — so an
			// account that registers itself gets no standing in the modelo.
		},
		secret: env.BETTER_AUTH_SECRET,
		baseURL: env.BETTER_AUTH_URL,
		advanced: {
			defaultCookieAttributes: {
				sameSite: sobreHttps ? "none" : "lax",
				secure: sobreHttps,
				httpOnly: true,
			},
		},
		plugins: [],
	});
}

export const auth = createAuth();
