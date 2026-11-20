import { db } from "@capstone-src/db";
import {
	evento,
	loteIngesta,
	persona,
	proveedor,
} from "@capstone-src/db/schema/mpd";
import { z } from "zod";

import { parseCsv } from "./csv";

/**
 * Ingest of compras from a CSV. CSV only this iteration: any ERP is a partial sensor
 * anyway — a compra settled in cash leaves no trace in it — so the engine is kept
 * source-agnostic instead of betting the semester on someone else's API.
 */
const filaCompra = z.object({
	id_compra: z.string().min(1),
	fecha: z.string().min(1),
	monto: z.coerce.number().nonnegative(),
	rut_proveedor: z.string().min(1),
	razon_social_proveedor: z.string().min(1),
	// Enrichment travels as columns, so the senales relacionales run with zero integrations.
	fecha_constitucion_proveedor: z.string().optional().default(""),
	flag_pep: z.string().optional().default("0"),
	causas_judiciales: z.coerce.number().optional().default(0),
	// Procurement-process data, not enrichment: it reads the typical element of CP art. 287 bis.
	n_oferentes: z.coerce.number().int().optional(),
	rut_solicitante: z.string().optional().default(""),
	nombres_solicitante: z.string().optional().default(""),
	apellido_paterno_solicitante: z.string().optional().default(""),
	apellido_materno_solicitante: z.string().optional().default(""),
	rut_aprobador: z.string().optional().default(""),
	nombres_aprobador: z.string().optional().default(""),
	apellido_paterno_aprobador: z.string().optional().default(""),
	apellido_materno_aprobador: z.string().optional().default(""),
});

/**
 * A pago or transferencia leaving the organization. The derivation put the lavado
 * de activos trace here and not in compras: the exposure is an employee using the
 * organization as a vehicle, so the trace is in what goes out.
 *
 * The counterparty is stored in `proveedor` because that is the RUT-keyed entity
 * table; a payment recipient and a supplier are the same kind of entity.
 */
const filaPago = z.object({
	id_pago: z.string().min(1),
	fecha: z.string().min(1),
	monto: z.coerce.number().nonnegative(),
	rut_receptor: z.string().min(1),
	razon_social_receptor: z.string().min(1),
	fecha_constitucion_receptor: z.string().optional().default(""),
	flag_pep: z.string().optional().default("0"),
	causas_judiciales: z.coerce.number().optional().default(0),
	rut_solicitante: z.string().optional().default(""),
	nombres_solicitante: z.string().optional().default(""),
	apellido_paterno_solicitante: z.string().optional().default(""),
	apellido_materno_solicitante: z.string().optional().default(""),
	glosa: z.string().optional().default(""),
});

export interface ResultadoIngesta {
	loteId: string;
	filasLeidas: number;
	filasAceptadas: number;
	eventoIds: string[];
	rechazos: Array<{ fila: number; motivo: string }>;
}

function fechaONull(valor: string): Date | null {
	if (!valor) return null;
	const d = new Date(valor);
	return Number.isNaN(d.getTime()) ? null : d;
}

export async function ingerirCompras(
	nombreArchivo: string,
	contenido: string,
	actorId: string,
): Promise<ResultadoIngesta> {
	const filas = parseCsv(contenido);
	const rechazos: ResultadoIngesta["rechazos"] = [];
	const aceptadas: Array<{
		datos: z.infer<typeof filaCompra>;
		original: Record<string, string>;
	}> = [];

	filas.forEach((fila, indice) => {
		const parsed = filaCompra.safeParse(fila);
		if (!parsed.success) {
			rechazos.push({
				fila: indice + 2, // +2: 1-indexed, plus the header row
				motivo: parsed.error.issues
					.map((i) => `${i.path.join(".")}: ${i.message}`)
					.join("; "),
			});
			return;
		}
		if (!fechaONull(parsed.data.fecha)) {
			rechazos.push({
				fila: indice + 2,
				motivo: `fecha invalida: ${parsed.data.fecha}`,
			});
			return;
		}
		aceptadas.push({ datos: parsed.data, original: fila });
	});

	const loteId = crypto.randomUUID();
	const ahora = new Date();

	await db.insert(loteIngesta).values({
		id: loteId,
		nombreArchivo,
		filasLeidas: filas.length,
		filasAceptadas: aceptadas.length,
		actorId,
	});

	// Proveedores. Enrichment is stored point-in-time: what the source said when it was
	// read, with its provenance, because the auditor asks what was known on the day.
	const proveedores = new Map<string, typeof proveedor.$inferInsert>();
	for (const { datos } of aceptadas) {
		proveedores.set(datos.rut_proveedor, {
			rut: datos.rut_proveedor,
			razonSocial: datos.razon_social_proveedor,
			fechaConstitucion: fechaONull(datos.fecha_constitucion_proveedor),
			flagPep:
				datos.flag_pep === "1" || datos.flag_pep.toLowerCase() === "true",
			causasJudiciales: datos.causas_judiciales,
			enriquecidoEn: ahora,
			enriquecidoDesde: `CSV: ${nombreArchivo}`,
		});
	}
	for (const fila of proveedores.values()) {
		await db
			.insert(proveedor)
			.values(fila)
			.onConflictDoUpdate({ target: proveedor.rut, set: fila });
	}

	const personas = new Map<string, typeof persona.$inferInsert>();
	for (const { datos } of aceptadas) {
		if (datos.rut_solicitante) {
			personas.set(datos.rut_solicitante, {
				rut: datos.rut_solicitante,
				nombres: datos.nombres_solicitante,
				apellidoPaterno: datos.apellido_paterno_solicitante,
				apellidoMaterno: datos.apellido_materno_solicitante || null,
			});
		}
		if (datos.rut_aprobador) {
			personas.set(datos.rut_aprobador, {
				rut: datos.rut_aprobador,
				nombres: datos.nombres_aprobador,
				apellidoPaterno: datos.apellido_paterno_aprobador,
				apellidoMaterno: datos.apellido_materno_aprobador || null,
			});
		}
	}
	for (const fila of personas.values()) {
		await db
			.insert(persona)
			.values(fila)
			.onConflictDoUpdate({ target: persona.rut, set: fila });
	}

	const eventoIds: string[] = [];
	for (const { datos, original } of aceptadas) {
		const id = crypto.randomUUID();
		eventoIds.push(id);
		await db.insert(evento).values({
			id,
			tipo: "compra",
			fecha: fechaONull(datos.fecha) as Date,
			monto: datos.monto,
			proveedorRut: datos.rut_proveedor,
			solicitanteRut: datos.rut_solicitante || null,
			aprobadorRut: datos.rut_aprobador || null,
			datos:
				datos.n_oferentes === undefined
					? {}
					: { n_oferentes: datos.n_oferentes },
			// The row as received, so the evidence trail can show the original input.
			filaOriginal: original,
			loteId,
		});
	}

	return {
		loteId,
		filasLeidas: filas.length,
		filasAceptadas: aceptadas.length,
		eventoIds,
		rechazos,
	};
}

