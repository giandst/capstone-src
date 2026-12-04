import { db } from "@capstone-src/db";
import { user } from "@capstone-src/db/schema/auth";
import {
	alerta,
	alertaSenal,
	caso,
	control,
	controlSenal,
	DELITOS,
	evento,
	loteIngesta,
	perfil,
	persona,
	proveedor,
	revision,
	senal,
	TIPOS_EVENTO,
} from "@capstone-src/db/schema/mpd";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";

import {
	encargadoProcedure,
	lecturaProcedure,
	operativoProcedure,
	router,
} from "../index";
import { codigosRegistrados } from "../motor/senales";
import { calcularEfectividad } from "../mpd/efectividad";
import { evaluarControlSobreTodo, evaluarEventos } from "../mpd/evaluacion";
import { ingerirCompras, ingerirPagos } from "../mpd/ingesta";

/** Actions that may not be taken without a written reason. Proceeding despite a warning
 *  is where liability lives, so the justificacion is required, not optional. */
const EXIGE_JUSTIFICACION = new Set(["descartar", "cerrar", "escalar"]);

/** Shape of an authored control definition. The engine executes this structure unchanged,
 *  so the input schema and the engine's contract are deliberately the same shape. */
const entradaControl = z.object({
	codigo: z
		.string()
		.trim()
		.min(3)
		.max(60)
		.regex(/^[a-z0-9-]+$/, "Solo minusculas, numeros y guiones."),
	nombre: z.string().trim().min(3).max(140),
	descripcion: z.string().trim().max(1000).optional(),
	delito: z.enum(DELITOS),
	tipoEvento: z.enum(TIPOS_EVENTO),
	umbralAlerta: z.number().min(0).max(1),
	umbralMedia: z.number().min(0).max(1),
	umbralAlta: z.number().min(0).max(1),
	parametros: z.record(z.string(), z.number()).default({}),
	senales: z
		.array(
			z.object({
				codigo: z.string().min(1),
				peso: z.number().positive().max(1),
			}),
		)
		.min(1, "Un control debe componer al menos una senal."),
});

/**
 * Refuses a definition the engine could not execute meaningfully. A malformed control
 * must never reach the engine: it would still produce an auditable result, which is worse
 * than a rejection because it would look like a real evaluation.
 */
function validarDefinicion(input: z.infer<typeof entradaControl>) {
	const problemas: string[] = [];

	if (input.umbralMedia > input.umbralAlta) {
		problemas.push(
			"El umbral de banda media no puede ser mayor que el de banda alta.",
		);
	}

	const registrados = new Set(codigosRegistrados());
	const desconocidas = input.senales
		.map((s) => s.codigo)
		.filter((c) => !registrados.has(c));
	if (desconocidas.length) {
		problemas.push(
			`El motor no tiene detector para: ${desconocidas.join(", ")}. Un control no puede componer una senal que no se puede ejecutar.`,
		);
	}

	const vistas = new Set<string>();
	for (const s of input.senales) {
		if (vistas.has(s.codigo)) {
			problemas.push(`La senal "${s.codigo}" esta repetida.`);
		}
		vistas.add(s.codigo);
	}

	const pesoTotal = input.senales.reduce((t, s) => t + s.peso, 0);
	if (pesoTotal <= 0) {
		problemas.push("La suma de los pesos debe ser positiva.");
	}

	// A control whose strongest senal cannot reach the umbral alone is legitimate; one
	// where no senal at all could contribute enough to matter is a configuration mistake.
	const pesoMayor = Math.max(...input.senales.map((s) => s.peso));
	if (pesoTotal > 0 && pesoMayor / pesoTotal < 0.01) {
		problemas.push(
			"Los pesos son demasiado dispares: ninguna senal aporta de forma significativa.",
		);
	}

	if (problemas.length) {
		throw new TRPCError({ code: "BAD_REQUEST", message: problemas.join(" ") });
	}
}

