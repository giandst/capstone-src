import { createFileRoute, redirect } from "@tanstack/react-router";

import Loader from "@/components/loader";
import { authClient } from "@/lib/auth-client";

/**
 * La raíz no tiene contenido propio: quien entra viene a trabajar la cola de
 * alertas, así que se va directo ahí o al ingreso. El componente existe para que
 * haya algo que pintar mientras `beforeLoad` resuelve la sesión; sin él la
 * pantalla queda en blanco durante la comprobación.
 */
export const Route = createFileRoute("/")({
	component: () => <Loader />,
	beforeLoad: async () => {
		const sesion = await authClient.getSession();
		throw redirect({ to: sesion.data ? "/alertas" : "/login" });
	},
});
