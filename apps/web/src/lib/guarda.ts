import { redirect } from "@tanstack/react-router";

import { trpcClient } from "@/utils/trpc";

type Rol = "encargado" | "comite" | "auditor";

/**
 * Impide entrar a una ruta que el rol no puede usar.
 *
 * El servidor ya rechaza cada operación, de modo que esto no es la autorización:
 * es que escribir la URL a mano no deje una pantalla a medio cargar con un error
 * de red. Quien no corresponde se va a donde sí trabaja.
 */
export async function exigirRol(...permitidos: Rol[]) {
	const { rol } = await trpcClient.miRol.query();

	if (!permitidos.includes(rol as Rol)) {
		throw redirect({
			to: rol === "auditor" ? "/efectividad" : "/alertas",
		});
	}
}
