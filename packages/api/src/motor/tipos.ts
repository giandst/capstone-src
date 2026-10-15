import type {
	BANDAS,
	DELITOS,
	TIPOS_EVENTO,
} from "@capstone-src/db/schema/mpd";

export type Banda = (typeof BANDAS)[number];
export type Delito = (typeof DELITOS)[number];
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

/** A compra as the detectors see it, after the CSV row has been parsed. */
export interface EventoEvaluable {
	readonly id: string;
	readonly tipo: TipoEvento;
	readonly fecha: Date;
	readonly monto: number;
	readonly proveedorRut: string | null;
	readonly solicitanteRut: string | null;
	readonly aprobadorRut: string | null;
	readonly datos: Record<string, unknown>;
}

export interface ProveedorEvaluable {
	readonly rut: string;
	readonly razonSocial: string;
	readonly fechaConstitucion: Date | null;
	readonly flagPep: boolean;
	readonly causasJudiciales: number;
}

export interface PersonaEvaluable {
	readonly rut: string;
	readonly nombres: string;
	readonly apellidoPaterno: string;
	readonly apellidoMaterno: string | null;
}

/** Everything a detector may read. Detectors are pure functions of this context: they
 *  never query, so an alerta can be re-explained from stored data alone. */
export interface ContextoEvaluacion {
	readonly evento: EventoEvaluable;
	readonly proveedor: ProveedorEvaluable | null;
	readonly solicitante: PersonaEvaluable | null;
	readonly aprobador: PersonaEvaluable | null;
	/** Prior eventos for the same proveedor — what agregacion and fraccionamiento read. */
	readonly historial: readonly EventoEvaluable[];
	/** Control-level configuration (e.g. umbralAprobacion), never hardcoded in a detector. */
	readonly parametros: Readonly<Record<string, number>>;
}

export interface ResultadoSenal {
	readonly disparo: boolean;
	/** Why, in words. Persisted verbatim and read by the auditor. */
	readonly detalle: string;
	readonly datos?: Record<string, unknown>;
}

export type DetectorSenal = (ctx: ContextoEvaluacion) => ResultadoSenal;

export interface SenalCompuesta {
	readonly codigo: string;
	readonly peso: number;
	readonly orden: number;
}

/** A control definition as the engine executes it. The engine contains no per-control
 *  code: if behaviour lives anywhere but this structure, D1 is broken. */
export interface DefinicionControl {
	readonly id: string;
	readonly codigo: string;
	readonly nombre: string;
	readonly delito: Delito;
	readonly tipoEvento: TipoEvento;
	readonly umbralAlerta: number;
	readonly umbralMedia: number;
	readonly umbralAlta: number;
	readonly parametros: Readonly<Record<string, number>>;
	readonly version: number;
	readonly senales: readonly SenalCompuesta[];
}

export interface ContribucionSenal {
	readonly codigo: string;
	readonly disparo: boolean;
	readonly peso: number;
	/** Share of the final score this senal accounts for. Zero when it did not fire. */
	readonly contribucion: number;
	readonly detalle: string;
	readonly datos?: Record<string, unknown>;
}

declare const marcaResultado: unique symbol;

/**
 * The scorer contract: `{ score, breakdown }`, never a bare number.
 *
 * The brand is unexported, so this type cannot be constructed anywhere but
 * `puntuar()` — a function declared to return a `ResultadoPuntuacion` cannot satisfy
 * it with a number, an object literal, or a cast from one. Explainability is therefore
 * enforced by the type system rather than by convention.
 *
 * This is the one architectural decision that cannot be retrofitted: adding the
 * breakdown later means rewriting every senal.
 */
export interface ResultadoPuntuacion {
	readonly [marcaResultado]: true;
	readonly score: number;
	readonly banda: Banda;
	readonly breakdown: readonly ContribucionSenal[];
	/** True when `score >= umbralAlerta` and an alerta must be raised. */
	readonly superaUmbral: boolean;
}

/** Internal constructor — the only way a `ResultadoPuntuacion` comes into existence. */
export function crearResultado(
	valores: Omit<ResultadoPuntuacion, typeof marcaResultado>,
): ResultadoPuntuacion {
	return valores as ResultadoPuntuacion;
}
