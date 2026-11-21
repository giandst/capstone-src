import { Button } from "@capstone-src/ui/components/button";
import { Label } from "@capstone-src/ui/components/label";
import { Textarea } from "@capstone-src/ui/components/textarea";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import {
	BandaTag,
	EstadoTag,
	FamiliaTag,
	formatearFecha,
	formatearMonto,
} from "@/components/mpd";
import { useRol } from "@/lib/rol";
import { queryClient, trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/alertas/$id")({
	component: RouteComponent,
});

function RouteComponent() {
	const { id } = Route.useParams();
	const detalle = useQuery(trpc.mpd.alertas.detalle.queryOptions({ id }));
	const ficha = useQuery({
		...trpc.mpd.controles.ficha.queryOptions({
			codigo: detalle.data?.alerta.controlCodigo ?? "",
		}),
		enabled: Boolean(detalle.data?.alerta.controlCodigo),
	});

	const { isAuditor, isComite, isEncargado } = useRol();
	const [justificacion, setJustificacion] = useState("");
	const [resumen, setResumen] = useState("");

	const revisar = useMutation(
		trpc.mpd.alertas.revisar.mutationOptions({
			onSuccess: (data) => {
				toast.success(`Alerta ${data.estado.replace("_", " ")}`);
				setJustificacion("");
				queryClient.invalidateQueries();
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	const crearCaso = useMutation(
		trpc.mpd.casos.crear.mutationOptions({
			onSuccess: () => {
				toast.success("Caso abierto");
				setResumen("");
				queryClient.invalidateQueries();
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	if (detalle.isLoading) {
		return <p className="p-6 text-muted-foreground text-sm">Cargando…</p>;
	}
	if (!detalle.data) {
		return <p className="p-6 text-sm">Alerta no encontrada.</p>;
	}

	const {
		alerta,
		evento,
		enriquecimientoAlMomento: enriquecimiento,
		solicitante,
		breakdown,
		revisiones,
		casos,
	} = detalle.data;
	const cerrada = alerta.estado === "cerrada" || alerta.estado === "descartada";
	const escalada = alerta.estado === "escalada";
	// An escalated alerta left the encargado's reach deliberately: from that point
	// the comité de ética resolves it.
	const canDecide = escalada ? isComite : isEncargado;

	return (
		<div className="mx-auto max-w-5xl space-y-6 p-6">
			<Link
				to="/alertas"
				className="text-muted-foreground text-sm hover:underline"
			>
				← Volver a la cola
			</Link>

			<header className="flex flex-wrap items-start justify-between gap-4">
				<div className="space-y-1">
					<h1 className="font-semibold text-2xl">{alerta.controlNombre}</h1>
					<p className="text-muted-foreground text-sm">
						{alerta.delito.replace(/_/g, " ")} · {alerta.controlCodigo} v
						{alerta.controlVersion}
					</p>
				</div>
				<div className="flex items-center gap-3">
					<div className="text-right">
						<div className="font-semibold text-3xl tabular-nums">
							{alerta.score.toFixed(2)}
						</div>
						<BandaTag banda={alerta.banda} />
					</div>
					<EstadoTag estado={alerta.estado} />
				</div>
			</header>

			{/* The explanation is the beat that lands: not that it detected, but why. */}
			<section className="space-y-3">
				<div>
					<h2 className="font-medium">Por qué se levantó esta alerta</h2>
					<p className="text-muted-foreground text-sm">
						Desglose almacenado al momento de la evaluación. No se recalcula al
						leer: el auditor pregunta por la decisión tal como se tomó.
					</p>
				</div>

				<div className="overflow-x-auto rounded-lg border">
					<table className="w-full text-sm">
						<thead className="border-b bg-muted/40 text-left">
							<tr>
								<th className="p-3 font-medium">Señal</th>
								<th className="p-3 font-medium">Observación</th>
								<th className="p-3 text-right font-medium">Peso</th>
								<th className="p-3 text-right font-medium">Aporte</th>
							</tr>
						</thead>
						<tbody className="divide-y">
							{breakdown.map((c) => (
								<tr
									key={c.senalCodigo}
									className={c.disparo ? "" : "text-muted-foreground"}
								>
									<td className="p-3">
										<div className="flex items-center gap-2">
											<span aria-hidden>{c.disparo ? "●" : "○"}</span>
											<span className="font-medium">
												{c.senalNombre ?? c.senalCodigo}
											</span>
											<FamiliaTag familia={c.senalFamilia} />
										</div>
										{c.senalLee && (
											<div className="mt-0.5 pl-6 text-muted-foreground text-xs">
												lee: {c.senalLee}
											</div>
										)}
									</td>
									<td className="p-3">{c.detalle}</td>
									<td className="p-3 text-right tabular-nums">
										{c.peso.toFixed(2)}
									</td>
									<td className="p-3 text-right font-medium tabular-nums">
										{c.contribucion > 0 ? `+${c.contribucion.toFixed(2)}` : "—"}
									</td>
								</tr>
							))}
						</tbody>
						<tfoot className="border-t bg-muted/20">
							<tr>
								<td colSpan={3} className="p-3 text-right font-medium">
									Score
								</td>
								<td className="p-3 text-right font-semibold tabular-nums">
									{alerta.score.toFixed(2)}
								</td>
							</tr>
						</tfoot>
					</table>
				</div>
			</section>

			<div className="grid gap-6 lg:grid-cols-2">
				<section className="space-y-3">
					<h2 className="font-medium">La compra</h2>
					{evento ? (
						<dl className="space-y-2 rounded-lg border p-4 text-sm">
							<Fila etiqueta="Monto" valor={formatearMonto(evento.monto)} />
							<Fila etiqueta="Fecha" valor={formatearFecha(evento.fecha)} />
							<Fila
								etiqueta="Oferentes"
								valor={String(
									(evento.datos as Record<string, unknown>)?.n_oferentes ?? "—",
								)}
							/>
							<Fila
								etiqueta="Proveedor"
								valor={enriquecimiento.razonSocial ?? "—"}
							/>
							<Fila
								etiqueta="RUT proveedor"
								valor={evento.proveedorRut ?? "—"}
							/>
							<Fila
								etiqueta="Constitución"
								valor={formatearFecha(enriquecimiento.fechaConstitucion)}
							/>
							<Fila
								etiqueta="PEP"
								valor={
									enriquecimiento.flagPep === null
										? "sin dato"
										: enriquecimiento.flagPep
											? "Sí"
											: "No"
								}
							/>
							<Fila
								etiqueta="Causas judiciales"
								valor={
									enriquecimiento.causasJudiciales === null
										? "sin dato"
										: String(enriquecimiento.causasJudiciales)
								}
							/>
							<Fila
								etiqueta="Solicitante"
								valor={
									solicitante
										? `${solicitante.nombres} ${solicitante.apellidoPaterno} ${solicitante.apellidoMaterno ?? ""}`.trim()
										: "—"
								}
							/>
							<p className="border-t pt-2 text-muted-foreground text-xs">
								{enriquecimiento.desdeFilaOriginal
									? "Estos valores son los del archivo tal como se recibió, no los que la fuente diría hoy. El auditor pregunta qué se sabía el día de la operación."
									: "El archivo no trajo columnas de enriquecimiento para esta operación."}
							</p>
						</dl>
					) : (
						<p className="text-muted-foreground text-sm">
							Sin evento asociado.
						</p>
					)}
				</section>

				{/* Same declarative definition the engine executed, rendered for a human. */}
				<section className="space-y-3">
					<h2 className="font-medium">Ficha del control</h2>
					{ficha.data ? (
						<div className="space-y-3 rounded-lg border p-4 text-sm">
							<p className="text-muted-foreground">
								{ficha.data.control.descripcion}
							</p>
							<dl className="space-y-2">
								<Fila
									etiqueta="Delito"
									valor={ficha.data.control.delito.replace(/_/g, " ")}
								/>
								<Fila
									etiqueta="Evento observado"
									valor={ficha.data.control.tipoEvento}
								/>
								<Fila
									etiqueta="Umbral de alerta"
									valor={ficha.data.control.umbralAlerta.toFixed(2)}
								/>
								<Fila
									etiqueta="Bandas"
									valor={`media ≥ ${ficha.data.control.umbralMedia.toFixed(2)} · alta ≥ ${ficha.data.control.umbralAlta.toFixed(2)}`}
								/>
								<Fila
									etiqueta="Versión"
									valor={String(ficha.data.control.version)}
								/>
							</dl>

							<div className="space-y-1 border-t pt-3">
								<p className="font-medium text-xs uppercase tracking-wide">
									Señales compuestas
								</p>
								<ul className="space-y-1">
									{ficha.data.senales.map((s) => (
										<li key={s.codigo} className="flex justify-between gap-2">
											<span>{s.nombre ?? s.codigo}</span>
											<span className="text-muted-foreground tabular-nums">
												{s.peso.toFixed(2)}
											</span>
										</li>
									))}
								</ul>
							</div>

							{Object.keys(ficha.data.control.parametros ?? {}).length > 0 && (
								<div className="space-y-1 border-t pt-3">
									<p className="font-medium text-xs uppercase tracking-wide">
										Parámetros
									</p>
									<ul className="space-y-1 text-muted-foreground text-xs">
										{Object.entries(ficha.data.control.parametros).map(
											([clave, valor]) => (
												<li key={clave} className="flex justify-between gap-2">
													<span>{clave}</span>
													<span className="tabular-nums">{valor}</span>
												</li>
											),
										)}
									</ul>
								</div>
							)}
						</div>
					) : (
						<p className="text-muted-foreground text-sm">Cargando ficha…</p>
					)}
				</section>
			</div>

			{/* Flujo del encargado. A human always decides. */}
			<section className="space-y-4">
				<div>
					<h2 className="font-medium">Decisión</h2>
					<p className="text-muted-foreground text-sm">
						Descartar, escalar y cerrar exigen una justificación escrita. El
						registro es append-only: queda lo que se decidió y quién lo decidió.
					</p>
				</div>

				{isAuditor && (
					<div className="rounded-lg border border-dashed p-4">
						<p className="text-muted-foreground text-sm">
							Sesión de auditoría: acceso de sólo lectura. El evaluador del
							modelo no altera lo que evalúa, de modo que su revisión es
							independiente.
						</p>
					</div>
				)}

				{!cerrada && canDecide && (
					<div className="space-y-4 rounded-lg border p-4">
						{alerta.estado === "abierta" && (
							<Button
								size="sm"
								variant="outline"
								disabled={revisar.isPending}
								onClick={() =>
									revisar.mutate({ alertaId: id, accion: "revisar" })
								}
							>
								Tomar en revisión
							</Button>
						)}

						<div className="space-y-2">
							<Label htmlFor="justificacion">Justificación</Label>
							<Textarea
								id="justificacion"
								rows={3}
								placeholder="Por qué se descarta, escala o cierra esta alerta."
								value={justificacion}
								onChange={(e) => setJustificacion(e.target.value)}
							/>
							<div className="flex flex-wrap gap-2">
								<Button
									size="sm"
									variant="outline"
									disabled={!justificacion.trim() || revisar.isPending}
									onClick={() =>
										revisar.mutate({
											alertaId: id,
											accion: "descartar",
											justificacion,
										})
									}
								>
									Descartar
								</Button>
								<Button
									size="sm"
									variant="outline"
									disabled={!justificacion.trim() || revisar.isPending}
									onClick={() =>
										revisar.mutate({
											alertaId: id,
											accion: "escalar",
											justificacion,
										})
									}
								>
									Escalar
								</Button>
								<Button
									size="sm"
									disabled={!justificacion.trim() || revisar.isPending}
									onClick={() =>
										revisar.mutate({
											alertaId: id,
											accion: "cerrar",
											justificacion,
										})
									}
								>
									Cerrar con justificación
								</Button>
							</div>
						</div>

						<div className="space-y-2 border-t pt-4">
							<Label htmlFor="resumen">Abrir caso</Label>
							<Textarea
								id="resumen"
								rows={2}
								placeholder="Resumen del caso que se abre a partir de esta alerta."
								value={resumen}
								onChange={(e) => setResumen(e.target.value)}
							/>
							<Button
								size="sm"
								variant="outline"
								disabled={!resumen.trim() || crearCaso.isPending}
								onClick={() => crearCaso.mutate({ alertaId: id, resumen })}
							>
								Abrir caso
							</Button>
						</div>
					</div>
				)}

				{!cerrada && !canDecide && !isAuditor && (
					<div className="rounded-lg border border-dashed p-4">
						<p className="text-sm">
							{escalada
								? "Esta alerta fue escalada: la resuelve el comité de ética. La separación existe para el caso en que el encargado de cumplimiento no puede decidir de forma independiente."
								: "Esta alerta la trabaja el encargado de cumplimiento. El comité de ética interviene sobre las alertas escaladas."}
						</p>
					</div>
				)}

				{casos.length > 0 && (
					<div className="space-y-2">
						<p className="font-medium text-sm">Casos abiertos</p>
						<ul className="space-y-2 text-sm">
							{casos.map((c) => (
								<li key={c.id} className="rounded-lg border p-3">
									<div className="text-muted-foreground text-xs">
										{c.delito.replace(/_/g, " ")} ·{" "}
										{new Date(c.createdAt).toLocaleString("es-CL")}
									</div>
									<div>{c.resumen}</div>
								</li>
							))}
						</ul>
					</div>
				)}

				<div className="space-y-2">
					<p className="font-medium text-sm">Historial de revisión</p>
					{revisiones.length === 0 ? (
						<p className="text-muted-foreground text-sm">
							Sin revisiones registradas.
						</p>
					) : (
						<ol className="space-y-2 text-sm">
							{revisiones.map((r) => (
								<li key={r.id} className="rounded-lg border p-3">
									<div className="flex flex-wrap items-center justify-between gap-2">
										<span className="font-medium">{r.accion}</span>
										<span className="text-muted-foreground text-xs">
											{new Date(r.createdAt).toLocaleString("es-CL")}
										</span>
									</div>
									{r.justificacion && <p className="mt-1">{r.justificacion}</p>}
								</li>
							))}
						</ol>
					)}
				</div>
			</section>
		</div>
	);
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
	return (
		<div className="flex justify-between gap-4">
			<dt className="text-muted-foreground">{etiqueta}</dt>
			<dd className="text-right">{valor}</dd>
		</div>
	);
}
