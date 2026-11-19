export const ESTADOS = [
	"abierta",
	"en_revision",
	"escalada",
	"cerrada",
	"descartada",
] as const;

const CLASES_BANDA: Record<string, string> = {
	alta: "bg-red-500/10 text-red-700 ring-red-600/30 dark:text-red-400",
	media: "bg-amber-500/10 text-amber-700 ring-amber-600/30 dark:text-amber-400",
	baja: "bg-slate-500/10 text-slate-700 ring-slate-600/30 dark:text-slate-400",
};

/** Probabilidad band. The wording stays Spanish: it is the vocabulary of the MPD. */
export function BandaTag({ banda }: { banda: string }) {
	return (
		<span
			className={`inline-flex items-center rounded-full px-2 py-0.5 font-medium text-xs ring-1 ring-inset ${
				CLASES_BANDA[banda] ?? CLASES_BANDA.baja
			}`}
		>
			probabilidad {banda}
		</span>
	);
}

const CLASES_ESTADO: Record<string, string> = {
	abierta: "bg-blue-500/10 text-blue-700 ring-blue-600/30 dark:text-blue-400",
	en_revision:
		"bg-violet-500/10 text-violet-700 ring-violet-600/30 dark:text-violet-400",
	escalada:
		"bg-orange-500/10 text-orange-700 ring-orange-600/30 dark:text-orange-400",
	cerrada:
		"bg-emerald-500/10 text-emerald-700 ring-emerald-600/30 dark:text-emerald-400",
	descartada:
		"bg-slate-500/10 text-slate-600 ring-slate-600/30 dark:text-slate-400",
};

export function EstadoTag({ estado }: { estado: string }) {
	return (
		<span
			className={`inline-flex items-center rounded-full px-2 py-0.5 font-medium text-xs ring-1 ring-inset ${
				CLASES_ESTADO[estado] ?? CLASES_ESTADO.abierta
			}`}
		>
			{estado.replace("_", " ")}
		</span>
	);
}

export function FamiliaTag({ familia }: { familia: string | null }) {
	if (!familia) return null;
	return (
		<span className="rounded bg-muted px-1.5 py-0.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
			{familia}
		</span>
	);
}

export function formatearMonto(monto: number): string {
	return new Intl.NumberFormat("es-CL", {
		style: "currency",
		currency: "CLP",
		maximumFractionDigits: 0,
	}).format(monto);
}

export function formatearFecha(valor: Date | string | number | null): string {
	if (!valor) return "—";
	return new Date(valor).toLocaleDateString("es-CL", {
		year: "numeric",
		month: "long",
		day: "numeric",
	});
}

export const ROLES_ETIQUETA: Record<string, string> = {
	encargado: "Encargado de cumplimiento",
	comite: "Comité de ética",
	auditor: "Auditor externo",
};

const CLASES_ROL: Record<string, string> = {
	encargado: "bg-blue-500/10 text-blue-700 ring-blue-600/30 dark:text-blue-400",
	comite:
		"bg-orange-500/10 text-orange-700 ring-orange-600/30 dark:text-orange-400",
	auditor:
		"bg-slate-500/10 text-slate-700 ring-slate-600/30 dark:text-slate-400",
};

export function RolTag({ rol }: { rol: string }) {
	return (
		<span
			className={`inline-flex items-center rounded-full px-2 py-0.5 font-medium text-xs ring-1 ring-inset ${
				CLASES_ROL[rol] ?? CLASES_ROL.auditor
			}`}
		>
			{ROLES_ETIQUETA[rol] ?? rol}
		</span>
	);
}
