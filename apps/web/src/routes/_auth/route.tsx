import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { authClient } from "@/lib/auth-client";
import { useRol } from "@/lib/rol";

export const Route = createFileRoute("/_auth")({
	component: AuthLayout,
	beforeLoad: async () => {
		const session = await authClient.getSession();
		if (!session.data) {
			throw redirect({
				to: "/login",
			});
		}
		return { session };
	},
});

function AuthLayout() {
	const { rol, loading } = useRol();

	if (loading) {
		return <p className="p-6 text-muted-foreground text-sm">Cargando…</p>;
	}

	// Sin rol asignado el servidor niega todas las operaciones. Decirlo una vez
	// aquí es más claro que dejar que cada pantalla falle por su cuenta.
	if (!rol) {
		return (
			<div className="mx-auto max-w-md space-y-3 p-6 text-center">
				<h1 className="font-semibold text-lg tracking-tight">
					Cuenta sin rol asignado
				</h1>
				<p className="text-muted-foreground text-sm">
					Esta cuenta existe pero no tiene un rol en el modelo de prevención.
					Los roles los asigna el encargado de cumplimiento: no se autoasignan.
				</p>
			</div>
		);
	}

	return <Outlet />;
}
