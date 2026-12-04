import { Button } from "@capstone-src/ui/components/button";
import { Checkbox } from "@capstone-src/ui/components/checkbox";
import { Input } from "@capstone-src/ui/components/input";
import { Label } from "@capstone-src/ui/components/label";
import { Textarea } from "@capstone-src/ui/components/textarea";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { FamiliaTag } from "@/components/mpd";
import { exigirRol } from "@/lib/guarda";
import { queryClient, trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/controles/nuevo")({
	component: RouteComponent,
	beforeLoad: () => exigirRol("encargado"),
});

const DELITOS = [
	{
		valor: "corrupcion_entre_particulares",
		etiqueta: "Corrupción entre particulares",
	},
	{ valor: "lavado_de_activos", etiqueta: "Lavado de activos" },
] as const;

/** Numeric parameters the detectors read. Shown with the defaults the derivation used. */
const PARAMETROS = [
	{
		clave: "umbralAprobacion",
		etiqueta: "Umbral de aprobación (CLP)",
		defecto: 5_000_000,
	},
	{
		clave: "minimoOferentes",
		etiqueta: "Mínimo de oferentes esperado",
		defecto: 2,
	},
	{
		clave: "maximoDiasConstitucion",
		etiqueta: "Días máx. desde constitución",
		defecto: 90,
	},
	{ clave: "ventanaDias", etiqueta: "Ventana móvil (días)", defecto: 30 },
	{
		clave: "proporcionMinima",
		etiqueta: "Proporción mín. del umbral",
		defecto: 0.8,
	},
	{
		clave: "minimoCompras",
		etiqueta: "Mínimo de compras en la ventana",
		defecto: 3,
	},
] as const;

