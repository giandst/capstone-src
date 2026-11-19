import { useQuery } from "@tanstack/react-query";

import { trpc } from "@/utils/trpc";

/**
 * The current session's rol, used only to avoid offering actions the server will
 * reject. Authorization lives on the server; this decides what gets painted.
 */
export function useRol() {
	const query = useQuery(trpc.miRol.queryOptions());
	const rol = query.data?.rol ?? null;

	return {
		rol,
		loading: query.isLoading,
		/** Operates the modelo: ingesta, authoring controles, routine review. */
		isEncargado: rol === "encargado",
		/** Resolves escalated alertas. */
		isComite: rol === "comite",
		/** Read-only: evaluates the modelo and cannot alter what it evaluates. */
		isAuditor: rol === "auditor",
		canOperate: rol === "encargado" || rol === "comite",
	};
}
