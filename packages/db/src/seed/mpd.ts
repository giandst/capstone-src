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
			"Varias compras al mismo proveedor, cada una justo bajo el umbral de aprobación, de modo que la elección se sustrajo al escrutinio del aprobador.",
		familia: "intrinseca" as const,
		lee: "monto y fecha de las compras al mismo proveedor en una ventana móvil",
		tipoEvento: "compra" as const,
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

	await db.insert(control).values(CONTROL_CEP).onConflictDoUpdate({
		target: control.codigo,
		set: CONTROL_CEP,
	});

	for (const peso of PESOS) {
		const fila = { controlId: CONTROL_CEP.id, ...peso };
		await db
			.insert(controlSenal)
			.values(fila)
			.onConflictDoUpdate({
				target: [controlSenal.controlId, controlSenal.senalCodigo],
				set: { peso: peso.peso, orden: peso.orden },
			});
	}

	return {
		senales: CATALOGO_SENALES.length,
		controles: 1,
		composiciones: PESOS.length,
	};
}

if (import.meta.main) {
	const resumen = await seedMpd();
	console.log(
		`Seed MPD: ${resumen.senales} senales, ${resumen.controles} control, ${resumen.composiciones} composiciones.`,
	);
}
