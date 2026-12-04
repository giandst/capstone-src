import { describe, expect, test } from "bun:test";

import {
	adjudicacionSinCompetencia,
	agregacionTemporal,
	apellidoCompartidoConSolicitante,
	fraccionamiento,
	pepInvolucrado,
	proveedorRecientementeConstituido,
} from "./senales";
import type {
	ContextoEvaluacion,
	EventoEvaluable,
	PersonaEvaluable,
	ProveedorEvaluable,
} from "./tipos";

/**
 * Tests for the detectors themselves, at their boundaries.
 *
 * The engine tests in `motor.test.ts` cover composition and the scoring
 * contract; these cover where each detector draws its line. That matters here
 * more than usual: every boundary is a legal interpretation made numeric, so an
 * off-by-one is not a rounding issue, it is a different reading of the norm.
 */

const FECHA = new Date("2026-07-15");

function evento(parcial: Partial<EventoEvaluable> = {}): EventoEvaluable {
	return {
		id: "e",
		tipo: "compra",
		fecha: FECHA,
		monto: 1_000_000,
		proveedorRut: "77.111.222-3",
		solicitanteRut: "12.345.678-9",
		aprobadorRut: null,
		datos: {},
		...parcial,
	};
}

function prov(parcial: Partial<ProveedorEvaluable> = {}): ProveedorEvaluable {
	return {
		rut: "77.111.222-3",
		razonSocial: "Distribuidora Andes SpA",
		fechaConstitucion: new Date("2015-01-01"),
		flagPep: false,
		causasJudiciales: 0,
		...parcial,
	};
}

function pers(parcial: Partial<PersonaEvaluable> = {}): PersonaEvaluable {
	return {
		rut: "12.345.678-9",
		nombres: "Carlos",
		apellidoPaterno: "Muñoz",
		apellidoMaterno: "Rojas",
		...parcial,
	};
}

function ctx(parcial: Partial<ContextoEvaluacion> = {}): ContextoEvaluacion {
	return {
		evento: evento(),
		proveedor: prov(),
		solicitante: pers(),
		aprobador: null,
		historial: [],
		parametros: {},
		...parcial,
	};
}

describe("adjudicacion_sin_competencia — el rastro directo del art. 287 bis", () => {
	test("dispara bajo el mínimo de oferentes y no en el mínimo", () => {
		const uno = adjudicacionSinCompetencia(
			ctx({
				evento: evento({ datos: { n_oferentes: 1 } }),
				parametros: { minimoOferentes: 2 },
			}),
		);
		const dos = adjudicacionSinCompetencia(
			ctx({
				evento: evento({ datos: { n_oferentes: 2 } }),
				parametros: { minimoOferentes: 2 },
			}),
		);
		expect(uno.disparo).toBe(true);
		expect(dos.disparo).toBe(false);
	});

	test("acepta el dato como texto, que es como llega de un CSV", () => {
		const r = adjudicacionSinCompetencia(
			ctx({ evento: evento({ datos: { n_oferentes: "1" } }) }),
		);
		expect(r.disparo).toBe(true);
	});

	test("sin la columna es no evaluable, no un falso negativo silencioso", () => {
		const r = adjudicacionSinCompetencia(
			ctx({ evento: evento({ datos: {} }) }),
		);
		expect(r.disparo).toBe(false);
		expect(r.detalle).toContain("No evaluable");
	});
});