export const mpdRouter = router({
	ingesta: router({
		subir: encargadoProcedure
			.input(
				z.object({
					nombreArchivo: z.string().min(1),
					contenido: z.string().min(1),
					// Each evento type has its own column layout, so the caller says which
					// one it is instead of the server guessing from the headers.
					tipo: z.enum(["compra", "pago"]).default("compra"),
				}),
			)
			.mutation(async ({ ctx, input }) => {
				const ingerir = input.tipo === "pago" ? ingerirPagos : ingerirCompras;
				const ingesta = await ingerir(
					input.nombreArchivo,
					input.contenido,
					ctx.session.user.id,
				);
				// Scoring runs in the same call, so an upload yields alertas with no second step.
				const evaluacion = await evaluarEventos(ingesta.eventoIds);
				return { ...ingesta, ...evaluacion };
			}),

		lotes: lecturaProcedure.query(() =>
			db
				.select()
				.from(loteIngesta)
				.orderBy(desc(loteIngesta.createdAt))
				.limit(20),
		),
	}),

	alertas: router({
		/** The queue the encargado de cumplimiento works from. */
		listar: lecturaProcedure
			.input(
				z
					.object({
						estado: z
							.enum([
								"abierta",
								"en_revision",
								"descartada",
								"escalada",
								"cerrada",
							])
							.optional(),
						banda: z.enum(["baja", "media", "alta"]).optional(),
					})
					.optional(),
			)
			.query(async ({ ctx, input }) => {
				const filtros = [
					input?.estado ? eq(alerta.estado, input.estado) : undefined,
					input?.banda ? eq(alerta.banda, input.banda) : undefined,
				].filter((f): f is ReturnType<typeof eq> => f !== undefined);

				// El comité de ética interviene sobre lo escalado y nada más. Darle la
				// cola completa le mostraría casos que no le competen, incluidos los que
				// el encargado todavía está trabajando. Ve lo escalado y lo que él mismo
				// resolvió, que es su propio historial.
				if (ctx.rol === "comite") {
					const suyas = await db
						.selectDistinct({ alertaId: revision.alertaId })
						.from(revision)
						.innerJoin(perfil, eq(revision.actorId, perfil.userId))
						.where(eq(perfil.rol, "comite"));
					const ids = suyas.map((f) => f.alertaId);

					filtros.push(
						(ids.length > 0
							? or(eq(alerta.estado, "escalada"), inArray(alerta.id, ids))
							: eq(alerta.estado, "escalada")) as ReturnType<typeof eq>,
					);
				}

				const filas = await db
					.select({
						id: alerta.id,
						score: alerta.score,
						banda: alerta.banda,
						estado: alerta.estado,
						createdAt: alerta.createdAt,
						controlCodigo: alerta.controlCodigo,
						controlNombre: control.nombre,
						delito: control.delito,
						eventoId: evento.id,
						eventoFecha: evento.fecha,
						eventoMonto: evento.monto,
						proveedorRazonSocial: proveedor.razonSocial,
						proveedorRut: proveedor.rut,
					})
					.from(alerta)
					.innerJoin(control, eq(alerta.controlId, control.id))
					.innerJoin(evento, eq(alerta.eventoId, evento.id))
					.leftJoin(proveedor, eq(evento.proveedorRut, proveedor.rut))
					.where(filtros.length ? and(...filtros) : undefined)
					// Highest score first: the queue should lead with what most deserves attention.
					.orderBy(desc(alerta.score), desc(alerta.createdAt));

				return filas;
			}),

		/**
		 * The alerta as it was decided: the persisted breakdown, plus the ficha rendered
		 * from the frozen snapshot of the definition that actually ran.
		 */
		detalle: lecturaProcedure
			.input(z.object({ id: z.string().min(1) }))
			.query(async ({ ctx, input }) => {
				const cabecera = await db
					.select({
						id: alerta.id,
						score: alerta.score,
						banda: alerta.banda,
						estado: alerta.estado,
						createdAt: alerta.createdAt,
						eventoId: alerta.eventoId,
						controlId: alerta.controlId,
						controlCodigo: alerta.controlCodigo,
						controlVersion: alerta.controlVersion,
						definicionSnapshot: alerta.definicionSnapshot,
						controlNombre: control.nombre,
						controlDescripcion: control.descripcion,
						delito: control.delito,
					})
					.from(alerta)
					.innerJoin(control, eq(alerta.controlId, control.id))
					.where(eq(alerta.id, input.id))
					.limit(1);

				if (cabecera.length === 0) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Alerta no encontrada",
					});
				}

				const fila = cabecera[0];
				if (!fila) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Alerta no encontrada",
					});
				}

				// La misma competencia que en la cola: sin esto, el comité alcanzaría por
				// URL directa una alerta que la cola no le muestra.
				if (ctx.rol === "comite" && fila.estado !== "escalada") {
					const intervino = await db
						.select({ id: revision.id })
						.from(revision)
						.innerJoin(perfil, eq(revision.actorId, perfil.userId))
						.where(
							and(eq(revision.alertaId, input.id), eq(perfil.rol, "comite")),
						)
						.limit(1);

					if (intervino.length === 0) {
						throw new TRPCError({
							code: "FORBIDDEN",
							message:
								"El comité de ética accede a las alertas escaladas y a las que ha resuelto.",
						});
					}
				}

				const eventoFila = await db
					.select({
						id: evento.id,
						fecha: evento.fecha,
						monto: evento.monto,
						tipo: evento.tipo,
						datos: evento.datos,
						filaOriginal: evento.filaOriginal,
						proveedorRut: proveedor.rut,
						proveedorRazonSocial: proveedor.razonSocial,
						proveedorFechaConstitucion: proveedor.fechaConstitucion,
						proveedorFlagPep: proveedor.flagPep,
						proveedorCausasJudiciales: proveedor.causasJudiciales,
						proveedorEnriquecidoEn: proveedor.enriquecidoEn,
						proveedorEnriquecidoDesde: proveedor.enriquecidoDesde,
					})
					.from(evento)
					.leftJoin(proveedor, eq(evento.proveedorRut, proveedor.rut))
					.where(eq(evento.id, fila.eventoId))
					.limit(1);

				const solicitante = await solicitanteDe(input.id);

				// El enriquecimiento que se muestra es el del MOMENTO de la evaluacion,
				// tomado de la fila original del archivo, y no el que tiene hoy la fila
				// del proveedor: esa se sobreescribe en cada ingesta. Mostrar el actual
				// junto a un desglose historico pone dos afirmaciones contradictorias en
				// la misma pantalla, y la que un auditor necesita es la del dia.
				const fuente = (eventoFila[0]?.filaOriginal ?? {}) as Record<
					string,
					string
				>;
				const fecha = (v?: string) => {
					if (!v) return null;
					const d = new Date(v);
					return Number.isNaN(d.getTime()) ? null : d;
				};
				const enriquecimientoAlMomento = {
					razonSocial:
						fuente.razon_social_proveedor ??
						fuente.razon_social_receptor ??
						eventoFila[0]?.proveedorRazonSocial ??
						null,
					fechaConstitucion:
						fecha(fuente.fecha_constitucion_proveedor) ??
						fecha(fuente.fecha_constitucion_receptor),
					flagPep: fuente.flag_pep
						? fuente.flag_pep === "1" ||
							fuente.flag_pep.toLowerCase() === "true"
						: null,
					causasJudiciales: fuente.causas_judiciales
						? Number(fuente.causas_judiciales)
						: null,
					// Si el archivo no traia la columna, se dice en lugar de rellenar con
					// el valor de hoy.
					desdeFilaOriginal: Object.keys(fuente).length > 0,
				};

				// Persisted, not recomputed. Joined to the senal catalog so the detail can show
				// what each detector reads without duplicating that text.
				const breakdown = await db
					.select({
						senalCodigo: alertaSenal.senalCodigo,
						disparo: alertaSenal.disparo,
						peso: alertaSenal.peso,
						contribucion: alertaSenal.contribucion,
						detalle: alertaSenal.detalle,
						datos: alertaSenal.datos,
						orden: alertaSenal.orden,
						senalNombre: senal.nombre,
						senalFamilia: senal.familia,
						senalLee: senal.lee,
						senalDescripcion: senal.descripcion,
					})
					.from(alertaSenal)
					.leftJoin(senal, eq(alertaSenal.senalCodigo, senal.codigo))
					.where(eq(alertaSenal.alertaId, input.id))
					.orderBy(asc(alertaSenal.orden));

				// CAP-9: cada acción registrada nombra a quien la hizo. El id del actor
				// está guardado desde el principio, pero un id no responde «quién
				// revisó esto», que es la pregunta que el rastro existe para contestar.
				// El rol va junto al nombre porque la independencia entre el encargado
				// y el comité sólo se lee si se ve con qué rol actuó cada uno.
				const revisiones = await db
					.select({
						id: revision.id,
						alertaId: revision.alertaId,
						accion: revision.accion,
						justificacion: revision.justificacion,
						createdAt: revision.createdAt,
						actorId: revision.actorId,
						actorNombre: user.name,
						actorRol: perfil.rol,
					})
					.from(revision)
					.leftJoin(user, eq(revision.actorId, user.id))
					.leftJoin(perfil, eq(revision.actorId, perfil.userId))
					.where(eq(revision.alertaId, input.id))
					.orderBy(asc(revision.createdAt));

				const casos = await db
					.select({
						id: caso.id,
						delito: caso.delito,
						resumen: caso.resumen,
						createdAt: caso.createdAt,
						abiertoPorNombre: user.name,
						abiertoPorRol: perfil.rol,
					})
					.from(caso)
					.leftJoin(user, eq(caso.abiertoPor, user.id))
					.leftJoin(perfil, eq(caso.abiertoPor, perfil.userId))
					.where(eq(caso.alertaId, input.id));

				return {
					alerta: fila,
					evento: eventoFila[0] ?? null,
					enriquecimientoAlMomento,
					solicitante,
					breakdown,
					revisiones,
					casos,
				};
			}),

		/**
		 * The flujo del encargado. A human always decides: the system records the decision,
		 * it never determines anything by itself.
		 */
		revisar: operativoProcedure
			.input(
				z.object({
					alertaId: z.string().min(1),
					accion: z.enum(["revisar", "descartar", "escalar", "cerrar"]),
					justificacion: z.string().trim().optional(),
				}),
			)
			.mutation(async ({ ctx, input }) => {
				const existente = await db.query.alerta.findFirst({
					where: eq(alerta.id, input.alertaId),
				});
				if (!existente) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Alerta no encontrada",
					});
				}

				if (EXIGE_JUSTIFICACION.has(input.accion) && !input.justificacion) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: `La accion "${input.accion}" exige una justificacion escrita.`,
					});
				}

				// Independence. An escalated alerta left the encargado de cumplimiento's
				// reach deliberately: the typical case is an alerta about the person they
				// report to, which they cannot resolve without a conflict of interest.
				// From that point only the comité de ética closes or dismisses it.
				const esCierre =
					input.accion === "cerrar" || input.accion === "descartar";
				if (
					existente.estado === "escalada" &&
					esCierre &&
					ctx.rol !== "comite"
				) {
					throw new TRPCError({
						code: "FORBIDDEN",
						message:
							"Esta alerta fue escalada: solo el comité de ética puede resolverla. " +
							"La separación existe para el caso en que el encargado de cumplimiento " +
							"no puede decidir de forma independiente.",
					});
				}

				// The comité acts on escalated alertas; routine review belongs to the
				// encargado de cumplimiento.
				if (ctx.rol === "comite" && existente.estado !== "escalada") {
					throw new TRPCError({
						code: "FORBIDDEN",
						message:
							"El comité de ética resuelve alertas escaladas. Esta alerta está " +
							`en estado "${existente.estado}" y la trabaja el encargado de cumplimiento.`,
					});
				}

				// Append-only: the cierre con justificacion is evidence and is never rewritten.
				await db.insert(revision).values({
					id: crypto.randomUUID(),
					alertaId: input.alertaId,
					accion: input.accion,
					justificacion: input.justificacion ?? null,
					actorId: ctx.session.user.id,
				});

				const nuevoEstado = {
					revisar: "en_revision",
					descartar: "descartada",
					escalar: "escalada",
					cerrar: "cerrada",
				}[input.accion] as
					| "en_revision"
					| "descartada"
					| "escalada"
					| "cerrada";

				await db
					.update(alerta)
					.set({ estado: nuevoEstado })
					.where(eq(alerta.id, input.alertaId));

				return { alertaId: input.alertaId, estado: nuevoEstado };
			}),
	}),

	casos: router({
		/** Promotion to caso: the escalation an alerta earns when the encargado judges it real. */
		crear: operativoProcedure
			.input(
				z.object({
					alertaId: z.string().min(1),
					resumen: z.string().trim().min(1),
				}),
			)
			.mutation(async ({ ctx, input }) => {
				const existente = await db
					.select({
						id: alerta.id,
						controlId: alerta.controlId,
						delito: control.delito,
					})
					.from(alerta)
					.innerJoin(control, eq(alerta.controlId, control.id))
					.where(eq(alerta.id, input.alertaId))
					.limit(1);

				if (existente.length === 0) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Alerta no encontrada",
					});
				}

				const origen = existente[0];
				if (!origen) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Alerta no encontrada",
					});
				}

				const casoId = crypto.randomUUID();
				await db.insert(caso).values({
					id: casoId,
					alertaId: input.alertaId,
					delito: origen.delito,
					resumen: input.resumen,
					abiertoPor: ctx.session.user.id,
				});

				return { casoId };
			}),

		listar: lecturaProcedure.query(() =>
			db
				.select({
					id: caso.id,
					alertaId: caso.alertaId,
					delito: caso.delito,
					resumen: caso.resumen,
					createdAt: caso.createdAt,
					score: alerta.score,
					banda: alerta.banda,
					estadoAlerta: alerta.estado,
					abiertoPorNombre: user.name,
					abiertoPorRol: perfil.rol,
				})
				.from(caso)
				.innerJoin(alerta, eq(caso.alertaId, alerta.id))
				.leftJoin(user, eq(caso.abiertoPor, user.id))
				.leftJoin(perfil, eq(caso.abiertoPor, perfil.userId))
				.orderBy(desc(caso.createdAt)),
		),
	}),

	/**
	 * Non-action, made visible. Read access for all three roles: the auditor is
	 * precisely who this is for.
	 */
	efectividad: lecturaProcedure.query(() => calcularEfectividad()),

	controles: router({
		/** The senal library the authoring form picks from. Only codigos the engine can
		 *  actually execute are offered. */
		catalogoSenales: encargadoProcedure.query(async () => {
			const registrados = new Set(codigosRegistrados());
			const filas = await db.select().from(senal).orderBy(asc(senal.nombre));
			return filas
				.filter((f) => registrados.has(f.codigo))
				.map((f) => ({ ...f, ejecutable: true }));
		}),

		crear: encargadoProcedure
			.input(entradaControl)
			.mutation(async ({ ctx, input }) => {
				validarDefinicion(input);

				const existente = await db.query.control.findFirst({
					where: eq(control.codigo, input.codigo),
				});
				if (existente) {
					throw new TRPCError({
						code: "CONFLICT",
						message: `Ya existe un control con el codigo "${input.codigo}".`,
					});
				}

				const id = crypto.randomUUID();
				await db.insert(control).values({
					id,
					codigo: input.codigo,
					nombre: input.nombre,
					descripcion: input.descripcion ?? null,
					delito: input.delito,
					tipoEvento: input.tipoEvento,
					umbralAlerta: input.umbralAlerta,
					umbralMedia: input.umbralMedia,
					umbralAlta: input.umbralAlta,
					parametros: input.parametros,
					version: 1,
					activo: true,
					autoradoPor: ctx.session.user.id,
				});

				let orden = 0;
				for (const s of input.senales) {
					await db.insert(controlSenal).values({
						controlId: id,
						senalCodigo: s.codigo,
						peso: s.peso,
						orden: orden++,
					});
				}

				return { id, codigo: input.codigo, version: 1 };
			}),

		/** Editing bumps the version, so prior alertas keep naming the definition that
		 *  actually produced them and a re-run adds alertas instead of replacing them. */
		actualizar: encargadoProcedure
			.input(entradaControl.extend({ id: z.string().min(1) }))
			.mutation(async ({ input }) => {
				validarDefinicion(input);

				const existente = await db.query.control.findFirst({
					where: eq(control.id, input.id),
				});
				if (!existente) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Control no encontrado",
					});
				}

				await db
					.update(control)
					.set({
						nombre: input.nombre,
						descripcion: input.descripcion ?? null,
						delito: input.delito,
						tipoEvento: input.tipoEvento,
						umbralAlerta: input.umbralAlerta,
						umbralMedia: input.umbralMedia,
						umbralAlta: input.umbralAlta,
						parametros: input.parametros,
						version: existente.version + 1,
					})
					.where(eq(control.id, input.id));

				await db
					.delete(controlSenal)
					.where(eq(controlSenal.controlId, input.id));
				let orden = 0;
				for (const s of input.senales) {
					await db.insert(controlSenal).values({
						controlId: input.id,
						senalCodigo: s.codigo,
						peso: s.peso,
						orden: orden++,
					});
				}

				return { id: input.id, version: existente.version + 1 };
			}),

		/** Re-runs one control over every ingested evento of its type. This is what makes
		 *  "author a control and watch a new caso appear" true without re-uploading. */
		reevaluar: encargadoProcedure
			.input(z.object({ controlId: z.string().min(1) }))
			.mutation(({ input }) => evaluarControlSobreTodo(input.controlId)),

		listar: lecturaProcedure.query(() =>
			db.select().from(control).orderBy(asc(control.codigo)),
		),

		/**
		 * The ficha del control — the auditor-readable rendering of the same declarative
		 * definition the engine executes. One artifact, two renderings; a second
		 * representation of a control anywhere in the system would be a defect.
		 */
		ficha: lecturaProcedure
			.input(z.object({ codigo: z.string().min(1) }))
			.query(async ({ input }) => {
				const fila = await db.query.control.findFirst({
					where: eq(control.codigo, input.codigo),
				});
				if (!fila) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Control no encontrado",
					});
				}

				const senales = await db
					.select({
						codigo: controlSenal.senalCodigo,
						peso: controlSenal.peso,
						orden: controlSenal.orden,
						nombre: senal.nombre,
						descripcion: senal.descripcion,
						familia: senal.familia,
						lee: senal.lee,
					})
					.from(controlSenal)
					.leftJoin(senal, eq(controlSenal.senalCodigo, senal.codigo))
					.where(eq(controlSenal.controlId, fila.id))
					.orderBy(asc(controlSenal.orden));

				const alertasEmitidas = await db
					.select({
						id: alerta.id,
						score: alerta.score,
						banda: alerta.banda,
						estado: alerta.estado,
					})
					.from(alerta)
					.where(eq(alerta.controlId, fila.id))
					.orderBy(desc(alerta.score));

				return { control: fila, senales, alertasEmitidas };
			}),
	}),
});

async function solicitanteDe(alertaId: string) {
	const filas = await db
		.select({
			rut: persona.rut,
			nombres: persona.nombres,
			apellidoPaterno: persona.apellidoPaterno,
			apellidoMaterno: persona.apellidoMaterno,
		})
		.from(alerta)
		.innerJoin(evento, eq(alerta.eventoId, evento.id))
		.innerJoin(persona, eq(evento.solicitanteRut, persona.rut))
		.where(eq(alerta.id, alertaId))
		.limit(1);
	return filas[0] ?? null;
}
