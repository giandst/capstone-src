import { buttonVariants } from "@capstone-src/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import {
	BandaTag,
	EstadoTag,
	etiquetaDelito,
	formatearFecha,
	ROLES_ETIQUETA,
} from "@/components/mpd";
import { trpc } from "@/utils/trpc";

/**
 * El registro de casos.
 *
 * Promover una alerta a caso es la acción de CAP-7 que afirma que el hallazgo es
 * real, y el caso es lo que CAP-8 cierra con justificación. Hasta ahora existía
 * en la base y en un número del panel, sin pantalla: una capacidad cuyo
 * resultado no se puede ver no está entregada. Sin guarda de rol, porque es
 * justamente el registro que el auditor viene a leer.
 */
export const Route = createFileRoute("/_auth/casos")({
	component: RouteComponent,
});

function RouteComponent() {
	const casos = useQuery(trpc.mpd.casos.listar.queryOptions());
	const filas = casos.data ?? [];

	return (
		<div className="mx-auto max-w-4xl space-y-6 p-6">
			<header className="space-y-1">
				<h1 className="font-semibold text-2xl tracking-tight">Casos</h1>
				<p className="text-muted-foreground text-sm">
					{filas.length === 1
						? "1 caso abierto desde una alerta"
						: `${filas.length} casos abiertos desde una alerta`}
				</p>
			</header>

			{casos.isLoading && (
				<p className="text-muted-foreground text-sm">Cargando…</p>
			)}

			{!casos.isLoading && filas.length === 0 && (
				<div className="rounded-lg border border-dashed p-8 text-center">
					<p className="text-muted-foreground text-sm">
						Ninguna alerta ha sido promovida a caso. Promover es la decisión de
						afirmar que el hallazgo es real, y se toma desde la alerta.
					</p>
					<Link
						to="/alertas"
						className={buttonVariants({
							size: "sm",
							variant: "outline",
							className: "mt-3",
						})}
					>
						Ir a la cola
					</Link>
				</div>
			)}

			<ul className="space-y-3">
				{filas.map((c) => (
					<li
						key={c.id}
						className="space-y-2 rounded-lg border bg-card p-4 shadow-xs"
					>
						<div className="flex flex-wrap items-start justify-between gap-3">
							<div className="space-y-1">
								<div className="flex flex-wrap items-center gap-2">
									<span className="font-medium tabular-nums">
										{c.score.toFixed(2)}
									</span>
									<BandaTag banda={c.banda} />
									<EstadoTag estado={c.estadoAlerta} />
								</div>
								<p className="text-muted-foreground text-xs">
									{etiquetaDelito(c.delito)} · {formatearFecha(c.createdAt)}
								</p>
							</div>
							<Link
								to="/alertas/$id"
								params={{ id: c.alertaId }}
								className={buttonVariants({ size: "sm", variant: "outline" })}
							>
								Ver la alerta
							</Link>
						</div>

						<p className="text-sm">{c.resumen}</p>

						{/* CAP-9: el registro nombra a quien lo abrió. Un caso sin autor no
						    sirve de evidencia. */}
						<p className="text-muted-foreground text-xs">
							abierto por {c.abiertoPorNombre ?? "actor no identificado"}
							{c.abiertoPorRol ? ` · ${ROLES_ETIQUETA[c.abiertoPorRol]}` : ""}
						</p>
					</li>
				))}
			</ul>
		</div>
	);
}
