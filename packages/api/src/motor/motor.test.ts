import { describe, expect, test } from "bun:test";

import { puntuar, snapshotDefinicion } from "./motor";
import type {
	ContextoEvaluacion,
	DefinicionControl,
	EventoEvaluable,
} from "./tipos";

const definicion: DefinicionControl = {
	id: "control-cep-01",
	codigo: "cep-compras-01",
	nombre: "Favorecimiento de un oferente en compras",
	delito: "corrupcion_entre_particulares",
	tipoEvento: "compra",
	umbralAlerta: 0.5,
	umbralMedia: 0.4,
	umbralAlta: 0.7,
	parametros: {
		umbralAprobacion: 5_000_000,
		minimoOferentes: 2,
		maximoDiasConstitucion: 90,
	},
	version: 1,
	senales: [
		{ codigo: "adjudicacion_sin_competencia", peso: 0.35, orden: 1 },
		{ codigo: "proveedor_recientemente_constituido", peso: 0.3, orden: 2 },
		{ codigo: "apellido_compartido_con_solicitante", peso: 0.2, orden: 3 },
		{ codigo: "fraccionamiento", peso: 0.15, orden: 4 },
	],
};

const FECHA = new Date("2026-07-15");

function compra(parcial: Partial<EventoEvaluable> = {}): EventoEvaluable {
	return {
		id: "evento-1",
		tipo: "compra",
		fecha: FECHA,
		monto: 4_800_000,
		proveedorRut: "77.123.456-7",
		solicitanteRut: "12.345.678-9",
		aprobadorRut: "9.876.543-2",
		datos: { n_oferentes: 1 },
		...parcial,
	};
}

function contexto(
	parcial: Partial<ContextoEvaluacion> = {},
): ContextoEvaluacion {
	return {
		evento: compra(),
		proveedor: {
			rut: "77.123.456-7",
			razonSocial: "Comercial Muñoz y Cia Ltda",
			fechaConstitucion: new Date("2026-07-10"),
			flagPep: false,
			causasJudiciales: 0,
		},
		solicitante: {
			rut: "12.345.678-9",
			nombres: "Carlos",
			apellidoPaterno: "Muñoz",
			apellidoMaterno: "Rojas",
		},
		aprobador: null,
		historial: [
			compra({
				id: "evento-0",
				fecha: new Date("2026-07-02"),
				monto: 4_600_000,
				datos: {},
			}),
			compra({
				id: "evento--1",
				fecha: new Date("2026-06-25"),
				monto: 4_900_000,
				datos: {},
			}),
		],
		parametros: {},
		...parcial,
	};
}

