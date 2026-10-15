import { Button, buttonVariants } from "@capstone-src/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import { BandaTag, ESTADOS, EstadoTag, formatearMonto } from "@/components/mpd";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/alertas/")({
	component: RouteComponent,
});

type Estado = (typeof ESTADOS)[number];

function RouteComponent() {
	const [estado, setEstado] = useState<Estado | undefined>("abierta");
	const alertas = useQuery(trpc.mpd.alertas.listar.queryOptions({ estado }));

	return (
		<div className="mx-auto max-w-5xl space-y-6 p-6">
			<header className="space-y-1">
				<h1 className="font-semibold text-2xl">Cola de alertas</h1>
				<p className="text-muted-foreground text-sm">
					Ordenadas por score descendente. Toda decisión la toma una persona: el
					sistema prioriza la revisión, no determina nada.
				</p>
			</header>

			<div className="flex flex-wrap gap-2">
				<Button
					size="sm"
					variant={estado === undefined ? "default" : "outline"}
					onClick={() => setEstado(undefined)}
				>
					Todas
				</Button>
				{ESTADOS.map((e) => (
					<Button
						key={e}
						size="sm"
						variant={estado === e ? "default" : "outline"}
						onClick={() => setEstado(e)}
					>
						{e.replace("_", " ")}
					</Button>
				))}
			</div>

			{alertas.isLoading && (
				<p className="text-muted-foreground text-sm">Cargando…</p>
			)}

			{alertas.data?.length === 0 && (
				<div className="rounded-lg border border-dashed p-8 text-center">
					<p className="text-muted-foreground text-sm">
						Sin alertas en este estado. Ingresa un CSV de compras para
						generarlas.
					</p>
					<Link
						to="/ingesta"
						className={buttonVariants({ size: "sm", className: "mt-3" })}
					>
						Ir a ingesta
					</Link>
				</div>
			)}

			{alertas.data && alertas.data.length > 0 && (
				<div className="overflow-x-auto rounded-lg border">
					<table className="w-full text-sm">
						<thead className="border-b bg-muted/40 text-left">
							<tr>
								<th className="p-3 font-medium">Score</th>
								<th className="p-3 font-medium">Proveedor</th>
								<th className="p-3 font-medium">Compra</th>
								<th className="p-3 font-medium">Control</th>
								<th className="p-3 font-medium">Estado</th>
								<th className="p-3" />
							</tr>
						</thead>
						<tbody className="divide-y">
							{alertas.data.map((a) => (
								<tr key={a.id} className="hover:bg-muted/30">
									<td className="p-3">
										<div className="flex items-center gap-2">
											<span className="font-medium tabular-nums">
												{a.score.toFixed(2)}
											</span>
											<BandaTag banda={a.banda} />
										</div>
									</td>
									<td className="p-3">
										<div>{a.proveedorRazonSocial ?? "—"}</div>
										<div className="text-muted-foreground text-xs">
											{a.proveedorRut}
										</div>
									</td>
									<td className="p-3">
										<div className="tabular-nums">
											{formatearMonto(a.eventoMonto)}
										</div>
										<div className="text-muted-foreground text-xs">
											{new Date(a.eventoFecha).toLocaleDateString("es-CL")}
										</div>
									</td>
									<td className="p-3">
										<div>{a.controlNombre}</div>
										<div className="text-muted-foreground text-xs">
											{a.controlCodigo}
										</div>
									</td>
									<td className="p-3">
										<EstadoTag estado={a.estado} />
									</td>
									<td className="p-3 text-right">
										<Link
											to="/alertas/$id"
											params={{ id: a.id }}
											className={buttonVariants({
												size: "sm",
												variant: "outline",
											})}
										>
											Revisar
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
