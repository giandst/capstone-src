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
