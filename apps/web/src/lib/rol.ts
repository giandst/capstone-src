import { useQuery } from "@tanstack/react-query";

import { trpc } from "@/utils/trpc";

/**
 * Rol de la sesión actual, para no ofrecer acciones que el servidor va a
 * rechazar. La autorización vive en el servidor: esto sólo decide qué se pinta.
 */
export function useRol() {
	const consulta = useQuery(trpc.miRol.queryOptions());
	const rol = consulta.data?.rol ?? null;

	return {
		rol,
		cargando: consulta.isLoading,
		/** Opera el modelo: ingesta, autoría de controles, revisión corriente. */
		esEncargado: rol === "encargado",
		/** Resuelve lo escalado. */
		esComite: rol === "comite",
		/** Sólo lectura: evalúa el modelo y no puede alterar lo que evalúa. */
		esAuditor: rol === "auditor",
		puedeOperar: rol === "encargado" || rol === "comite",
	};
}