describe("fraccionamiento — el rastro habilitante", () => {
	const parametros = {
		umbralAprobacion: 5_000_000,
		ventanaDias: 30,
		proporcionMinima: 0.8,
		minimoCompras: 3,
	};

	// Pares [monto, días hacia atrás] en lugar de dos arreglos paralelos: con la
	// tupla el compilador sabe que ambos existen y un largo desparejo no se puede
	// ni escribir.
	function serie(compras: [monto: number, dias: number][]) {
		return compras.map(([monto, dias], i) =>
			evento({
				id: `h${i}`,
				monto,
				fecha: new Date(FECHA.getTime() - dias * 86_400_000),
			}),
		);
	}

	test("dispara con el mínimo de eventos cerca del umbral", () => {
		const r = fraccionamiento(
			ctx({
				evento: evento({ monto: 4_800_000 }),
				historial: serie([
					[4_600_000, 10],
					[4_900_000, 20],
				]),
				parametros,
			}),
		);
		expect(r.disparo).toBe(true);
	});

	test("no dispara con uno menos que el mínimo", () => {
		const r = fraccionamiento(
			ctx({
				evento: evento({ monto: 4_800_000 }),
				historial: serie([[4_600_000, 10]]),
				parametros,
			}),
		);
		expect(r.disparo).toBe(false);
	});

	test("ignora los montos muy por debajo del umbral: eso es agregación, no fraccionamiento", () => {
		const r = fraccionamiento(
			ctx({
				evento: evento({ monto: 500_000 }),
				historial: serie([
					[400_000, 5],
					[450_000, 10],
					[600_000, 15],
				]),
				parametros,
			}),
		);
		expect(r.disparo).toBe(false);
	});

	test("ignora lo que queda fuera de la ventana móvil", () => {
		const r = fraccionamiento(
			ctx({
				evento: evento({ monto: 4_800_000 }),
				historial: serie([
					[4_600_000, 10],
					[4_900_000, 90],
				]),
				parametros,
			}),
		);
		expect(r.disparo).toBe(false);
	});

	test("ignora los eventos de otra contraparte", () => {
		const otros = serie([
			[4_600_000, 10],
			[4_900_000, 20],
		]).map((e) => ({
			...e,
			proveedorRut: "99.999.999-9",
		}));
		const r = fraccionamiento(
			ctx({
				evento: evento({ monto: 4_800_000 }),
				historial: otros,
				parametros,
			}),
		);
		expect(r.disparo).toBe(false);
	});

	test("es agnóstica al tipo de evento: la misma implementación sobre un pago", () => {
		const pagos = serie([
			[9_000_000, 3],
			[9_500_000, 8],
		]).map((e) => ({
			...e,
			tipo: "pago" as const,
		}));
		const r = fraccionamiento(
			ctx({
				evento: evento({ tipo: "pago", monto: 9_200_000 }),
				historial: pagos,
				parametros: {
					umbralAprobacion: 10_000_000,
					ventanaDias: 15,
					proporcionMinima: 0.7,
					minimoCompras: 3,
				},
			}),
		);
		expect(r.disparo).toBe(true);
	});

	test("sin umbral configurado es no evaluable", () => {
		const r = fraccionamiento(ctx({ parametros: {} }));
		expect(r.detalle).toContain("No evaluable");
	});
});

describe("agregacion_temporal — la contra-señal que fraccionamiento no alcanza", () => {
	const parametros = {
		limiteAgregado: 20_000_000,
		ventanaAgregacionDias: 90,
		minimoEventosAgregados: 4,
	};

	function pagos(n: number, monto: number) {
		return Array.from({ length: n }, (_, i) =>
			evento({
				id: `p${i}`,
				tipo: "pago",
				monto,
				fecha: new Date(FECHA.getTime() - (i + 1) * 7 * 86_400_000),
			}),
		);
	}

	test("detecta lo que fraccionamiento no ve: montos pequeños que sólo importan juntos", () => {
		const contexto = ctx({
			evento: evento({ tipo: "pago", monto: 4_000_000 }),
			historial: pagos(5, 4_000_000),
			parametros: {
				...parametros,
				umbralAprobacion: 10_000_000,
				proporcionMinima: 0.7,
				minimoCompras: 3,
			},
		});

		expect(agregacionTemporal(contexto).disparo).toBe(true);
		// El mismo contexto, la otra señal: no ve nada, porque ningún monto está
		// cerca del umbral. Es la razón por la que la señal existe.
		expect(fraccionamiento(contexto).disparo).toBe(false);
	});

	test("exige varios eventos: uno solo que cruza el límite no es agregación", () => {
		const r = agregacionTemporal(
			ctx({ evento: evento({ monto: 25_000_000 }), historial: [], parametros }),
		);
		expect(r.disparo).toBe(false);
	});

	test("no dispara bajo el límite agregado", () => {
		const r = agregacionTemporal(
			ctx({
				evento: evento({ monto: 2_000_000 }),
				historial: pagos(5, 2_000_000),
				parametros,
			}),
		);
		expect(r.disparo).toBe(false);
	});

	test("sin límite configurado es no evaluable", () => {
		const r = agregacionTemporal(ctx({ parametros: {} }));
		expect(r.detalle).toContain("No evaluable");
	});
});

