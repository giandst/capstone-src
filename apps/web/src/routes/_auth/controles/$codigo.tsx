import { Button } from "@capstone-src/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";

import {
	BandaTag,
	EstadoTag,
	etiquetaDelito,
	FamiliaTag,
} from "@/components/mpd";
import { useRol } from "@/lib/rol";
import { queryClient, trpc } from "@/utils/trpc";

// La ficha es lo que lee quien audita (CAP-6), de modo que no lleva guarda de
// rol. Reevaluar sí escribe, y eso se oculta abajo.
export const Route = createFileRoute("/_auth/controles/$codigo")({
	component: RouteComponent,
});

function RouteComponent() {
	const { codigo } = Route.useParams();
	const { isEncargado } = useRol();
	const ficha = useQuery(trpc.mpd.controles.ficha.queryOptions({ codigo }));

	const reevaluar = useMutation(
		trpc.mpd.controles.reevaluar.mutationOptions({
			onSuccess: (data) => {
				toast.success(
					data.alertasCreadas > 0
						? `${data.alertasCreadas} alerta(s) nueva(s) sobre ${data.eventosEvaluados} compras`
						: "Sin alertas nuevas: todas las compras ya fueron evaluadas con esta versión",
				);
				queryClient.invalidateQueries();
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	if (ficha.isLoading) {
		return <p className="p-6 text-muted-foreground text-sm">Cargando…</p>;
	}
	if (!ficha.data) {
		return <p className="p-6 text-sm">Control no encontrado.</p>;
	}

	const { control, senales, alertasEmitidas } = ficha.data;
	const pesoTotal = senales.reduce((t, s) => t + s.peso, 0);

	return (
		<div className="mx-auto max-w-4xl space-y-6 p-6">
			<Link
				to="/controles"
				className="text-muted-foreground text-sm hover:underline"
			>
				← Volver a controles
			</Link>

			<header className="space-y-1">
				<h1 className="font-semibold text-2xl tracking-tight">
					{control.nombre}
				</h1>
				<p className="text-muted-foreground text-sm">
					{control.codigo} v{control.version} · {etiquetaDelito(control.delito)}{" "}
					· evento {control.tipoEvento}
				</p>
			</header>

			{/* The ficha is not a separate document: it is this definition, rendered for a human.
			    A second representation of a control anywhere would be a defect. */}
			<section className="space-y-4 rounded-lg border bg-card p-4 shadow-xs">
				<h2 className="font-medium text-[0.9375rem]">Definición</h2>

				{control.descripcion && (
					<p className="text-sm">{control.descripcion}</p>
				)}

				<dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
					<Fila
						etiqueta="Levanta alerta desde"
						valor={control.umbralAlerta.toFixed(2)}
					/>
					<Fila
						etiqueta="Bandas"
						valor={`media ≥ ${control.umbralMedia.toFixed(2)} · alta ≥ ${control.umbralAlta.toFixed(2)}`}
					/>
					<Fila etiqueta="Versión" valor={String(control.version)} />
					<Fila
						etiqueta="Estado"
						valor={control.activo ? "activo" : "inactivo"}
					/>
				</dl>

				<div className="space-y-2 border-t pt-3">
					<p className="font-medium text-xs uppercase tracking-wide">
						Señales compuestas
					</p>
					<ul className="space-y-2">
						{senales.map((s) => (
							<li
								key={s.codigo}
								className="flex flex-wrap items-start justify-between gap-2"
							>
								<div className="space-y-0.5">
									<div className="flex flex-wrap items-center gap-2">
										<span className="font-medium text-sm">
											{s.nombre ?? s.codigo}
										</span>
										<FamiliaTag familia={s.familia} />
									</div>
									{s.lee && (
										<p className="text-muted-foreground text-xs">
											lee: {s.lee}
										</p>
									)}
								</div>
								<div className="text-right text-xs tabular-nums">
									<div>peso {s.peso.toFixed(2)}</div>
									<div className="text-muted-foreground">
										{pesoTotal > 0
											? `${((s.peso / pesoTotal) * 100).toFixed(0)}% del score`
											: ""}
									</div>
								</div>
							</li>
						))}
					</ul>
				</div>

				{Object.keys(control.parametros ?? {}).length > 0 && (
					<div className="space-y-1 border-t pt-3">
						<p className="font-medium text-xs uppercase tracking-wide">
							Parámetros
						</p>
						<ul className="grid gap-x-6 text-muted-foreground text-xs sm:grid-cols-2">
							{Object.entries(control.parametros).map(([clave, valor]) => (
								<li key={clave} className="flex justify-between gap-2">
									<span>{clave}</span>
									<span className="tabular-nums">{valor}</span>
								</li>
							))}
						</ul>
					</div>
				)}
			</section>

			{isEncargado && (
				<section className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div>
							<h2 className="font-medium text-[0.9375rem]">Reevaluar</h2>
							<p className="text-muted-foreground text-sm">
								Aplica este control a las operaciones ya cargadas. No modifica
								alertas anteriores.
							</p>
						</div>
						<Button
							size="sm"
							disabled={reevaluar.isPending}
							onClick={() => reevaluar.mutate({ controlId: control.id })}
						>
							{reevaluar.isPending ? "Evaluando…" : "Reevaluar"}
						</Button>
					</div>
				</section>
			)}

			<section className="space-y-3">
				<h2 className="font-medium text-[0.9375rem]">
					Alertas emitidas por este control ({alertasEmitidas.length})
				</h2>
				{alertasEmitidas.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						{isEncargado
							? "Este control aún no ha levantado alertas. Usa Reevaluar para correrlo sobre las compras ya ingeridas."
							: "Este control aún no ha levantado alertas."}
					</p>
				) : (
					<ul className="divide-y rounded-lg border bg-card shadow-xs">
						{alertasEmitidas.map((a) => (
							<li
								key={a.id}
								className="flex items-center justify-between gap-3 p-3"
							>
								<div className="flex items-center gap-3">
									<span className="font-medium tabular-nums">
										{a.score.toFixed(2)}
									</span>
									<BandaTag banda={a.banda} />
									<EstadoTag estado={a.estado} />
								</div>
								<Link
									to="/alertas/$id"
									params={{ id: a.id }}
									className="text-sm hover:underline"
								>
									Ver alerta →
								</Link>
							</li>
						))}
					</ul>
				)}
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
