import { buttonVariants } from "@capstone-src/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { etiquetaDelito } from "@/components/mpd";
import { useRol } from "@/lib/rol";
import { trpc } from "@/utils/trpc";

// Sin guarda de rol a propósito. CAP-6 pide que quien audita el sistema pueda
// leer qué vigila un control, qué compone, cómo pesa y dónde están sus umbrales:
// negarle esta pantalla al auditor es negarle la capacidad entera. Autorar sí es
// del encargado, y eso lo restringe /controles/nuevo.
export const Route = createFileRoute("/_auth/controles/")({
	component: RouteComponent,
});

function RouteComponent() {
	const { isEncargado } = useRol();
	const controles = useQuery(trpc.mpd.controles.listar.queryOptions());

	return (
		<div className="mx-auto max-w-4xl space-y-6 p-6">
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div className="space-y-1">
					<h1 className="font-semibold text-2xl tracking-tight">Controles</h1>
					<p className="text-muted-foreground text-sm">
						Definiciones activas y los umbrales con que evalúan.
					</p>
				</div>
				{isEncargado && (
					<Link
						to="/controles/nuevo"
						className={buttonVariants({ size: "sm" })}
					>
						Nuevo control
					</Link>
				)}
			</header>

			{controles.isLoading && (
				<p className="text-muted-foreground text-sm">Cargando…</p>
			)}

			{controles.data?.length === 0 && (
				<p className="text-muted-foreground text-sm">
					Sin controles definidos.
				</p>
			)}

			<ul className="space-y-3">
				{controles.data?.map((c) => (
					<li key={c.id} className="rounded-lg border bg-card p-4 shadow-xs">
						<div className="flex flex-wrap items-start justify-between gap-3">
							<div className="space-y-1">
								<Link
									to="/controles/$codigo"
									params={{ codigo: c.codigo }}
									className="font-medium hover:underline"
								>
									{c.nombre}
								</Link>
								<p className="text-muted-foreground text-xs">
									{c.codigo} v{c.version} · {etiquetaDelito(c.delito)} · evento{" "}
									{c.tipoEvento}
								</p>
								{c.descripcion && <p className="text-sm">{c.descripcion}</p>}
							</div>
							<div className="text-right text-xs">
								<div className="text-muted-foreground">
									alerta ≥ {c.umbralAlerta.toFixed(2)}
								</div>
								<div className="text-muted-foreground">
									media ≥ {c.umbralMedia.toFixed(2)} · alta ≥{" "}
									{c.umbralAlta.toFixed(2)}
								</div>
								{!c.activo && (
									<div className="text-muted-foreground">inactivo</div>
								)}
							</div>
						</div>
					</li>
				))}
			</ul>
		</div>
	);
}