/**
 * Ingest of pagos. Deliberately a sibling of `ingerirCompras` rather than a
 * generalisation of it: the columns differ, and a single schema with everything
 * optional would accept a compras file as a pagos file and silently produce
 * eventos nobody asked for.
 */
export async function ingerirPagos(
	nombreArchivo: string,
	contenido: string,
	actorId: string,
): Promise<ResultadoIngesta> {
	const filas = parseCsv(contenido);
	const rechazos: ResultadoIngesta["rechazos"] = [];
	const aceptadas: Array<{
		datos: z.infer<typeof filaPago>;
		original: Record<string, string>;
	}> = [];

	filas.forEach((fila, indice) => {
		const parsed = filaPago.safeParse(fila);
		if (!parsed.success) {
			rechazos.push({
				fila: indice + 2,
				motivo: parsed.error.issues
					.map((i) => `${i.path.join(".")}: ${i.message}`)
					.join("; "),
			});
			return;
		}
		if (!fechaONull(parsed.data.fecha)) {
			rechazos.push({
				fila: indice + 2,
				motivo: `fecha invalida: ${parsed.data.fecha}`,
			});
			return;
		}
		aceptadas.push({ datos: parsed.data, original: fila });
	});

	const loteId = crypto.randomUUID();
	const ahora = new Date();

	await db.insert(loteIngesta).values({
		id: loteId,
		nombreArchivo,
		filasLeidas: filas.length,
		filasAceptadas: aceptadas.length,
		actorId,
	});

	const contrapartes = new Map<string, typeof proveedor.$inferInsert>();
	for (const { datos } of aceptadas) {
		contrapartes.set(datos.rut_receptor, {
			rut: datos.rut_receptor,
			razonSocial: datos.razon_social_receptor,
			fechaConstitucion: fechaONull(datos.fecha_constitucion_receptor),
			flagPep:
				datos.flag_pep === "1" || datos.flag_pep.toLowerCase() === "true",
			causasJudiciales: datos.causas_judiciales,
			enriquecidoEn: ahora,
			enriquecidoDesde: `CSV: ${nombreArchivo}`,
		});
	}
	for (const fila of contrapartes.values()) {
		await db
			.insert(proveedor)
			.values(fila)
			.onConflictDoUpdate({ target: proveedor.rut, set: fila });
	}

	const personas = new Map<string, typeof persona.$inferInsert>();
	for (const { datos } of aceptadas) {
		if (datos.rut_solicitante) {
			personas.set(datos.rut_solicitante, {
				rut: datos.rut_solicitante,
				nombres: datos.nombres_solicitante,
				apellidoPaterno: datos.apellido_paterno_solicitante,
				apellidoMaterno: datos.apellido_materno_solicitante || null,
			});
		}
	}
	for (const fila of personas.values()) {
		await db
			.insert(persona)
			.values(fila)
			.onConflictDoUpdate({ target: persona.rut, set: fila });
	}

	const eventoIds: string[] = [];
	for (const { datos, original } of aceptadas) {
		const id = crypto.randomUUID();
		eventoIds.push(id);
		await db.insert(evento).values({
			id,
			tipo: "pago",
			fecha: fechaONull(datos.fecha) as Date,
			monto: datos.monto,
			proveedorRut: datos.rut_receptor,
			solicitanteRut: datos.rut_solicitante || null,
			aprobadorRut: null,
			datos: datos.glosa ? { glosa: datos.glosa } : {},
			filaOriginal: original,
			loteId,
		});
	}

	return {
		loteId,
		filasLeidas: filas.length,
		filasAceptadas: aceptadas.length,
		eventoIds,
		rechazos,
	};
}
