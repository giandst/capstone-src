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
			className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-xs ring-1 ring-inset ${
				CLASES_BANDA[banda] ?? CLASES_BANDA.baja
			}`}
		>
			probabilidad {banda}
		</span>
	);
}

/**
 * El estado como se escribe. El valor del enum es `en_revision`; cambiar el
 * guion bajo por un espacio daba «en revision», que es el identificador y no
 * la palabra.
 */
export const ESTADOS_ETIQUETA: Record<string, string> = {
	abierta: "abierta",
	en_revision: "en revisión",
	escalada: "escalada",
	cerrada: "cerrada",
	descartada: "descartada",
};

export function etiquetaEstado(estado: string) {
	return ESTADOS_ETIQUETA[estado] ?? estado.replace(/_/g, " ");
}

/**
 * Color por estado, validado y no elegido a ojo.
 *
 * El par anterior azul/violeta daba ΔE 12 en visión normal y 1.3 en
 * deuteranopía: «abierta» y «en revisión» son contiguas en el flujo y eran
 * indistinguibles. Este conjunto pasa el separador de daltonismo en ambos modos.
 * «descartada» es gris a propósito: es el estado sin contenido, no una categoría
 * más. El color nunca va solo, siempre junto a la palabra.
 */
export const COLOR_ESTADO: Record<string, { pildora: string; barra: string }> =
	{
		abierta: {
			pildora: "bg-sky-600/10 text-sky-700 ring-sky-600/30 dark:text-sky-400",
			barra: "bg-sky-600 dark:bg-sky-500",
		},
		en_revision: {
			pildora:
				"bg-purple-600/10 text-purple-700 ring-purple-600/30 dark:text-purple-400",
			barra: "bg-purple-600 dark:bg-purple-500",
		},
		escalada: {
			pildora:
				"bg-orange-600/10 text-orange-700 ring-orange-600/30 dark:text-orange-400",
			barra: "bg-orange-600",
		},
		cerrada: {
			pildora:
				"bg-green-600/10 text-green-700 ring-green-600/30 dark:text-green-400",
			barra: "bg-green-600",
		},
		descartada: {
			pildora:
				"bg-slate-500/10 text-slate-600 ring-slate-500/30 dark:text-slate-400",
			barra: "bg-slate-400",
		},
	};

export function EstadoTag({ estado }: { estado: string }) {
	return (
		<span
			className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-xs ring-1 ring-inset ${
				(COLOR_ESTADO[estado] ?? COLOR_ESTADO.abierta).pildora
			}`}
		>
			{etiquetaEstado(estado)}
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

/**
 * El nombre del delito como se escribe, no como se guarda.
 *
 * El valor del enum es un identificador y va sin tildes; la pantalla es prosa
 * del dominio y las lleva. Pintar el identificador crudo mostraba «corrupcion
 * entre particulares» a un auditor.
 */
export const DELITOS_ETIQUETA: Record<string, string> = {
	corrupcion_entre_particulares: "corrupción entre particulares",
	lavado_de_activos: "lavado de activos",
};

/** El delito escrito, con el identificador como respaldo si aparece uno nuevo. */
export function etiquetaDelito(delito: string) {
	return DELITOS_ETIQUETA[delito] ?? delito.replace(/_/g, " ");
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
			className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-xs ring-1 ring-inset ${
				CLASES_ROL[rol] ?? CLASES_ROL.auditor
			}`}
		>
			{ROLES_ETIQUETA[rol] ?? rol}
		</span>
	);
}