describe("puntuar — the breakdown is the output, not the score", () => {
	test("names every senal the control composes, fired or not", () => {
		const limpio = puntuar(
			definicion,
			contexto({
				evento: compra({ monto: 1_200_000, datos: { n_oferentes: 4 } }),
				proveedor: {
					rut: "77.999.888-1",
					razonSocial: "Distribuidora Andes SpA",
					fechaConstitucion: new Date("2018-03-01"),
					flagPep: false,
					causasJudiciales: 0,
				},
				historial: [],
			}),
		);

		expect(limpio.breakdown).toHaveLength(definicion.senales.length);
		expect(limpio.breakdown.map((c) => c.codigo)).toEqual([
			"adjudicacion_sin_competencia",
			"proveedor_recientemente_constituido",
			"apellido_compartido_con_solicitante",
			"fraccionamiento",
		]);
		// A clean compra still produces a full, readable breakdown.
		expect(limpio.breakdown.every((c) => c.disparo === false)).toBe(true);
		expect(limpio.breakdown.every((c) => c.detalle.length > 0)).toBe(true);
		expect(limpio.score).toBe(0);
		expect(limpio.banda).toBe("baja");
		expect(limpio.superaUmbral).toBe(false);
	});

	test("each contribucion equals the senal's share of total weight when it fires", () => {
		const resultado = puntuar(definicion, contexto());
		const porCodigo = new Map(resultado.breakdown.map((c) => [c.codigo, c]));

		expect(
			porCodigo.get("adjudicacion_sin_competencia")?.contribucion,
		).toBeCloseTo(0.35, 4);
		expect(
			porCodigo.get("proveedor_recientemente_constituido")?.contribucion,
		).toBeCloseTo(0.3, 4);
		expect(
			porCodigo.get("apellido_compartido_con_solicitante")?.contribucion,
		).toBeCloseTo(0.2, 4);
		expect(porCodigo.get("fraccionamiento")?.contribucion).toBeCloseTo(0.15, 4);

		// The score is the sum of the contributions and nothing else — this is what makes
		// "why 0.87?" answerable.
		const suma = resultado.breakdown.reduce(
			(total, c) => total + c.contribucion,
			0,
		);
		expect(resultado.score).toBeCloseTo(suma, 4);
	});

	test("a senal that did not fire contributes zero but still carries its detalle", () => {
		const resultado = puntuar(
			definicion,
			contexto({ evento: compra({ datos: { n_oferentes: 5 } }) }),
		);
		const adjudicacion = resultado.breakdown.find(
			(c) => c.codigo === "adjudicacion_sin_competencia",
		);

		expect(adjudicacion?.disparo).toBe(false);
		expect(adjudicacion?.contribucion).toBe(0);
		expect(adjudicacion?.peso).toBe(0.35);
		expect(adjudicacion?.detalle).toContain("5 oferentes");
	});

	test("records a senal it cannot evaluate instead of silently dropping it", () => {
		const resultado = puntuar(
			definicion,
			contexto({ evento: compra({ datos: {} }) }), // no n_oferentes column
		);
		const adjudicacion = resultado.breakdown.find(
			(c) => c.codigo === "adjudicacion_sin_competencia",
		);

		expect(adjudicacion?.disparo).toBe(false);
		expect(adjudicacion?.detalle).toContain("No evaluable");
	});

	test("an unregistered senal degrades to a recorded gap, not a thrown error", () => {
		const conFantasma: DefinicionControl = {
			...definicion,
			senales: [
				...definicion.senales,
				{ codigo: "senal_inexistente", peso: 0.1, orden: 5 },
			],
		};
		const resultado = puntuar(conFantasma, contexto());
		const fantasma = resultado.breakdown.find(
			(c) => c.codigo === "senal_inexistente",
		);

		expect(fantasma?.detalle).toContain("no registrada");
		expect(fantasma?.contribucion).toBe(0);
	});
});

describe("bucketing is configuration on the control", () => {
	test("the same score lands in different bandas under different thresholds", () => {
		// Only adjudicacion fires: 0.35 of total weight.
		const ctx = contexto({
			evento: compra({ monto: 1_000_000, datos: { n_oferentes: 1 } }),
			proveedor: {
				rut: "77.999.888-1",
				razonSocial: "Distribuidora Andes SpA",
				fechaConstitucion: new Date("2018-03-01"),
				flagPep: false,
				causasJudiciales: 0,
			},
			historial: [],
		});

		const laxo = puntuar(
			{ ...definicion, umbralMedia: 0.9, umbralAlta: 0.95 },
			ctx,
		);
		const estricto = puntuar(
			{ ...definicion, umbralMedia: 0.2, umbralAlta: 0.3 },
			ctx,
		);

		expect(laxo.score).toBeCloseTo(estricto.score, 4);
		expect(laxo.banda).toBe("baja");
		expect(estricto.banda).toBe("alta");
	});

	test("refuses a definition composing no positive weight", () => {
		expect(() => puntuar({ ...definicion, senales: [] }, contexto())).toThrow(
			/peso positivo/,
		);
	});
});

describe("snapshotDefinicion — point-in-time evidence", () => {
	test("freezes the thresholds and weights that actually ran", () => {
		const snapshot = snapshotDefinicion(definicion);

		expect(snapshot.codigo).toBe("cep-compras-01");
		expect(snapshot.version).toBe(1);
		expect(snapshot.umbralAlta).toBe(0.7);
		expect(snapshot.senales).toHaveLength(4);
		expect(snapshot.capturadoEn).toBeTypeOf("string");
	});
});
