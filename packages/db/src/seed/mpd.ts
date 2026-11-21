/**
 * Seeds the senal catalog and one control definition for corrupcion entre particulares.
 *
 * This is the **D1 path**, and it is the standing fallback for the D2 cutoff: if the
 * authoring UI is stopped at its date, control definitions still enter the system here,
 * the engine is unaffected, and what is lost is one screen rather than the architecture.
 * It must therefore keep working whether or not a UI ever exists.
 *
 * Run: bun run db:seed
 */
import { db } from "../index";
import { control, controlSenal, senal } from "../schema/mpd";

/** The four slice senales produced by the Fase 1 derivation (derivacion-delitos.md). */
const CATALOGO_SENALES = [
	{
		codigo: "adjudicacion_sin_competencia",
		nombre: "Adjudicación sin competencia",
		descripcion:
			"La compra se adjudicó con un solo oferente, de modo que la contratación nunca estuvo en la situación de competencia sobre la que se construye el tipo del art. 287 bis.",
		familia: "intrinseca" as const,
		lee: "n_oferentes en la compra",
		tipoEvento: "compra" as const,
	},
	{
		codigo: "fraccionamiento",
		nombre: "Fraccionamiento",
		descripcion:
			"Varios eventos a la misma contraparte, cada uno justo bajo el umbral, de modo que la operación se sustrajo al escrutinio: del aprobador en una compra, del régimen de reporte en un pago.",
		familia: "intrinseca" as const,
		lee: "monto y fecha de los eventos a la misma contraparte en una ventana móvil",
		// Generic: reads only monto, fecha and counterparty, so it serves a control
		// over compras and another over pagos with one implementation.
		tipoEvento: null,
	},
	{
		codigo: "proveedor_recientemente_constituido",
		nombre: "Proveedor recientemente constituido",
		descripcion:
			"El proveedor fue constituido pocos días antes de la adjudicación. Rastro de motivo: explica por qué ese proveedor y no otro.",
		familia: "relacional" as const,
		lee: "fecha_constitucion_proveedor (columna de enriquecimiento del CSV)",
		tipoEvento: "compra" as const,
	},
	{
		codigo: "apellido_compartido_con_solicitante",
		nombre: "Apellido compartido con el solicitante",
		descripcion:
			"La razón social del proveedor contiene un apellido del solicitante. Heurística deliberada: focaliza la atención, no determina nada.",
		familia: "relacional" as const,
		lee: "razón social del proveedor contra los apellidos del solicitante",
		tipoEvento: "compra" as const,
	},
	{
		codigo: "agregacion_temporal",
		nombre: "Agregación temporal",
		descripcion:
			"La suma de lo transferido a una misma contraparte en una ventana móvil cruza un límite agregado, sin que ningún evento individual lo haga. Contra-señal a la evasión por monto pequeño, que el fraccionamiento no alcanza a ver.",
		familia: "intrinseca" as const,
		lee: "suma de montos a la misma contraparte en una ventana móvil",
		// Generic for the same reason as fraccionamiento: reads only monto, fecha
		// and counterparty.
		tipoEvento: null,
	},
	{
		codigo: "pep_involucrado",
		nombre: "PEP involucrado",
		descripcion:
			"La contraparte del pago está marcada como persona expuesta políticamente. Rastro de la operación a través de una contraparte cuya exposición es en sí misma razón para mirar dos veces.",
		familia: "relacional" as const,
		lee: "flag_PEP (columna de enriquecimiento del CSV)",
		tipoEvento: "pago" as const,
	},
];

/**
 * Weights express which rastro the derivation found strongest: the rastro directo of the
 * tipo penal weighs most, the rastros de motivo next, the habilitante last.
 */
const CONTROL_CEP = {
	id: "control-cep-compras-01",
	codigo: "cep-compras-01",
	nombre: "Favorecimiento de un oferente en compras",
	descripcion:
		"Detecta indicios de que la elección de proveedor se apartó de la competencia, conforme a CP art. 287 bis / 287 ter. No determina la existencia del delito: prioriza la revisión humana.",
	delito: "corrupcion_entre_particulares" as const,
	tipoEvento: "compra" as const,
	umbralAlerta: 0.5,
	umbralMedia: 0.4,
	umbralAlta: 0.7,
	parametros: {
		umbralAprobacion: 5_000_000,
		minimoOferentes: 2,
		maximoDiasConstitucion: 90,
		ventanaDias: 30,
		proporcionMinima: 0.8,
		minimoCompras: 3,
	},
	version: 1,
};

