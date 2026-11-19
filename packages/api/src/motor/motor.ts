import { obtenerDetector } from "./senales";
import {
	type Banda,
	type ContextoEvaluacion,
	type ContribucionSenal,
	crearResultado,
	type DefinicionControl,
	type ResultadoPuntuacion,
} from "./tipos";

/**
 * The engine. One implementation for every control: a control is data describing which
 * evento type it watches, which senales it composes, their weights and its thresholds.
 * Adding a delito is configuration, not code.
 */
export function puntuar(
	definicion: DefinicionControl,
	ctx: ContextoEvaluacion,
): ResultadoPuntuacion {
	const pesoTotal = definicion.senales.reduce((total, s) => total + s.peso, 0);

	if (pesoTotal <= 0) {
		throw new Error(
			`El control ${definicion.codigo} no compone senales con peso positivo.`,
		);
	}

	const parametros = { ...definicion.parametros, ...ctx.parametros };
	const ordenadas = [...definicion.senales].sort((a, b) => a.orden - b.orden);

	const breakdown: ContribucionSenal[] = ordenadas.map((compuesta) => {
		const detector = obtenerDetector(compuesta.codigo);

		// An unregistered senal is a configuration error, and it is recorded rather than
		// thrown: a control must still produce an auditable result for the rest.
		if (!detector) {
			return {
				codigo: compuesta.codigo,
				disparo: false,
				peso: compuesta.peso,
				contribucion: 0,
				detalle: `Senal "${compuesta.codigo}" no registrada en el motor.`,
			};
		}

		const resultado = detector({ ...ctx, parametros });

		return {
			codigo: compuesta.codigo,
			disparo: resultado.disparo,
			peso: compuesta.peso,
			contribucion: resultado.disparo
				? redondear(compuesta.peso / pesoTotal)
				: 0,
			detalle: resultado.detalle,
			datos: resultado.datos,
		};
	});

	// Weighted proportion of the senales that fired. Normalised to 0..1 so the score is
	// comparable across controles composing different numbers of senales.
	const score = redondear(
		breakdown.reduce((total, c) => total + c.contribucion, 0),
	);

	return crearResultado({
		score,
		banda: clasificar(score, definicion),
		breakdown,
		superaUmbral: score >= definicion.umbralAlerta,
	});
}

/** Bucketing is configuration on the control, never constants in the engine. */
function clasificar(score: number, definicion: DefinicionControl): Banda {
	if (score >= definicion.umbralAlta) return "alta";
	if (score >= definicion.umbralMedia) return "media";
	return "baja";
}

function redondear(valor: number): number {
	return Math.round(valor * 10_000) / 10_000;
}

/**
 * The definition as it ran, frozen onto the alerta. The auditor asks about the decision
 * as it was made, and the control may have been edited since.
 */
export function snapshotDefinicion(
	definicion: DefinicionControl,
): Record<string, unknown> {
	return {
		codigo: definicion.codigo,
		nombre: definicion.nombre,
		delito: definicion.delito,
		tipoEvento: definicion.tipoEvento,
		version: definicion.version,
		umbralAlerta: definicion.umbralAlerta,
		umbralMedia: definicion.umbralMedia,
		umbralAlta: definicion.umbralAlta,
		parametros: definicion.parametros,
		senales: definicion.senales.map((s) => ({
			codigo: s.codigo,
			peso: s.peso,
			orden: s.orden,
		})),
		capturadoEn: new Date().toISOString(),
	};
}
