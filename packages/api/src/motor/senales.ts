import type {
	ContextoEvaluacion,
	DetectorSenal,
	ResultadoSenal,
} from "./tipos";

// The four slice senales, as produced by the Fase 1 derivation
// (_bmad-output/specs/spec-plataforma-mpd/derivacion-delitos.md).
//
// For corrupcion entre particulares (CP art. 287 bis) the typical conduct happens in the
// SELECTION of proveedor, not in the amount of the compra. That classifies the traces:
//   - directo     -> adjudicacion_sin_competencia   (the choice escaped competition)
//   - motivo      -> proveedor_recientemente_constituido, apellido_compartido
//   - habilitante -> fraccionamiento                (the choice escaped scrutiny)

const DIAS_MS = 86_400_000;

/** Accent- and case-insensitive compare, so "MUÑOZ" matches "Munoz". */
function normalizar(texto: string): string {
	return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

function noEvaluable(motivo: string): ResultadoSenal {
	return { disparo: false, detalle: `No evaluable: ${motivo}.` };
}

/**
 * Rastro directo of CP art. 287 bis: the award had a single bidder, so the contratacion
 * never sat in the situacion de competencia the offence turns on.
 */
export const adjudicacionSinCompetencia: DetectorSenal = (ctx) => {
	const bruto = ctx.evento.datos.n_oferentes;
	const oferentes = typeof bruto === "number" ? bruto : Number(bruto);

	if (!Number.isFinite(oferentes)) {
		return noEvaluable("la compra no trae n_oferentes");
	}

	const minimo = ctx.parametros.minimoOferentes ?? 2;
	const disparo = oferentes < minimo;

	return {
		disparo,
		detalle: disparo
			? `Adjudicada con ${oferentes} oferente(s); se esperan al menos ${minimo}.`
			: `Adjudicada con ${oferentes} oferentes.`,
		datos: { n_oferentes: oferentes, minimoOferentes: minimo },
	};
};

/**
 * Rastro habilitante: several compras to the same proveedor each sitting just under the
 * approval threshold, which keeps the choice out of the approver's reach. Fires for both
 * corrupcion entre particulares and lavado de activos — the proof that senales are a
 * reusable layer and not per-control code.
 */
export const fraccionamiento: DetectorSenal = (ctx) => {
	const umbral = ctx.parametros.umbralAprobacion;
	if (!umbral) {
		return noEvaluable("el control no define umbralAprobacion");
	}

	const ventanaDias = ctx.parametros.ventanaDias ?? 30;
	const proporcionMinima = ctx.parametros.proporcionMinima ?? 0.8;
	const minimoCompras = ctx.parametros.minimoCompras ?? 3;

	const desde = ctx.evento.fecha.getTime() - ventanaDias * DIAS_MS;
	const piso = umbral * proporcionMinima;

	const cercanas = [ctx.evento, ...ctx.historial].filter(
		(e) =>
			e.proveedorRut === ctx.evento.proveedorRut &&
			e.fecha.getTime() >= desde &&
			e.fecha.getTime() <= ctx.evento.fecha.getTime() &&
			e.monto >= piso &&
			e.monto < umbral,
	);

	const disparo = cercanas.length >= minimoCompras;
	const suma = cercanas.reduce((total, e) => total + e.monto, 0);

	return {
		disparo,
		detalle: disparo
			? `${cercanas.length} compras al mismo proveedor en ${ventanaDias} dias, cada una bajo el umbral de aprobacion (${umbral}), sumando ${suma}.`
			: `${cercanas.length} compra(s) bajo el umbral en la ventana; se requieren ${minimoCompras}.`,
		datos: {
			comprasEnVentana: cercanas.length,
			suma,
			umbralAprobacion: umbral,
			ventanaDias,
		},
	};
};

/**
 * Rastro de motivo: a proveedor constituted days before winning the award. Relacional —
 * it reads enrichment, which this iteration receives as a CSV column.
 */
export const proveedorRecientementeConstituido: DetectorSenal = (ctx) => {
	if (!ctx.proveedor) {
		return noEvaluable("la compra no resuelve un proveedor");
	}
	if (!ctx.proveedor.fechaConstitucion) {
		return noEvaluable("el proveedor no trae fecha de constitucion");
	}

	const maximoDias = ctx.parametros.maximoDiasConstitucion ?? 90;
	const dias = Math.floor(
		(ctx.evento.fecha.getTime() - ctx.proveedor.fechaConstitucion.getTime()) /
			DIAS_MS,
	);
	const disparo = dias >= 0 && dias <= maximoDias;

	return {
		disparo,
		detalle: disparo
			? `Proveedor constituido ${dias} dia(s) antes de la compra (limite ${maximoDias}).`
			: `Proveedor constituido ${dias} dia(s) antes de la compra.`,
		datos: { diasDesdeConstitucion: dias, maximoDias },
	};
};

/**
 * Rastro de motivo: the proveedor's razon social carries the solicitante's apellido.
 * A heuristic, deliberately: it narrows attention, it does not determine anything.
 */
export const apellidoCompartidoConSolicitante: DetectorSenal = (ctx) => {
	if (!ctx.proveedor || !ctx.solicitante) {
		return noEvaluable("falta proveedor o solicitante");
	}

	const razonSocial = normalizar(ctx.proveedor.razonSocial);
	const apellidos = [
		ctx.solicitante.apellidoPaterno,
		ctx.solicitante.apellidoMaterno,
	]
		.filter((a): a is string => Boolean(a))
		.map(normalizar)
		// Very short apellidos would match too much to be useful as a signal.
		.filter((a) => a.length >= 4);

	const coincidencias = apellidos.filter((apellido) =>
		new RegExp(`\\b${apellido}\\b`).test(razonSocial),
	);
	const disparo = coincidencias.length > 0;

	return {
		disparo,
		detalle: disparo
			? `La razon social del proveedor contiene el apellido "${coincidencias.join('", "')}" del solicitante.`
			: "Sin coincidencia de apellidos entre proveedor y solicitante.",
		datos: { coincidencias },
	};
};

/** Detectors registered by codigo. A control composes senales by referencing these keys. */
export const REGISTRO_SENALES: Readonly<Record<string, DetectorSenal>> = {
	adjudicacion_sin_competencia: adjudicacionSinCompetencia,
	fraccionamiento,
	proveedor_recientemente_constituido: proveedorRecientementeConstituido,
	apellido_compartido_con_solicitante: apellidoCompartidoConSolicitante,
};

export function obtenerDetector(codigo: string): DetectorSenal | undefined {
	return REGISTRO_SENALES[codigo];
}

export type { ContextoEvaluacion };

/** Codigos the engine can actually execute. A control composing anything else would
 *  degrade to a recorded gap, so authoring validates against this list. */
export function codigosRegistrados(): string[] {
	return Object.keys(REGISTRO_SENALES);
}