/**
 * The second control, and the point of the architecture.
 *
 * It is bound to a different delito (lavado de activos, Ley 19.913 art. 27) over a
 * different evento type (pago instead of compra), and it was added without
 * touching the engine: these are rows. It composes `fraccionamiento` — the very
 * same implementation the corrupcion entre particulares control uses — which is
 * what turns "a new delito is configuration, not code" from a claim into
 * something demonstrable.
 *
 * The two controles are independent by design: corrupcion entre particulares is
 * not a delito base of art. 27, and the architectural argument never needed it
 * to be (see derivacion-delitos.md §2.3).
 */
const CONTROL_LAVADO = {
	id: "control-lav-pagos-01",
	codigo: "lav-pagos-01",
	nombre: "Fraccionamiento de pagos y contraparte expuesta",
	descripcion:
		"Detecta pagos fragmentados para mantenerlos bajo el umbral de reporte, y la operación a través de una contraparte políticamente expuesta, conforme a Ley 19.913 art. 27. No determina la existencia del delito: prioriza la revisión humana.",
	delito: "lavado_de_activos" as const,
	tipoEvento: "pago" as const,
	umbralAlerta: 0.5,
	umbralMedia: 0.5,
	umbralAlta: 0.8,
	parametros: {
		// El umbral de reporte, no el de aprobación interna: el rastro de lavado
		// está en mantenerse bajo el límite que obliga a informar.
		umbralAprobacion: 10_000_000,
		ventanaDias: 15,
		proporcionMinima: 0.7,
		minimoCompras: 3,
		// Agregación: un límite más alto sobre una ventana más larga, porque busca
		// la suma de montos pequeños y no el corte individual.
		limiteAgregado: 20_000_000,
		ventanaAgregacionDias: 90,
		minimoEventosAgregados: 4,
	},
	version: 1,
};

const PESOS_LAVADO: Array<{
	senalCodigo: string;
	peso: number;
	orden: number;
}> = [
	// Fraccionar para mantenerse bajo el umbral de reporte ES la conducta tipica
	// del art. 27, de modo que por si sola alcanza el umbral de alerta. La
	// agregacion es un patron y no necesariamente evasion: sola no alerta, y con
	// una contraparte expuesta si.
	{ senalCodigo: "fraccionamiento", peso: 0.5, orden: 1 },
	{ senalCodigo: "pep_involucrado", peso: 0.25, orden: 2 },
	{ senalCodigo: "agregacion_temporal", peso: 0.25, orden: 3 },
];

const PESOS: Array<{ senalCodigo: string; peso: number; orden: number }> = [
	{ senalCodigo: "adjudicacion_sin_competencia", peso: 0.35, orden: 1 },
	{ senalCodigo: "proveedor_recientemente_constituido", peso: 0.3, orden: 2 },
	{ senalCodigo: "apellido_compartido_con_solicitante", peso: 0.2, orden: 3 },
	{ senalCodigo: "fraccionamiento", peso: 0.15, orden: 4 },
];

export async function seedMpd() {
	// Idempotent so the seed can be re-run over an existing database.
	for (const fila of CATALOGO_SENALES) {
		await db
			.insert(senal)
			.values(fila)
			.onConflictDoUpdate({ target: senal.codigo, set: fila });
	}

	for (const definicion of [CONTROL_CEP, CONTROL_LAVADO]) {
		await db
			.insert(control)
			.values(definicion)
			.onConflictDoUpdate({ target: control.codigo, set: definicion });
	}

	const composiciones: Array<{
		controlId: string;
		senalCodigo: string;
		peso: number;
		orden: number;
	}> = [
		...PESOS.map((p) => ({ controlId: CONTROL_CEP.id, ...p })),
		...PESOS_LAVADO.map((p) => ({ controlId: CONTROL_LAVADO.id, ...p })),
	];

	for (const fila of composiciones) {
		await db
			.insert(controlSenal)
			.values(fila)
			.onConflictDoUpdate({
				target: [controlSenal.controlId, controlSenal.senalCodigo],
				set: { peso: fila.peso, orden: fila.orden },
			});
	}

	return {
		senales: CATALOGO_SENALES.length,
		controles: 2,
		composiciones: composiciones.length,
	};
}

if (import.meta.main) {
	const resumen = await seedMpd();
	console.log(
		`Seed MPD: ${resumen.senales} senales, ${resumen.controles} control, ${resumen.composiciones} composiciones.`,
	);
}
