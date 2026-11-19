import { createFileRoute, redirect } from "@tanstack/react-router";

import Loader from "@/components/loader";
import { authClient } from "@/lib/auth-client";

/**
 * The root has no content of its own: whoever arrives came to work the alerta
 * queue, so they go straight there or to sign-in. The component exists so there
 * is something to paint while `beforeLoad` resolves the session; without it the
 * screen is blank during that check.
 */
export const Route = createFileRoute("/")({
	component: () => <Loader />,
	beforeLoad: async () => {
		const session = await authClient.getSession();
		throw redirect({ to: session.data ? "/alertas" : "/login" });
	},
});
