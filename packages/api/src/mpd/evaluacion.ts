import { db } from "@capstone-src/db";
import {
	alerta,
	alertaSenal,
	control,
	controlSenal,
	evento,
	persona,
	proveedor,
} from "@capstone-src/db/schema/mpd";
import { and, asc, eq, inArray, lt } from "drizzle-orm";

import { puntuar, snapshotDefinicion } from "../motor/motor";
import type {
	ContextoEvaluacion,
	DefinicionControl,
	EventoEvaluable,
	PersonaEvaluable,
	ProveedorEvaluable,
} from "../motor/tipos";

/**
 * Loads a control definition out of the database and hands it to the engine.
 *
 * This function is the whole D1 claim made concrete: the engine receives data, not code.
 * Nothing here knows what `cep-compras-01` detects — a new delito is new rows.
 */
export async function cargarDefinicion(
	controlId: string,
): Promise<DefinicionControl | null> {
	const fila = await db.query.control.findFirst({
		where: eq(control.id, controlId),
	});
	if (!fila) return null;

	const compuestas = await db
		.select()
		.from(controlSenal)
		.where(eq(controlSenal.controlId, controlId))
		.orderBy(asc(controlSenal.orden));

	return aDefinicion(fila, compuestas);
}

function aDefinicion(
	fila: typeof control.$inferSelect,
	compuestas: Array<typeof controlSenal.$inferSelect>,
): DefinicionControl {
	return {
		id: fila.id,
		codigo: fila.codigo,
		nombre: fila.nombre,
		delito: fila.delito,
		tipoEvento: fila.tipoEvento,
		umbralAlerta: fila.umbralAlerta,
		umbralMedia: fila.umbralMedia,
		umbralAlta: fila.umbralAlta,
		parametros: fila.parametros ?? {},
		version: fila.version,
		senales: compuestas.map((c) => ({
			codigo: c.senalCodigo,
			peso: c.peso,
			orden: c.orden,
		})),
	};
}

/**
 * Active control definitions, optionally narrowed to one evento type.
 *
 * Without a type it returns every active control, which is what a mixed batch
 * needs: a file of pagos and a file of compras both land in `evento`, and each
 * control declares the type it watches.
 */
export async function cargarDefinicionesActivas(
	tipoEvento?: "compra" | "pago" | "transferencia",
): Promise<DefinicionControl[]> {
	const filas = await db
		.select()
		.from(control)
		.where(
			tipoEvento
				? and(eq(control.activo, true), eq(control.tipoEvento, tipoEvento))
				: eq(control.activo, true),
		);

	const definiciones: DefinicionControl[] = [];
	for (const fila of filas) {
		const compuestas = await db
			.select()
			.from(controlSenal)
			.where(eq(controlSenal.controlId, fila.id))
			.orderBy(asc(controlSenal.orden));
		definiciones.push(aDefinicion(fila, compuestas));
	}
	return definiciones;
}

function aEventoEvaluable(fila: typeof evento.$inferSelect): EventoEvaluable {
	return {
		id: fila.id,
		tipo: fila.tipo,
		fecha: fila.fecha,
		monto: fila.monto,
		proveedorRut: fila.proveedorRut,
		solicitanteRut: fila.solicitanteRut,
		aprobadorRut: fila.aprobadorRut,
		datos: fila.datos ?? {},
	};
}

function aProveedorEvaluable(
	fila: typeof proveedor.$inferSelect,
): ProveedorEvaluable {
	return {
		rut: fila.rut,
		razonSocial: fila.razonSocial,
		fechaConstitucion: fila.fechaConstitucion,
		flagPep: fila.flagPep,
		causasJudiciales: fila.causasJudiciales,
	};
}

function aPersonaEvaluable(
	fila: typeof persona.$inferSelect,
): PersonaEvaluable {
	return {
		rut: fila.rut,
		nombres: fila.nombres,
		apellidoPaterno: fila.apellidoPaterno,
		apellidoMaterno: fila.apellidoMaterno,
	};
}

export interface ResultadoEvaluacion {
	eventosEvaluados: number;
	alertasCreadas: number;
	alertaIds: string[];
}

/**
 * Scores a batch of eventos and persists an alerta — with its breakdown — for each one
 * that crosses its control's umbral.
 *
 * The breakdown is written at evaluation time and never recomputed at read time: the
 * auditor asks about the decision as it was made, and the definition may change after.
 */