describe("proveedor_recientemente_constituido — el rastro de motivo", () => {
	test("dispara dentro del límite de días y no fuera", () => {
		const dentro = proveedorRecientementeConstituido(
			ctx({
				proveedor: prov({ fechaConstitucion: new Date("2026-07-10") }),
				parametros: { maximoDiasConstitucion: 90 },
			}),
		);
		const fuera = proveedorRecientementeConstituido(
			ctx({
				proveedor: prov({ fechaConstitucion: new Date("2025-01-01") }),
				parametros: { maximoDiasConstitucion: 90 },
			}),
		);
		expect(dentro.disparo).toBe(true);
		expect(fuera.disparo).toBe(false);
	});

	test("no dispara si la constitución es posterior a la compra", () => {
		const r = proveedorRecientementeConstituido(
			ctx({ proveedor: prov({ fechaConstitucion: new Date("2026-09-01") }) }),
		);
		expect(r.disparo).toBe(false);
	});

	test("sin fecha de constitución es no evaluable", () => {
		const r = proveedorRecientementeConstituido(
			ctx({ proveedor: prov({ fechaConstitucion: null }) }),
		);
		expect(r.detalle).toContain("No evaluable");
	});
});

describe("apellido_compartido_con_solicitante — la heurística declarada", () => {
	test("coincide ignorando acentos y mayúsculas", () => {
		const r = apellidoCompartidoConSolicitante(
			ctx({
				proveedor: prov({ razonSocial: "COMERCIAL MUNOZ LIMITADA" }),
				solicitante: pers({ apellidoPaterno: "Muñoz" }),
			}),
		);
		expect(r.disparo).toBe(true);
	});

	test("coincide también por el apellido materno", () => {
		const r = apellidoCompartidoConSolicitante(
			ctx({
				proveedor: prov({ razonSocial: "Inversiones Rojas y Cia" }),
				solicitante: pers({
					apellidoPaterno: "Pérez",
					apellidoMaterno: "Rojas",
				}),
			}),
		);
		expect(r.disparo).toBe(true);
	});

	test("no coincide con un apellido contenido dentro de otra palabra", () => {
		const r = apellidoCompartidoConSolicitante(
			ctx({
				proveedor: prov({ razonSocial: "Transportes Rojaster SpA" }),
				solicitante: pers({ apellidoPaterno: "Rojas", apellidoMaterno: null }),
			}),
		);
		expect(r.disparo).toBe(false);
	});

	test("ignora apellidos demasiado cortos, que coincidirían con cualquier cosa", () => {
		const r = apellidoCompartidoConSolicitante(
			ctx({
				proveedor: prov({ razonSocial: "Comercial Paz Limitada" }),
				solicitante: pers({ apellidoPaterno: "Paz", apellidoMaterno: null }),
			}),
		);
		expect(r.disparo).toBe(false);
	});
});

describe("pep_involucrado", () => {
	test("dispara cuando la contraparte está marcada", () => {
		expect(
			pepInvolucrado(ctx({ proveedor: prov({ flagPep: true }) })).disparo,
		).toBe(true);
		expect(
			pepInvolucrado(ctx({ proveedor: prov({ flagPep: false }) })).disparo,
		).toBe(false);
	});

	test("sin contraparte es no evaluable", () => {
		const r = pepInvolucrado(ctx({ proveedor: null }));
		expect(r.detalle).toContain("No evaluable");
	});
});
