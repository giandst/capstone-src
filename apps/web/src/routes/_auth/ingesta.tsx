import { Button, buttonVariants } from "@capstone-src/ui/components/button";
import { Input } from "@capstone-src/ui/components/input";
import { Label } from "@capstone-src/ui/components/label";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { exigirRol } from "@/lib/guarda";
import { queryClient, trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/ingesta")({
	component: RouteComponent,
	beforeLoad: () => exigirRol("encargado"),
});

function RouteComponent() {
	const [archivo, setArchivo] = useState<File | null>(null);
	const [tipo, setTipo] = useState<"compra" | "pago">("compra");
	const lotes = useQuery(trpc.mpd.ingesta.lotes.queryOptions());

	const subir = useMutation(
		trpc.mpd.ingesta.subir.mutationOptions({
			onSuccess: (data) => {
				toast.success(
					`${data.filasAceptadas} compras ingresadas · ${data.alertasCreadas} alertas generadas`,
				);
				queryClient.invalidateQueries();
				setArchivo(null);
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		if (!archivo) return;
		const contenido = await archivo.text();
		subir.mutate({ nombreArchivo: archivo.name, contenido, tipo });
	}

	return (
		<div className="mx-auto max-w-3xl space-y-8 p-6">
			<header className="space-y-1">
				<h1 className="font-semibold text-2xl tracking-tight">
					Ingesta de compras
				</h1>
				<p className="text-muted-foreground text-sm">
					Los controles activos evalúan cada operación al cargarla.
				</p>
			</header>

			<form
				onSubmit={handleSubmit}
				className="space-y-4 rounded-lg border bg-card p-4 shadow-xs"
			>
				<div className="space-y-2">
					<Label htmlFor="tipo">Tipo de evento</Label>
					<select
						id="tipo"
						value={tipo}
						onChange={(e) => setTipo(e.target.value as "compra" | "pago")}
						className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
					>
						<option value="compra">Compras</option>
						<option value="pago">Pagos y transferencias</option>
					</select>
					<p className="text-muted-foreground text-xs">
						{tipo === "compra"
							? "Se evalúan los controles ligados a corrupción entre particulares."
							: "Se evalúan los controles ligados a lavado de activos."}
					</p>
				</div>

				<div className="space-y-2">
					<Label htmlFor="archivo">Archivo CSV</Label>
					<Input
						id="archivo"
						type="file"
						accept=".csv,text/csv"
						onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
					/>
					{archivo && (
						<p className="text-muted-foreground text-xs">
							{archivo.name} · {(archivo.size / 1024).toFixed(1)} KB
						</p>
					)}
				</div>
				<Button type="submit" disabled={!archivo || subir.isPending}>
					{subir.isPending ? "Procesando…" : "Ingerir y evaluar"}
				</Button>
			</form>

			{subir.data && (
				<section className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
					<h2 className="font-medium text-[0.9375rem]">
						Resultado de la ingesta
					</h2>
					<dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
						<Dato etiqueta="Filas leídas" valor={subir.data.filasLeidas} />
						<Dato etiqueta="Aceptadas" valor={subir.data.filasAceptadas} />
						<Dato etiqueta="Rechazadas" valor={subir.data.rechazos.length} />
						<Dato etiqueta="Alertas" valor={subir.data.alertasCreadas} />
					</dl>

					{subir.data.rechazos.length > 0 && (
						<div className="space-y-1">
							<p className="font-medium text-sm">Filas rechazadas</p>
							<ul className="space-y-1 text-muted-foreground text-xs">
								{subir.data.rechazos.map((r) => (
									<li key={r.fila}>
										Fila {r.fila}: {r.motivo}
									</li>
								))}
							</ul>
						</div>
					)}

					{subir.data.alertasCreadas > 0 && (
						<Link to="/alertas" className={buttonVariants({ size: "sm" })}>
							Ver las {subir.data.alertasCreadas} alertas
						</Link>
					)}
				</section>
			)}

			<section className="space-y-3">
				<h2 className="font-medium text-[0.9375rem]">Lotes anteriores</h2>
				{lotes.data?.length ? (
					<ul className="divide-y rounded-lg border bg-card text-sm shadow-xs">
						{lotes.data.map((lote) => (
							<li
								key={lote.id}
								className="flex items-center justify-between p-3"
							>
								<span>{lote.nombreArchivo}</span>
								<span className="text-muted-foreground text-xs">
									{lote.filasAceptadas}/{lote.filasLeidas} filas ·{" "}
									{new Date(lote.createdAt).toLocaleString("es-CL")}
								</span>
							</li>
						))}
					</ul>
				) : (
					<p className="text-muted-foreground text-sm">
						Sin ingestas registradas.
					</p>
				)}
			</section>
		</div>
	);
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: number }) {
	return (
		<div>
			<dt className="text-muted-foreground text-xs">{etiqueta}</dt>
			<dd className="font-medium text-lg tabular-nums">{valor}</dd>
		</div>
	);
}
