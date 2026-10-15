import { buttonVariants } from "@capstone-src/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/controles/")({
	component: RouteComponent,
});

function RouteComponent() {
	const controles = useQuery(trpc.mpd.controles.listar.queryOptions());

	return (
		<div className="mx-auto max-w-4xl space-y-6 p-6">
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div className="space-y-1">
					<h1 className="font-semibold text-2xl">Controles</h1>
					<p className="text-muted-foreground text-sm">
						Cada control es una definición declarativa que el motor ejecuta sin
						modificarse. Agregar un delito es configuración, no código nuevo.
					</p>
				</div>
				<Link to="/controles/nuevo" className={buttonVariants({ size: "sm" })}>
					Nuevo control
				</Link>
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
					<li key={c.id} className="rounded-lg border p-4">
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
									{c.codigo} v{c.version} · {c.delito.replace(/_/g, " ")} ·
									evento {c.tipoEvento}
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
