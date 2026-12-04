import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { BandaTag, EstadoTag, etiquetaDelito } from "@/components/mpd";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/efectividad")({
	component: RouteComponent,
});

function porcentaje(v: number | null): string {
	return v === null ? "—" : `${Math.round(v * 100)}%`;
}

function RouteComponent() {
	const datos = useQuery(trpc.mpd.efectividad.queryOptions());

	if (datos.isLoading) {
		return <p className="p-6 text-muted-foreground text-sm">Cargando…</p>;
	}
	if (!datos.data) {
		return <p className="p-6 text-sm">Sin datos.</p>;
	}

	const {
		resumen,
		porActor,
		alertasEnvejecidas,
		controlesSinRevisar,
		senalesQueNuncaDisparan,
		justificacionesRepetidas,
	} = datos.data;

	return (
		<div className="mx-auto max-w-5xl space-y-6 p-6">
			<header className="space-y-1">
				<h1 className="font-semibold text-2xl tracking-tight">
					Efectividad del modelo
				</h1>
				<p className="text-muted-foreground text-sm">
					Seguimiento de la operación del modelo: qué se resolvió, en cuánto
					tiempo y con qué criterio.
				</p>
			</header>

			<section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				<Tarjeta etiqueta="Alertas emitidas" valor={resumen.alertasTotales} />
				<Tarjeta
					etiqueta="Sin resolver"
					valor={resumen.sinResolver}
					alerta={resumen.sinResolver > 0}
				/>
				<Tarjeta
					etiqueta="Tasa de resolución"
					valor={porcentaje(resumen.tasaResolucion)}
				/>
				<Tarjeta
					etiqueta="Alerta más antigua"
					valor={
						resumen.antiguedadMaximaDias === null
							? "—"
							: `${resumen.antiguedadMaximaDias} d`
					}
					alerta={(resumen.antiguedadMaximaDias ?? 0) > 30}
				/>
			</section>

			<Seccion
				titulo="Quién resuelve, y cómo"
				nota="Distribución de las resoluciones por responsable."
			>
				{porActor.length === 0 ? (
					<Vacio>Nadie ha resuelto alertas todavía.</Vacio>
				) : (
					<Tabla
						cabeceras={[
							"Persona",
							"Descartadas",
							"Cerradas",
							"Escaladas",
							"Tasa de descarte",
						]}
					>
						{porActor.map((a) => (
							<tr key={a.actorId}>
								<td className="p-3">{a.nombre}</td>
								<td className="p-3 tabular-nums">{a.descartadas}</td>
								<td className="p-3 tabular-nums">{a.cerradas}</td>
								<td className="p-3 tabular-nums">{a.escaladas}</td>
								<td
									className={`p-3 tabular-nums ${
										(a.tasaDescarte ?? 0) > 0.7
											? "font-medium text-amber-700 dark:text-amber-400"
											: ""
									}`}
								>
									{porcentaje(a.tasaDescarte)}
								</td>
							</tr>
						))}
					</Tabla>
				)}
			</Seccion>

			<Seccion
				titulo="Alertas envejecidas"
				nota="Pendientes ordenadas por tiempo sin resolución."
			>
				{alertasEnvejecidas.length === 0 ? (
					<Vacio>No hay alertas pendientes.</Vacio>
				) : (
					<ul className="divide-y rounded-lg border bg-card shadow-xs">
						{alertasEnvejecidas.map((a) => (
							<li
								key={a.id}
								className="flex items-center justify-between gap-3 p-3"
							>
								<div className="flex flex-wrap items-center gap-2">
									<span className="font-medium tabular-nums">
										{a.score.toFixed(2)}
									</span>
									<BandaTag banda={a.banda} />
									<EstadoTag estado={a.estado} />
									<span className="text-muted-foreground text-xs">
										{a.diasAbierta} día(s) abierta
									</span>
								</div>
								<Link
									to="/alertas/$id"
									params={{ id: a.id }}
									className="shrink-0 text-sm hover:underline"
								>
									Revisar →
								</Link>
							</li>
						))}
					</ul>
				)}
			</Seccion>

			<Seccion
				titulo="Controles que emiten y nadie resuelve"
				nota="Controles con alertas pendientes de revisión."
			>
				{controlesSinRevisar.length === 0 ? (
					<Vacio>
						Todos los controles activos tienen sus alertas resueltas.
					</Vacio>
				) : (
					<Tabla cabeceras={["Control", "Delito", "Emitidas", "Sin resolver"]}>
						{controlesSinRevisar.map((c) => (
							<tr key={c.codigo}>
								<td className="p-3">
									<div>{c.nombre}</div>
									<div className="text-muted-foreground text-xs">
										{c.codigo}
									</div>
								</td>
								<td className="p-3 text-muted-foreground text-xs">
									{etiquetaDelito(c.delito)}
								</td>
								<td className="p-3 tabular-nums">{c.alertasEmitidas}</td>
								<td className="p-3 font-medium tabular-nums">
									{c.alertasSinResolver}
								</td>
							</tr>
						))}
					</Tabla>
				)}
			</Seccion>

			<div className="grid gap-4 sm:grid-cols-2">
				<Seccion
					titulo="Señales que nunca disparan"
					nota="Señales compuestas que no han disparado en ninguna alerta."
				>
					{senalesQueNuncaDisparan.length === 0 ? (
						<Vacio>
							Todas las señales compuestas han disparado al menos una vez.
						</Vacio>
					) : (
						<ul className="space-y-1 text-sm">
							{senalesQueNuncaDisparan.map((s) => (
								<li key={s.codigo} className="flex justify-between gap-2">
									<span>{s.codigo}</span>
									<span className="text-muted-foreground text-xs">
										en {s.controles} control(es)
									</span>
								</li>
							))}
						</ul>
					)}
				</Seccion>

				<Seccion
					titulo="Justificaciones repetidas"
					nota="Mismo texto de justificación usado en más de un cierre."
				>
					{justificacionesRepetidas.length === 0 ? (
						<Vacio>Sin justificaciones repetidas.</Vacio>
					) : (
						<ul className="space-y-2 text-sm">
							{justificacionesRepetidas.map((j) => (
								<li
									key={`${j.actorId}-${j.texto}`}
									className="rounded-lg border bg-card p-3 shadow-xs"
								>
									<div className="flex justify-between gap-2">
										<span className="font-medium text-[0.9375rem]">
											{j.nombre}
										</span>
										<span className="text-amber-700 text-xs dark:text-amber-400">
											{j.veces} veces
										</span>
									</div>
									<p className="mt-1 text-muted-foreground text-xs">
										«{j.texto.slice(0, 160)}»
									</p>
								</li>
							))}
						</ul>
					)}
				</Seccion>
			</div>
		</div>
	);
}