export async function evaluarEventos(
	eventoIds: string[],
	definicionesDadas?: DefinicionControl[],
): Promise<ResultadoEvaluacion> {
	if (eventoIds.length === 0) {
		return { eventosEvaluados: 0, alertasCreadas: 0, alertaIds: [] };
	}

	const filas = await db
		.select()
		.from(evento)
		.where(inArray(evento.id, eventoIds));
	// Every active control: each one declares the evento type it watches, and the
	// loop below skips the ones that do not match.
	const definiciones = definicionesDadas ?? (await cargarDefinicionesActivas());
	const alertaIds: string[] = [];

	for (const fila of filas) {
		const eventoEvaluable = aEventoEvaluable(fila);

		const proveedorFila = fila.proveedorRut
			? await db.query.proveedor.findFirst({
					where: eq(proveedor.rut, fila.proveedorRut),
				})
			: undefined;
		const solicitanteFila = fila.solicitanteRut
			? await db.query.persona.findFirst({
					where: eq(persona.rut, fila.solicitanteRut),
				})
			: undefined;

		// Prior eventos for the same proveedor — what fraccionamiento and any future
		// aggregation senal read. Earlier than this evento, so scoring is deterministic
		// regardless of ingest order.
		const historialFilas = fila.proveedorRut
			? await db
					.select()
					.from(evento)
					.where(
						and(
							eq(evento.proveedorRut, fila.proveedorRut),
							lt(evento.fecha, fila.fecha),
						),
					)
					.orderBy(asc(evento.fecha))
			: [];

		const ctx: ContextoEvaluacion = {
			evento: eventoEvaluable,
			proveedor: proveedorFila ? aProveedorEvaluable(proveedorFila) : null,
			solicitante: solicitanteFila ? aPersonaEvaluable(solicitanteFila) : null,
			aprobador: null,
			historial: historialFilas.map(aEventoEvaluable),
			parametros: {},
		};

		for (const definicion of definiciones) {
			if (definicion.tipoEvento !== fila.tipo) continue;

			const resultado = puntuar(definicion, ctx);
			if (!resultado.superaUmbral) continue;

			const alertaId = crypto.randomUUID();
			await db.insert(alerta).values({
				id: alertaId,
				eventoId: fila.id,
				controlId: definicion.id,
				controlCodigo: definicion.codigo,
				controlVersion: definicion.version,
				definicionSnapshot: snapshotDefinicion(definicion),
				score: resultado.score,
				banda: resultado.banda,
				estado: "abierta",
			});

			let orden = 0;
			for (const contribucion of resultado.breakdown) {
				await db.insert(alertaSenal).values({
					id: crypto.randomUUID(),
					alertaId,
					senalCodigo: contribucion.codigo,
					disparo: contribucion.disparo,
					peso: contribucion.peso,
					contribucion: contribucion.contribucion,
					detalle: contribucion.detalle,
					datos: contribucion.datos ?? null,
					orden: orden++,
				});
			}

			alertaIds.push(alertaId);
		}
	}

	return {
		eventosEvaluados: filas.length,
		alertasCreadas: alertaIds.length,
		alertaIds,
	};
}

/**
 * Runs one control over every ingested evento of its type.
 *
 * Used after authoring or editing a control, so the demo can re-evaluate without
 * re-uploading. Evidence-preserving: it skips eventos that already carry an alerta from
 * this control **at this version**, so prior alertas are never deleted or rewritten.
 * Editing a control bumps its version, which is what makes a fresh run produce new
 * alertas alongside the old ones rather than instead of them.
 */
export async function evaluarControlSobreTodo(
	controlId: string,
): Promise<ResultadoEvaluacion> {
	const definicion = await cargarDefinicion(controlId);
	if (!definicion) {
		return { eventosEvaluados: 0, alertasCreadas: 0, alertaIds: [] };
	}

	const yaEvaluados = await db
		.select({ eventoId: alerta.eventoId })
		.from(alerta)
		.where(
			and(
				eq(alerta.controlId, controlId),
				eq(alerta.controlVersion, definicion.version),
			),
		);
	const omitir = new Set(yaEvaluados.map((f) => f.eventoId));

	const candidatos = await db
		.select({ id: evento.id })
		.from(evento)
		.where(eq(evento.tipo, definicion.tipoEvento));

	const pendientes = candidatos
		.map((c) => c.id)
		.filter((id) => !omitir.has(id));
	if (pendientes.length === 0) {
		return { eventosEvaluados: 0, alertasCreadas: 0, alertaIds: [] };
	}

	return evaluarEventos(pendientes, [definicion]);
}
