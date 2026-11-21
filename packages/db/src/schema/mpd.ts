import { relations, sql } from "drizzle-orm";
import {
	index,
	integer,
	primaryKey,
	real,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";

import { user } from "./auth";

// Domain vocabulary stays Spanish (senal, not signal). Identifiers and SQL names stay
// ASCII so no table name or column depends on a non-ASCII character; accents live in
// display strings, UI copy and documents instead.

const createdAt = () =>
	integer("created_at", { mode: "timestamp_ms" })
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
		.notNull();

export const DELITOS = [
	"corrupcion_entre_particulares",
	"lavado_de_activos",
] as const;
export const TIPOS_EVENTO = ["compra", "pago", "transferencia"] as const;
export const FAMILIAS_SENAL = ["intrinseca", "relacional"] as const;
export const BANDAS = ["baja", "media", "alta"] as const;

/** Terminal states are reached through `revision`, never by mutating an alerta in place. */
export const ESTADOS_ALERTA = [
	"abierta",
	"en_revision",
	"descartada",
	"escalada",
	"cerrada",
] as const;
export const ACCIONES_REVISION = [
	"revisar",
	"descartar",
	"escalar",
	"cerrar",
] as const;

// ---------------------------------------------------------------------------
// Entities. RUT is the entity-resolution join key, and would be the join key for
// every external Chilean source if enrichment were ever integrated.
// ---------------------------------------------------------------------------

export const proveedor = sqliteTable("proveedor", {
	rut: text("rut").primaryKey(),
	razonSocial: text("razon_social").notNull(),
	// Enrichment arrives as CSV columns this iteration. These columns hold the LATEST
	// value seen for this RUT: a re-ingesta overwrites them, so this row is current
	// and not history. The point-in-time record lives in `evento.filaOriginal`, which
	// keeps the row as received, and in `alertaSenal` (detalle and datos), which keeps
	// what was computed. The alerta detail reads from those, never from here — showing
	// today's enrichment beside a historical desglose puts two contradicting statements
	// on one screen.
	// A proper enrichment history table is trabajo futuro; it is only needed once
	// enrichment comes from an adapter instead of a column.
	fechaConstitucion: integer("fecha_constitucion", { mode: "timestamp_ms" }),
	flagPep: integer("flag_pep", { mode: "boolean" }).default(false).notNull(),
	causasJudiciales: integer("causas_judiciales").default(0).notNull(),
	enriquecidoEn: integer("enriquecido_en", { mode: "timestamp_ms" }),
	enriquecidoDesde: text("enriquecido_desde"),
	createdAt: createdAt(),
});

export const persona = sqliteTable("persona", {
	rut: text("rut").primaryKey(),
	nombres: text("nombres").notNull(),
	apellidoPaterno: text("apellido_paterno").notNull(),
	apellidoMaterno: text("apellido_materno"),
	cargo: text("cargo"),
	createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Layer 1 — Eventos. A different delito means a different evento type over the same
// machinery, so type-specific fields live in `datos` and are parsed at the boundary.
// ---------------------------------------------------------------------------

export const loteIngesta = sqliteTable(
	"lote_ingesta",
	{
		id: text("id").primaryKey(),
		nombreArchivo: text("nombre_archivo").notNull(),
		filasLeidas: integer("filas_leidas").notNull(),
		filasAceptadas: integer("filas_aceptadas").notNull(),
		// Named so an alerta can always be traced back to the batch it came from.
		actorId: text("actor_id").references(() => user.id),
		createdAt: createdAt(),
	},
	(table) => [index("lote_ingesta_created_idx").on(table.createdAt)],
);

export const evento = sqliteTable(
	"evento",
	{
		id: text("id").primaryKey(),
		tipo: text("tipo", { enum: TIPOS_EVENTO }).notNull(),
		fecha: integer("fecha", { mode: "timestamp_ms" }).notNull(),
		monto: real("monto").notNull(),
		proveedorRut: text("proveedor_rut").references(() => proveedor.rut),
		solicitanteRut: text("solicitante_rut").references(() => persona.rut),
		aprobadorRut: text("aprobador_rut").references(() => persona.rut),
		/** Type-specific payload (`n_oferentes` for a compra). Validated by Zod on ingest. */
		datos: text("datos", { mode: "json" })
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),
		/** The CSV row as received, so the evidence trail can show the original input. */
		filaOriginal: text("fila_original", { mode: "json" }).$type<
			Record<string, string>
		>(),
		loteId: text("lote_id").references(() => loteIngesta.id),
		createdAt: createdAt(),
	},
	(table) => [
		index("evento_tipo_fecha_idx").on(table.tipo, table.fecha),
		index("evento_proveedor_idx").on(table.proveedorRut),
		index("evento_lote_idx").on(table.loteId),
	],
);

// ---------------------------------------------------------------------------
// Layer 2 — Senales. Reusable detectors shared across controles. The row is the
// catalog entry read by the ficha; the detector itself is code registered by `codigo`.
// ---------------------------------------------------------------------------

export const senal = sqliteTable("senal", {
	codigo: text("codigo").primaryKey(),
	nombre: text("nombre").notNull(),
	descripcion: text("descripcion").notNull(),
	familia: text("familia", { enum: FAMILIAS_SENAL }).notNull(),
	/** What the detector reads — shown verbatim on the ficha del control. */
	lee: text("lee").notNull(),
	/**
	 * The evento type this senal reads, or NULL when it reads only generic fields
	 * (monto, fecha, counterparty) and therefore applies to any type.
	 *
	 * `fraccionamiento` is the case that forced this: it detects amounts split
	 * under a threshold, which is the same arithmetic on a compra as on a pago.
	 * One implementation serving a control bound to corrupcion entre particulares
	 * and another bound to lavado de activos is the architectural claim made
	 * concrete, so pinning it to a single type would have been wrong.
	 */
	tipoEvento: text("tipo_evento", { enum: TIPOS_EVENTO }),
	createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Layer 3 — Controles. Weighted compositions of senales bound to one delito.
// Everything a control does must be fully described by these rows: behaviour living
// anywhere else means D1 is broken.
// ---------------------------------------------------------------------------

export const control = sqliteTable(
	"control",
	{
		id: text("id").primaryKey(),
		codigo: text("codigo").notNull().unique(),
		nombre: text("nombre").notNull(),
		descripcion: text("descripcion"),
		delito: text("delito", { enum: DELITOS }).notNull(),
		tipoEvento: text("tipo_evento", { enum: TIPOS_EVENTO }).notNull(),
		/** Score at or above which an alerta is raised. */
		umbralAlerta: real("umbral_alerta").notNull(),
		/** Band cut points: >= media is media, >= alta is alta, below media is baja. */
		umbralMedia: real("umbral_media").notNull(),
		umbralAlta: real("umbral_alta").notNull(),
		/** Control-level parameters the detectors read (e.g. umbralAprobacion). */
		parametros: text("parametros", { mode: "json" })
			.$type<Record<string, number>>()
			.notNull()
			.default({}),
		version: integer("version").default(1).notNull(),
		activo: integer("activo", { mode: "boolean" }).default(true).notNull(),
		autoradoPor: text("autorado_por").references(() => user.id),
		createdAt: createdAt(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [
		index("control_delito_idx").on(table.delito),
		index("control_activo_idx").on(table.activo),
	],
);

export const controlSenal = sqliteTable(
	"control_senal",
	{
		controlId: text("control_id")
			.notNull()
			.references(() => control.id, { onDelete: "cascade" }),
		senalCodigo: text("senal_codigo")
			.notNull()
			.references(() => senal.codigo),
		peso: real("peso").notNull(),
		orden: integer("orden").default(0).notNull(),
	},
	(table) => [primaryKey({ columns: [table.controlId, table.senalCodigo] })],
);

// ---------------------------------------------------------------------------
// Alertas. The breakdown is persisted, never recomputed: an alerta must stay readable
// as the decision it was, even after its control definition changes.
// ---------------------------------------------------------------------------

export const alerta = sqliteTable(
	"alerta",
	{
		id: text("id").primaryKey(),
		eventoId: text("evento_id")
			.notNull()
			.references(() => evento.id),
		controlId: text("control_id")
			.notNull()
			.references(() => control.id),
		/** Denormalised so the alerta names the definition as it was when it ran. */
		controlCodigo: text("control_codigo").notNull(),
		controlVersion: integer("control_version").notNull(),
		/** The definition that actually ran, frozen. Point-in-time evidence. */
		definicionSnapshot: text("definicion_snapshot", { mode: "json" })
			.$type<Record<string, unknown>>()
			.notNull(),
		score: real("score").notNull(),
		banda: text("banda", { enum: BANDAS }).notNull(),
		estado: text("estado", { enum: ESTADOS_ALERTA })
			.default("abierta")
			.notNull(),
		createdAt: createdAt(),
	},
	(table) => [
		index("alerta_estado_idx").on(table.estado),
		index("alerta_evento_idx").on(table.eventoId),
		index("alerta_control_idx").on(table.controlId),
		index("alerta_banda_idx").on(table.banda),
	],
);

/** One row per senal evaluated — the persisted `breakdown[]`. Rows, not JSON, so the
 *  efectividad queries ("which senal fires most", "which never fires") stay cheap. */
export const alertaSenal = sqliteTable(
	"alerta_senal",
	{
		id: text("id").primaryKey(),
		alertaId: text("alerta_id")
			.notNull()
			.references(() => alerta.id, { onDelete: "cascade" }),
		senalCodigo: text("senal_codigo").notNull(),
		disparo: integer("disparo", { mode: "boolean" }).notNull(),
		peso: real("peso").notNull(),
		contribucion: real("contribucion").notNull(),
		/** Why it fired, in words — this is what the auditor reads. */
		detalle: text("detalle").notNull(),
		datos: text("datos", { mode: "json" }).$type<Record<string, unknown>>(),
		orden: integer("orden").default(0).notNull(),
	},
	(table) => [
		index("alerta_senal_alerta_idx").on(table.alertaId),
		index("alerta_senal_codigo_idx").on(table.senalCodigo),
	],
);

// ---------------------------------------------------------------------------
// Flujo del encargado. Append-only: the cierre con justificacion is the highest-value
// record in the system, so revisions are never updated or deleted.
// ---------------------------------------------------------------------------

export const revision = sqliteTable(
	"revision",
	{
		id: text("id").primaryKey(),
		alertaId: text("alerta_id")
			.notNull()
			.references(() => alerta.id, { onDelete: "cascade" }),
		accion: text("accion", { enum: ACCIONES_REVISION }).notNull(),
		/** Required on descartar and cerrar: proceeding despite a warning is the liability. */
		justificacion: text("justificacion"),
		actorId: text("actor_id")
			.notNull()
			.references(() => user.id),
		createdAt: createdAt(),
	},
	(table) => [
		index("revision_alerta_idx").on(table.alertaId),
		index("revision_actor_idx").on(table.actorId),
	],
);

export const caso = sqliteTable(
	"caso",
	{
		id: text("id").primaryKey(),
		alertaId: text("alerta_id")
			.notNull()
			.references(() => alerta.id),
		delito: text("delito", { enum: DELITOS }).notNull(),
		resumen: text("resumen").notNull(),
		abiertoPor: text("abierto_por")
			.notNull()
			.references(() => user.id),
		createdAt: createdAt(),
	},
	(table) => [index("caso_alerta_idx").on(table.alertaId)],
);

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const eventoRelations = relations(evento, ({ one, many }) => ({
	proveedor: one(proveedor, {
		fields: [evento.proveedorRut],
		references: [proveedor.rut],
	}),
	solicitante: one(persona, {
		fields: [evento.solicitanteRut],
		references: [persona.rut],
	}),
	aprobador: one(persona, {
		fields: [evento.aprobadorRut],
		references: [persona.rut],
	}),
	lote: one(loteIngesta, {
		fields: [evento.loteId],
		references: [loteIngesta.id],
	}),
	alertas: many(alerta),
}));

export const controlRelations = relations(control, ({ many }) => ({
	senales: many(controlSenal),
	alertas: many(alerta),
}));

export const controlSenalRelations = relations(controlSenal, ({ one }) => ({
	control: one(control, {
		fields: [controlSenal.controlId],
		references: [control.id],
	}),
	senal: one(senal, {
		fields: [controlSenal.senalCodigo],
		references: [senal.codigo],
	}),
}));

export const alertaRelations = relations(alerta, ({ one, many }) => ({
	evento: one(evento, { fields: [alerta.eventoId], references: [evento.id] }),
	control: one(control, {
		fields: [alerta.controlId],
		references: [control.id],
	}),
	breakdown: many(alertaSenal),
	revisiones: many(revision),
	casos: many(caso),
}));

export const alertaSenalRelations = relations(alertaSenal, ({ one }) => ({
	alerta: one(alerta, {
		fields: [alertaSenal.alertaId],
		references: [alerta.id],
	}),
}));

export const revisionRelations = relations(revision, ({ one }) => ({
	alerta: one(alerta, { fields: [revision.alertaId], references: [alerta.id] }),
	actor: one(user, { fields: [revision.actorId], references: [user.id] }),
}));

// ---------------------------------------------------------------------------
// Roles live in their own table rather than a column on `user`, because that
// schema belongs to Better-Auth and domain concerns are kept out of it.
//
// The three roles come from the derivation, not from invention:
//   encargado — the modelo's primary user (Ley 20.393 art. 4 letra a)
//   auditor   — evaluation by an independent third party, which art. 4 as
//               amended by Ley 21.595 makes a requirement, not an option
//   comite    — resolves escalated alertas, which answers the independence
//               problem: the encargado cannot close an alerta about the person
//               they report to
// ---------------------------------------------------------------------------

export const ROLES = ["encargado", "auditor", "comite"] as const;

export const perfil = sqliteTable("perfil", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	rol: text("rol", { enum: ROLES }).notNull(),
	createdAt: createdAt(),
});

export const perfilRelations = relations(perfil, ({ one }) => ({
	usuario: one(user, { fields: [perfil.userId], references: [user.id] }),
}));