function Tarjeta({
	etiqueta,
	valor,
	alerta,
}: {
	etiqueta: string;
	valor: string | number;
	alerta?: boolean;
}) {
	return (
		<div className="rounded-lg border bg-card p-4 shadow-xs">
			<div className="text-muted-foreground text-xs">{etiqueta}</div>
			<div
				className={`font-semibold text-3xl tabular-nums tracking-tight ${
					alerta ? "text-amber-700 dark:text-amber-400" : ""
				}`}
			>
				{valor}
			</div>
		</div>
	);
}

function Seccion({
	titulo,
	nota,
	children,
}: {
	titulo: string;
	nota: string;
	children: React.ReactNode;
}) {
	return (
		<section className="space-y-3">
			<div>
				<h2 className="font-medium text-[0.9375rem]">{titulo}</h2>
				<p className="text-muted-foreground text-sm">{nota}</p>
			</div>
			{children}
		</section>
	);
}

function Tabla({
	cabeceras,
	children,
}: {
	cabeceras: string[];
	children: React.ReactNode;
}) {
	return (
		<div className="overflow-x-auto rounded-lg border bg-card shadow-xs">
			<table className="w-full text-sm">
				<thead className="border-b bg-muted/40 text-left">
					<tr>
						{cabeceras.map((c) => (
							<th key={c} className="p-3 font-medium">
								{c}
							</th>
						))}
					</tr>
				</thead>
				<tbody className="divide-y">{children}</tbody>
			</table>
		</div>
	);
}

function Vacio({ children }: { children: React.ReactNode }) {
	return (
		<p className="rounded-lg border border-dashed p-4 text-muted-foreground text-sm">
			{children}
		</p>
	);
}
