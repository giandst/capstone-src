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
 * Rastro habilitante: several eventos to the same counterparty each sitting just
 * under a threshold, which keeps them out of the approver's or the reporting
 * regime's reach.
 *
 * Reads only monto, fecha and counterparty, so it is type-agnostic: the same
 * implementation serves a control bound to corrupcion entre particulares over
 * compras and one bound to lavado de activos over pagos. That is the proof that
 * senales are a reusable layer and not per-control code.
 */
export const fraccionamiento: DetectorSenal = (ctx) => {
	const umbral = ctx.parametros.umbralAprobacion;
	if (!umbral) {
		return noEvaluable("el control no define umbralAprobacion");
	}

	const ventanaDias = ctx.parametros.ventanaDias ?? 30;
	const proporcionMinima = ctx.parametros.proporcionMinima ?? 0.8;
	const minimoEventos = ctx.parametros.minimoCompras ?? 3;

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

	const disparo = cercanas.length >= minimoEventos;
	const suma = cercanas.reduce((total, e) => total + e.monto, 0);

	return {
		disparo,
		detalle: disparo
			? `${cercanas.length} eventos a la misma contraparte en ${ventanaDias} dias, cada uno bajo el umbral (${umbral}), sumando ${suma}.`
			: `${cercanas.length} evento(s) bajo el umbral en la ventana; se requieren ${minimoEventos}.`,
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

/**
 * Relacional, and the only senal of the lavado de activos slice beyond the shared
 * `fraccionamiento`: the counterparty is a politically exposed person.
 *
 * Reads `flag_PEP`, which travels as a CSV column like the rest of the
 * enrichment. Ley 19.913 art. 27 does not mention PEPs; the derivation reached
 * this as a rastro of operating through a counterparty whose exposure is itself
 * the reason to look twice.
 */
export const pepInvolucrado: DetectorSenal = (ctx) => {
	if (!ctx.proveedor) {
		return noEvaluable("el evento no resuelve una contraparte");
	}

	const disparo = ctx.proveedor.flagPep;
	return {
		disparo,
		detalle: disparo
			? `La contraparte ${ctx.proveedor.razonSocial} esta marcada como persona expuesta politicamente.`
			: "La contraparte no esta marcada como persona expuesta politicamente.",
		datos: { flagPep: ctx.proveedor.flagPep },
	};
};

/**
 * Intrinseca, and the counter-signal to deliberate evasion: the sum of what went
 * to one counterparty over a rolling window crosses a limit, regardless of how
 * small each individual evento was.
 *
 * Distinct from `fraccionamiento`, which requires each evento to sit *near* the
 * threshold and so catches splitting at the line. This one catches the opposite
 * shape: many amounts far below it that only matter together. Twenty payments at
 * five percent each trip nothing in `fraccionamiento` and everything here.
 *
 * It does not solve the problem it answers. The aggregate limit is itself a
 * published threshold, so it moves the line rather than removing it — see the
 * PRD's open question on whether any published threshold can avoid this. The
 * honest claim is narrower: it closes one specific evasion, not the class.
 */
export const agregacionTemporal: DetectorSenal = (ctx) => {
	const limite = ctx.parametros.limiteAgregado;
	if (!limite) {
		return noEvaluable("el control no define limiteAgregado");
	}

	const ventanaDias = ctx.parametros.ventanaAgregacionDias ?? 90;
	const minimoEventos = ctx.parametros.minimoEventosAgregados ?? 4;
	const desde = ctx.evento.fecha.getTime() - ventanaDias * DIAS_MS;

	const enVentana = [ctx.evento, ...ctx.historial].filter(
		(e) =>
			e.proveedorRut === ctx.evento.proveedorRut &&
			e.fecha.getTime() >= desde &&
			e.fecha.getTime() <= ctx.evento.fecha.getTime(),
	);

	const suma = enVentana.reduce((total, e) => total + e.monto, 0);
	// Both conditions matter: a single large evento crossing the limit is not
	// aggregation, it is just a large evento, and other senales cover that.
	const disparo = suma >= limite && enVentana.length >= minimoEventos;

	return {
		disparo,
		detalle: disparo
			? `${enVentana.length} eventos a la misma contraparte en ${ventanaDias} dias suman ${suma}, sobre el limite agregado de ${limite}.`
			: `${enVentana.length} evento(s) en ${ventanaDias} dias suman ${suma}; el limite agregado es ${limite} con minimo ${minimoEventos} eventos.`,
		datos: {
			eventosEnVentana: enVentana.length,
			suma,
			limiteAgregado: limite,
			ventanaDias,
		},
	};
};

/** Detectors registered by codigo. A control composes senales by referencing these keys. */
export const REGISTRO_SENALES: Readonly<Record<string, DetectorSenal>> = {
	adjudicacion_sin_competencia: adjudicacionSinCompetencia,
	fraccionamiento,
	proveedor_recientemente_constituido: proveedorRecientementeConstituido,
	apellido_compartido_con_solicitante: apellidoCompartidoConSolicitante,
	pep_involucrado: pepInvolucrado,
	agregacion_temporal: agregacionTemporal,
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
