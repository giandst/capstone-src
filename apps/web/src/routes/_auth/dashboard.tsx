import { buttonVariants } from "@capstone-src/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import {
	BandaTag,
	COLOR_ESTADO,
	ESTADOS,
	EstadoTag,
	etiquetaEstado,
	formatearMonto,
	ROLES_ETIQUETA,
} from "@/components/mpd";
import { useRol } from "@/lib/rol";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/dashboard")({
	component: RouteComponent,
});

function RouteComponent() {
	const { session } = Route.useRouteContext();
	const { rol } = useRol();
	const alertas = useQuery(trpc.mpd.alertas.listar.queryOptions({}));
	const casos = useQuery(trpc.mpd.casos.listar.queryOptions());
	const controles = useQuery(trpc.mpd.controles.listar.queryOptions());

	const filas = alertas.data ?? [];
	const abiertas = filas.filter((a) => a.estado === "abierta");
	const enRevision = filas.filter((a) => a.estado === "en_revision");
	const cerradas = filas.filter(
		(a) => a.estado === "cerrada" || a.estado === "descartada",
	);
	const escaladas = filas.filter((a) => a.estado === "escalada");
	const altas = filas.filter((a) => a.banda === "alta");
	const expuesto = filas.reduce((t, a) => t + a.eventoMonto, 0);

	// Lo que el modelo deja sin atender: es la cifra que un auditor mira primero.
	// Las escaladas cuentan como pendientes aunque no las resuelva el encargado:
	// desde el punto de vista del modelo siguen sin resolución.
	const pendientes = abiertas.length + enRevision.length + escaladas.length;

	return (
		<div className="mx-auto max-w-5xl space-y-6 p-6">
			<header className="space-y-1">
				<h1 className="font-semibold text-2xl tracking-tight">Panel</h1>
				<p className="text-muted-foreground text-sm">
					{session.data?.user.name}
					{rol ? ` · ${ROLES_ETIQUETA[rol] ?? rol}` : ""}
				</p>
			</header>

			<section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				<Tarjeta
					etiqueta="Sin resolver"
					valor={pendientes}
					detalle={[
						plural(abiertas.length, "abierta", "abiertas"),
						`${enRevision.length} en revisión`,
						plural(escaladas.length, "escalada", "escaladas"),
					].join(" · ")}
					alerta={pendientes > 0}
				/>
				<Tarjeta
					etiqueta="Probabilidad alta"
					valor={altas.length}
					detalle="de todas las alertas emitidas"
				/>
				<Tarjeta
					a="/casos"
					etiqueta="Casos abiertos"
					valor={casos.data?.length ?? 0}
					detalle="escalados desde una alerta"
				/>
				<Tarjeta
					etiqueta="Controles activos"
					valor={controles.data?.filter((c) => c.activo).length ?? 0}
					detalle={`${controles.data?.length ?? 0} definidos`}
				/>
			</section>

			{/* items-start: sin esto la tarjeta corta se estira a la altura de la
			    larga y queda un bloque de blanco muerto debajo de su contenido. */}
			<section className="grid items-start gap-4 sm:grid-cols-2">
				<div className="space-y-4 rounded-lg border bg-card p-4 shadow-xs">
					<h2 className="font-medium text-[0.9375rem]">
						Distribución de las alertas
					</h2>

					<div className="space-y-2">
						<p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
							Por probabilidad
						</p>
						{(["alta", "media", "baja"] as const).map((banda) => (
							<Barra
								key={banda}
								etiqueta={`probabilidad ${banda}`}
								cantidad={filas.filter((a) => a.banda === banda).length}
								total={filas.length}
								color={
									banda === "alta"
										? "bg-red-500"
										: banda === "media"
											? "bg-amber-500"
											: "bg-slate-400"
								}
							/>
						))}
					</div>

					<div className="space-y-2 border-t pt-3">
						<p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
							Por estado
						</p>
						{ESTADOS.map((e) => (
							<Barra
								key={e}
								etiqueta={etiquetaEstado(e)}
								cantidad={filas.filter((a) => a.estado === e).length}
								total={filas.length}
								// La misma fuente que las píldoras: si divergen, el panel y la
								// cola dicen cosas distintas del mismo estado.
								color={COLOR_ESTADO[e].barra}
							/>
						))}
					</div>

					<dl className="space-y-1 border-t pt-3 text-sm">
						<Linea etiqueta="Alertas emitidas" valor={filas.length} />
						<Linea
							etiqueta="Resueltas con justificación"
							valor={cerradas.length}
						/>
						<Linea
							etiqueta="Monto de compras alertadas"
							valor={formatearMonto(expuesto)}
						/>
					</dl>
				</div>

				<div className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
					{escaladas.length > 0 && (
						<div className="space-y-2 rounded-md bg-orange-500/10 p-3">
							<div className="flex items-center justify-between gap-2">
								<span className="font-medium text-sm">
									{escaladas.length === 1
										? "1 alerta en el comité de ética"
										: `${escaladas.length} alertas en el comité de ética`}
								</span>
							</div>
							<ul className="space-y-1 text-sm">
								{escaladas.map((a) => (
									<li
										key={a.id}
										className="flex items-center justify-between gap-2"
									>
										<span className="tabular-nums">{a.score.toFixed(2)}</span>
										<span className="flex-1 truncate text-muted-foreground text-xs">
											{a.proveedorRazonSocial}
										</span>
										<Link
											to="/alertas/$id"
											params={{ id: a.id }}
											className="shrink-0 text-xs hover:underline"
										>
											Ver →
										</Link>
									</li>
								))}
							</ul>
						</div>
					)}

					<h2 className="font-medium text-[0.9375rem]">
						Prioridad de revisión
					</h2>
					{abiertas.length === 0 && enRevision.length === 0 ? (
						<p className="text-muted-foreground text-sm">
							Sin alertas pendientes. Carga un archivo de compras para
							generarlas.
						</p>
					) : (
						<ul className="space-y-2 text-sm">
							{[...abiertas, ...enRevision]
								.sort((a, b) => b.score - a.score)
								.slice(0, 4)
								.map((a) => (
									<li
										key={a.id}
										className="flex items-center justify-between gap-2"
									>
										<div className="flex items-center gap-2">
											<span className="font-medium tabular-nums">
												{a.score.toFixed(2)}
											</span>
											<BandaTag banda={a.banda} />
											<EstadoTag estado={a.estado} />
										</div>
										<Link
											to="/alertas/$id"
											params={{ id: a.id }}
											className="shrink-0 hover:underline"
										>
											Revisar →
										</Link>
									</li>
								))}
						</ul>
					)}
					<Link
						to="/alertas"
						className={buttonVariants({ size: "sm", variant: "outline" })}
					>
						Ver la cola completa
					</Link>
				</div>
			</section>
		</div>
	);
}

