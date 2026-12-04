import { Button, buttonVariants } from "@capstone-src/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import {
	BandaTag,
	ESTADOS,
	EstadoTag,
	etiquetaEstado,
	formatearMonto,
} from "@/components/mpd";
import { useRol } from "@/lib/rol";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/alertas/")({
	component: RouteComponent,
});

type Estado = (typeof ESTADOS)[number];

/** Estados sin resolver, que son los que esperan trabajo de alguien. */
const PENDIENTES: Estado[] = ["abierta", "en_revision", "escalada"];

function RouteComponent() {
	const { isComite, isAuditor } = useRol();

	// Una sola consulta sin filtro y el filtrado en el cliente: así cada botón
	// puede mostrar cuántas hay en su estado. Con un filtro en el servidor, un
	// estado vacío era indistinguible de un estado inexistente, y una alerta
	// escalada desaparecía sin dejar rastro de dónde quedó.
	const alertas = useQuery(trpc.mpd.alertas.listar.queryOptions({}));
	const todas = alertas.data ?? [];

	const conteos = Object.fromEntries(
		ESTADOS.map((e) => [e, todas.filter((a) => a.estado === e).length]),
	) as Record<Estado, number>;

	// El comité trabaja lo escalado, de modo que arrancar en «abierta» le dejaba
	// la cola vacía. El auditor revisa todo. Los demás parten por lo abierto.
	const [filtro, setFiltro] = useState<Estado | "todas" | "pendientes">(
		isComite || isAuditor ? "todas" : "pendientes",
	);

	const visibles =
		filtro === "todas"
			? todas
			: filtro === "pendientes"
				? todas.filter((a) => PENDIENTES.includes(a.estado as Estado))
				: todas.filter((a) => a.estado === filtro);

	const pendientes = todas.filter((a) =>
		PENDIENTES.includes(a.estado as Estado),
	).length;

	return (
		<div className="mx-auto max-w-5xl space-y-6 p-6">
			<header className="space-y-1">
				<h1 className="font-semibold text-2xl tracking-tight">
					Cola de alertas
				</h1>
				<p className="text-muted-foreground text-sm">
					{todas.length} en total · {pendientes} sin resolver
				</p>
			</header>

			<div className="flex flex-wrap gap-2">
				<Filtro
					activo={filtro === "pendientes"}
					onClick={() => setFiltro("pendientes")}
					etiqueta="Sin resolver"
					cantidad={pendientes}
				/>
				<Filtro
					activo={filtro === "todas"}
					onClick={() => setFiltro("todas")}
					etiqueta="Todas"
					cantidad={todas.length}
				/>
				<span className="mx-1 w-px self-stretch bg-border" />
				{ESTADOS.map((e) => (
					<Filtro
						key={e}
						activo={filtro === e}
						onClick={() => setFiltro(e)}
						etiqueta={etiquetaEstado(e)}
						cantidad={conteos[e]}
					/>
				))}
			</div>

			{alertas.isLoading && (
				<p className="text-muted-foreground text-sm">Cargando…</p>
			)}

			{!alertas.isLoading && visibles.length === 0 && (
				<div className="rounded-lg border border-dashed p-8 text-center">
					<p className="text-muted-foreground text-sm">
						{todas.length === 0
							? isComite
								? "No hay alertas escaladas pendientes de resolución."
								: "Sin alertas registradas."
							: "Sin alertas en este estado."}
					</p>
					{todas.length === 0 && !isComite && !isAuditor && (
						<Link
							to="/ingesta"
							className={buttonVariants({ size: "sm", className: "mt-3" })}
						>
							Cargar operaciones
						</Link>
					)}
					{todas.length > 0 && (
						<Button
							size="sm"
							variant="outline"
							className="mt-3"
							onClick={() => setFiltro("todas")}
						>
							Ver todas
						</Button>
					)}
				</div>
			)}

			{visibles.length > 0 && (
				<div className="overflow-x-auto rounded-lg border bg-card shadow-xs">
					<table className="w-full text-sm">
						{/* Los anchos se reparten a mano: por defecto la contraparte quedaba
						    apretada en dos líneas mientras sobraba ancho a la derecha. Las
						    columnas cortas no se parten; la razón social se queda con el resto. */}
						<thead className="border-b bg-muted/50 text-left">
							<tr className="text-muted-foreground text-xs uppercase tracking-wide">
								<th className="whitespace-nowrap p-3 font-medium">Puntaje</th>
								<th className="min-w-64 p-3 font-medium">Contraparte</th>
								<th className="whitespace-nowrap p-3 font-medium">Operación</th>
								<th className="p-3 font-medium">Control</th>
								<th className="whitespace-nowrap p-3 font-medium">Estado</th>
								<th className="p-3" />
							</tr>
						</thead>
						<tbody className="divide-y">
							{visibles.map((a) => (
								<tr key={a.id} className="hover:bg-muted/30">
									<td className="whitespace-nowrap p-3 align-top">
										<div className="flex items-center gap-2">
											<span className="font-medium tabular-nums">
												{a.score.toFixed(2)}
											</span>
											<BandaTag banda={a.banda} />
										</div>
									</td>
									<td className="p-3 align-top">
										<div>{a.proveedorRazonSocial ?? "—"}</div>
										<div className="text-muted-foreground text-xs">
											{a.proveedorRut}
										</div>
									</td>
									<td className="whitespace-nowrap p-3 align-top">
										<div className="tabular-nums">
											{formatearMonto(a.eventoMonto)}
										</div>
										<div className="text-muted-foreground text-xs">
											{new Date(a.eventoFecha).toLocaleDateString("es-CL")}
										</div>
									</td>
									<td className="p-3 align-top">
										<div>{a.controlNombre}</div>
										<div className="text-muted-foreground text-xs">
											{a.controlCodigo}
										</div>
									</td>
									<td className="whitespace-nowrap p-3 align-top">
										<EstadoTag estado={a.estado} />
									</td>
									<td className="whitespace-nowrap p-3 text-right align-top">
										<Link
											to="/alertas/$id"
											params={{ id: a.id }}
											className={buttonVariants({
												size: "sm",
												variant: "outline",
											})}
										>
											Abrir
										</Link>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	);
}

/** Botón de filtro con la cantidad: un estado vacío se distingue de uno lleno. */
function Filtro({
	activo,
	onClick,
	etiqueta,
	cantidad,
}: {
	activo: boolean;
	onClick: () => void;
	etiqueta: string;
	cantidad: number;
}) {
	return (
		<Button
			size="sm"
			variant={activo ? "default" : "outline"}
			onClick={onClick}
			// Un estado sin alertas se atenúa en lugar de desaparecer: saber que está
			// vacío es información, y ocultarlo lo volvería invisible.
			className={cantidad === 0 && !activo ? "opacity-50" : undefined}
		>
			{etiqueta}
			<span
				className={`ml-1.5 tabular-nums ${activo ? "opacity-80" : "text-muted-foreground"}`}
			>
				{cantidad}
			</span>
		</Button>
	);
}
