import { useQuery } from "@tanstack/react-query";

import { authClient } from "@/lib/auth-client";
import { trpc } from "@/utils/trpc";

/**
 * The current session's rol, used only to avoid offering actions the server will
 * reject. Authorization lives on the server; this decides what gets painted.
 *
 * Gated on the session because miRol is a protected procedure: asking for it
 * while signed out answers 401 and raises an error toast over the login screen.
 */
export function useRol() {
	const { data: session, isPending: sesionPendiente } = authClient.useSession();
	const haySesion = !!session?.user;

	const query = useQuery({
		...trpc.miRol.queryOptions(),
		enabled: haySesion,
	});
	const rol = query.data?.rol ?? null;

	return {
		rol,
		// Still loading while the session itself is unresolved: without this the
		// caller sees "no rol" for a frame and renders the empty state.
		loading: sesionPendiente || (haySesion && query.isPending),
		/** Operates the modelo: ingesta, authoring controles, routine review. */
		isEncargado: rol === "encargado",
		/** Resolves escalated alertas. */
		isComite: rol === "comite",
		/** Read-only: evaluates the modelo and cannot alter what it evaluates. */
		isAuditor: rol === "auditor",
		canOperate: rol === "encargado" || rol === "comite",
	};
}