/** Concordancia de número: «1 escaladas» se lee como un error del producto. */
function plural(n: number, singular: string, plural_: string) {
	return `${n} ${n === 1 ? singular : plural_}`;
}

function Tarjeta({
	etiqueta,
	valor,
	detalle,
	alerta,
	a,
}: {
	etiqueta: string;
	valor: number;
	detalle: string;
	alerta?: boolean;
	/** Destino, cuando la cifra tiene una pantalla detrás. */
	a?: "/casos";
}) {
	const contenido = (
		<>
			<div className="text-muted-foreground text-xs">{etiqueta}</div>
			<div
				className={`font-semibold text-3xl tabular-nums tracking-tight ${
					alerta ? "text-amber-700 dark:text-amber-400" : ""
				}`}
			>
				{valor}
			</div>
			<div className="text-muted-foreground text-xs">{detalle}</div>
		</>
	);

	// Una cifra que tiene pantalla detrás se abre desde la cifra. Dejarla muerta
	// obliga a buscar en el nav lo que ya se está mirando.
	if (a) {
		return (
			<Link
				to={a}
				className="rounded-lg border bg-card p-4 shadow-xs transition-colors hover:border-foreground/30 hover:bg-muted/40"
			>
				{contenido}
			</Link>
		);
	}

	return (
		<div className="rounded-lg border bg-card p-4 shadow-xs">{contenido}</div>
	);
}

function Barra({
	etiqueta,
	cantidad,
	total,
	color,
}: {
	etiqueta: string;
	cantidad: number;
	total: number;
	color: string;
}) {
	const porcentaje = total > 0 ? (cantidad / total) * 100 : 0;
	return (
		<div className="space-y-1">
			<div className="flex items-baseline justify-between gap-2 text-xs">
				<span className={cantidad === 0 ? "text-muted-foreground" : ""}>
					{etiqueta}
				</span>
				<span className="tabular-nums">{cantidad}</span>
			</div>
			<div className="h-1.5 overflow-hidden rounded-full bg-muted">
				<div
					className={`h-full rounded-full ${color}`}
					style={{ width: `${porcentaje}%` }}
				/>
			</div>
		</div>
	);
}

function Linea({
	etiqueta,
	valor,
}: {
	etiqueta: string;
	valor: string | number;
}) {
	return (
		<div className="flex justify-between gap-4">
			<dt className="text-muted-foreground">{etiqueta}</dt>
			<dd className="tabular-nums">{valor}</dd>
		</div>
	);
}