function RouteComponent() {
	const navigate = useNavigate();
	const catalogo = useQuery(trpc.mpd.controles.catalogoSenales.queryOptions());

	const [codigo, setCodigo] = useState("");
	const [nombre, setNombre] = useState("");
	const [descripcion, setDescripcion] = useState("");
	const [delito, setDelito] = useState<string>("corrupcion_entre_particulares");
	const [umbralAlerta, setUmbralAlerta] = useState(0.5);
	const [umbralMedia, setUmbralMedia] = useState(0.4);
	const [umbralAlta, setUmbralAlta] = useState(0.7);
	const [pesos, setPesos] = useState<Record<string, number>>({});
	const [parametros, setParametros] = useState<Record<string, number>>(
		Object.fromEntries(PARAMETROS.map((p) => [p.clave, p.defecto])),
	);

	const seleccionadas = Object.entries(pesos).filter(([, peso]) => peso > 0);
	const pesoTotal = seleccionadas.reduce((t, [, peso]) => t + peso, 0);

	const crear = useMutation(
		trpc.mpd.controles.crear.mutationOptions({
			onSuccess: (data) => {
				toast.success(`Control "${data.codigo}" creado`);
				queryClient.invalidateQueries();
				navigate({ to: "/controles/$codigo", params: { codigo: data.codigo } });
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	function alternar(codigoSenal: string, activa: boolean) {
		setPesos((previo) => {
			const siguiente = { ...previo };
			if (activa) {
				// Default to an even split across whatever is selected, so the form starts valid.
				const n = Object.keys(siguiente).length + 1;
				siguiente[codigoSenal] = Number((1 / n).toFixed(2));
			} else {
				delete siguiente[codigoSenal];
			}
			return siguiente;
		});
	}

	function enviar(e: React.FormEvent) {
		e.preventDefault();
		crear.mutate({
			codigo,
			nombre,
			descripcion: descripcion || undefined,
			delito: delito as "corrupcion_entre_particulares" | "lavado_de_activos",
			tipoEvento: "compra",
			umbralAlerta,
			umbralMedia,
			umbralAlta,
			parametros,
			senales: seleccionadas.map(([codigoSenal, peso]) => ({
				codigo: codigoSenal,
				peso,
			})),
		});
	}

	const umbralesInvalidos = umbralMedia > umbralAlta;
	const puedeGuardar =
		codigo.length >= 3 &&
		nombre.length >= 3 &&
		seleccionadas.length > 0 &&
		!umbralesInvalidos;

	return (
		<div className="mx-auto max-w-3xl space-y-6 p-6">
			<header className="space-y-1">
				<h1 className="font-semibold text-2xl tracking-tight">Nuevo control</h1>
				<p className="text-muted-foreground text-sm">
					Define qué observa el control, con qué señales y desde qué puntaje
					levanta alerta.
				</p>
			</header>

			<form onSubmit={enviar} className="space-y-6">
				<section className="space-y-4 rounded-lg border bg-card p-4 shadow-xs">
					<h2 className="font-medium text-[0.9375rem]">Identidad</h2>
					<div className="grid gap-4 sm:grid-cols-2">
						<div className="space-y-2">
							<Label htmlFor="codigo">Código</Label>
							<Input
								id="codigo"
								value={codigo}
								onChange={(e) => setCodigo(e.target.value)}
								placeholder="frac-compras-01"
							/>
							<p className="text-muted-foreground text-xs">
								Minúsculas, números y guiones.
							</p>
						</div>
						<div className="space-y-2">
							<Label htmlFor="delito">Delito</Label>
							<select
								id="delito"
								value={delito}
								onChange={(e) => setDelito(e.target.value)}
								className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
							>
								{DELITOS.map((d) => (
									<option key={d.valor} value={d.valor}>
										{d.etiqueta}
									</option>
								))}
							</select>
						</div>
					</div>
					<div className="space-y-2">
						<Label htmlFor="nombre">Nombre</Label>
						<Input
							id="nombre"
							value={nombre}
							onChange={(e) => setNombre(e.target.value)}
							placeholder="Fraccionamiento para eludir aprobación"
						/>
					</div>
					<div className="space-y-2">
						<Label htmlFor="descripcion">Descripción</Label>
						<Textarea
							id="descripcion"
							rows={2}
							value={descripcion}
							onChange={(e) => setDescripcion(e.target.value)}
							placeholder="Qué conducta busca y por qué. Se muestra en la ficha del control."
						/>
					</div>
					<p className="text-muted-foreground text-xs">
						Evento observado: <strong>compra</strong>. Los tipos pago y
						transferencia requieren ingesta propia y están fuera del alcance de
						esta iteración.
					</p>
				</section>

				<section className="space-y-4 rounded-lg border bg-card p-4 shadow-xs">
					<div>
						<h2 className="font-medium text-[0.9375rem]">Señales compuestas</h2>
						<p className="text-muted-foreground text-sm">
							El puntaje se normaliza por el peso total: importa la proporción
							entre pesos, no su suma.
						</p>
					</div>

					{catalogo.data?.map((s) => {
						const activa = (pesos[s.codigo] ?? 0) > 0;
						return (
							<div
								key={s.codigo}
								className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0"
							>
								<div className="flex items-start gap-3">
									<Checkbox
										id={s.codigo}
										checked={activa}
										onCheckedChange={(v) => alternar(s.codigo, v === true)}
									/>
									<div className="flex-1 space-y-1">
										<div className="flex flex-wrap items-center gap-2">
											<Label
												htmlFor={s.codigo}
												className="font-medium text-[0.9375rem]"
											>
												{s.nombre}
											</Label>
											<FamiliaTag familia={s.familia} />
										</div>
										<p className="text-muted-foreground text-xs">
											{s.descripcion}
										</p>
										<p className="text-muted-foreground text-xs">
											lee: {s.lee}
										</p>
									</div>
									{activa && (
										<div className="w-28 space-y-1">
											<Label htmlFor={`peso-${s.codigo}`} className="text-xs">
												Peso
											</Label>
											<Input
												id={`peso-${s.codigo}`}
												type="number"
												step="0.05"
												min="0.01"
												max="1"
												value={pesos[s.codigo]}
												onChange={(e) =>
													setPesos((p) => ({
														...p,
														[s.codigo]: Number(e.target.value),
													}))
												}
											/>
										</div>
									)}
								</div>
								{activa && pesoTotal > 0 && (
									<p className="pl-7 text-muted-foreground text-xs">
										aporta {((pesos[s.codigo] / pesoTotal) * 100).toFixed(0)}%
										del score si dispara
									</p>
								)}
							</div>
						);
					})}

					{seleccionadas.length === 0 && (
						<p className="text-destructive text-sm">
							Un control debe componer al menos una señal.
						</p>
					)}
				</section>

				<section className="space-y-4 rounded-lg border bg-card p-4 shadow-xs">
					<div>
						<h2 className="font-medium text-[0.9375rem]">Umbrales</h2>
						<p className="text-muted-foreground text-sm">
							Puntos de corte para clasificar cada alerta.
						</p>
					</div>
					<div className="grid gap-4 sm:grid-cols-3">
						<Umbral
							id="umbralAlerta"
							etiqueta="Levanta alerta desde"
							valor={umbralAlerta}
							onChange={setUmbralAlerta}
						/>
						<Umbral
							id="umbralMedia"
							etiqueta="Banda media desde"
							valor={umbralMedia}
							onChange={setUmbralMedia}
						/>
						<Umbral
							id="umbralAlta"
							etiqueta="Banda alta desde"
							valor={umbralAlta}
							onChange={setUmbralAlta}
						/>
					</div>
					{umbralesInvalidos && (
						<p className="text-destructive text-sm">
							El umbral de banda media no puede ser mayor que el de banda alta.
						</p>
					)}
				</section>

				<section className="space-y-4 rounded-lg border bg-card p-4 shadow-xs">
					<div>
						<h2 className="font-medium text-[0.9375rem]">Parámetros</h2>
						<p className="text-muted-foreground text-sm">
							Valores que usan las señales de este control.
						</p>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						{PARAMETROS.map((p) => (
							<div key={p.clave} className="space-y-2">
								<Label htmlFor={p.clave} className="text-xs">
									{p.etiqueta}
								</Label>
								<Input
									id={p.clave}
									type="number"
									step="any"
									value={parametros[p.clave]}
									onChange={(e) =>
										setParametros((prev) => ({
											...prev,
											[p.clave]: Number(e.target.value),
										}))
									}
								/>
							</div>
						))}
					</div>
				</section>

				<div className="flex items-center gap-3">
					<Button type="submit" disabled={!puedeGuardar || crear.isPending}>
						{crear.isPending ? "Guardando…" : "Crear control"}
					</Button>
					<Button
						type="button"
						variant="outline"
						onClick={() => navigate({ to: "/controles" })}
					>
						Cancelar
					</Button>
				</div>
			</form>
		</div>
	);
}

function Umbral({
	id,
	etiqueta,
	valor,
	onChange,
}: {
	id: string;
	etiqueta: string;
	valor: number;
	onChange: (v: number) => void;
}) {
	return (
		<div className="space-y-2">
			<Label htmlFor={id} className="text-xs">
				{etiqueta}
			</Label>
			<Input
				id={id}
				type="number"
				step="0.05"
				min="0"
				max="1"
				value={valor}
				onChange={(e) => onChange(Number(e.target.value))}
			/>
		</div>
	);
}
