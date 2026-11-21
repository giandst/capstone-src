import { db } from "@capstone-src/db";
import { user } from "@capstone-src/db/schema/auth";
import {
	alerta,
	alertaSenal,
	control,
	controlSenal,
	revision,
} from "@capstone-src/db/schema/mpd";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";

/**
 * Non-action, made visible.
 *
 * The rest of the system proves the modelo was watching. This proves what the
 * organization did about it, which is the half that Ley 20.393 art. 3 inc. 3
 * actually asks for: the defence is not having a modelo, it is having adopted
 * **and implemented** one.
 *
 * Every figure here is deliberately uncomfortable. A modelo de papel does not
 * fail by producing no alertas; it fails by producing them and resolving none,
 * or by resolving them all the same way without looking. These are the queries
 * an external evaluator would run first, so the platform runs them itself.
 */

const DIA_MS = 86_400_000;

export interface Efectividad {
	resumen: {
		alertasTotales: number;
		sinResolver: number;
		resueltas: number;
		tasaResolucion: number | null;
		antiguedadMaximaDias: number | null;
	};
	porActor: Array<{
		actorId: string;
		nombre: string;
		descartadas: number;
		cerradas: number;
		escaladas: number;
		total: number;
		/** Share of this actor's closures that were dismissals rather than cases. */
		tasaDescarte: number | null;
	}>;
	alertasEnvejecidas: Array<{
		id: string;
		score: number;
		banda: string;
		estado: string;
		diasAbierta: number;
	}>;
	controlesSinRevisar: Array<{
		codigo: string;
		nombre: string;
		delito: string;
		alertasEmitidas: number;
		alertasSinResolver: number;
	}>;
	senalesQueNuncaDisparan: Array<{ codigo: string; controles: number }>;
	justificacionesRepetidas: Array<{
		actorId: string;
		nombre: string;
		texto: string;
		veces: number;
	}>;
}

const SIN_RESOLVER = ["abierta", "en_revision", "escalada"] as const;

export async function calcularEfectividad(): Promise<Efectividad> {
	const ahora = Date.now();

	const alertas = await db
		.select({
			id: alerta.id,
			score: alerta.score,
			banda: alerta.banda,
			estado: alerta.estado,
			createdAt: alerta.createdAt,
			controlId: alerta.controlId,
		})
		.from(alerta);

	const pendientes = alertas.filter((a) =>
		SIN_RESOLVER.includes(a.estado as (typeof SIN_RESOLVER)[number]),
	);
	const resueltas = alertas.length - pendientes.length;

	const edades = pendientes.map((a) =>
		Math.floor((ahora - a.createdAt.getTime()) / DIA_MS),
	);

	// Quién resolvió qué. The dismissal rate is the figure that matters: an actor
	// who dismisses everything is not reviewing, and that is invisible in a count
	// of alertas alone.
	const porActorFilas = await db
		.select({
			actorId: revision.actorId,
			nombre: user.name,
			accion: revision.accion,
			n: count(),
		})
		.from(revision)
		.innerJoin(user, eq(revision.actorId, user.id))
		.where(inArray(revision.accion, ["descartar", "cerrar", "escalar"]))
		.groupBy(revision.actorId, user.name, revision.accion);

	const actores = new Map<string, Efectividad["porActor"][number]>();
	for (const f of porActorFilas) {
		const actual = actores.get(f.actorId) ?? {
			actorId: f.actorId,
			nombre: f.nombre,
			descartadas: 0,
			cerradas: 0,
			escaladas: 0,
			total: 0,
			tasaDescarte: null,
		};
		if (f.accion === "descartar") actual.descartadas += f.n;
		if (f.accion === "cerrar") actual.cerradas += f.n;
		if (f.accion === "escalar") actual.escaladas += f.n;
		actual.total += f.n;
		actores.set(f.actorId, actual);
	}
	for (const a of actores.values()) {
		a.tasaDescarte = a.total > 0 ? a.descartadas / a.total : null;
	}

	// Controles that emitted alertas nobody resolved. A control firing into a void
	// is worse than a control that never fires: it looks like coverage.
	const controles = await db
		.select({
			id: control.id,
			codigo: control.codigo,
			nombre: control.nombre,
			delito: control.delito,
		})
		.from(control)
		.where(eq(control.activo, true));

	const controlesSinRevisar = controles
		.map((c) => {
			const suyas = alertas.filter((a) => a.controlId === c.id);
			return {
				codigo: c.codigo,
				nombre: c.nombre,
				delito: c.delito,
				alertasEmitidas: suyas.length,
				alertasSinResolver: suyas.filter((a) =>
					SIN_RESOLVER.includes(a.estado as (typeof SIN_RESOLVER)[number]),
				).length,
			};
		})
		.filter((c) => c.alertasSinResolver > 0 || c.alertasEmitidas === 0)
		.sort((a, b) => b.alertasSinResolver - a.alertasSinResolver);

	// Señales composed by some control that have never fired in any alerta. Either
	// the organization is clean on that dimension, or the señal is miscalibrated —
	// the platform cannot tell which, so it reports the fact and says so.
	const compuestas = await db
		.select({ codigo: controlSenal.senalCodigo, n: count() })
		.from(controlSenal)
		.groupBy(controlSenal.senalCodigo);

	const disparadas = await db
		.select({ codigo: alertaSenal.senalCodigo })
		.from(alertaSenal)
		.where(eq(alertaSenal.disparo, true))
		.groupBy(alertaSenal.senalCodigo);

	const yaDispararon = new Set(disparadas.map((d) => d.codigo));
	const senalesQueNuncaDisparan = compuestas
		.filter((c) => !yaDispararon.has(c.codigo))
		.map((c) => ({ codigo: c.codigo, controles: c.n }));

	// The same justificación text reused across closures. One gerente closing many
	// alertas with identical wording is the signature of a rubber stamp, and this
	// is the meta-control over the override stream: the engine pointed at itself.
	const repetidas = await db
		.select({
			actorId: revision.actorId,
			nombre: user.name,
			texto: revision.justificacion,
			veces: count(),
		})
		.from(revision)
		.innerJoin(user, eq(revision.actorId, user.id))
		.where(
			and(
				inArray(revision.accion, ["descartar", "cerrar"]),
				sql`${revision.justificacion} is not null`,
			),
		)
		.groupBy(revision.actorId, user.name, revision.justificacion)
		.having(sql`count(*) > 1`)
		.orderBy(desc(count()));

	return {
		resumen: {
			alertasTotales: alertas.length,
			sinResolver: pendientes.length,
			resueltas,
			tasaResolucion: alertas.length > 0 ? resueltas / alertas.length : null,
			antiguedadMaximaDias: edades.length > 0 ? Math.max(...edades) : null,
		},
		porActor: [...actores.values()].sort((a, b) => b.total - a.total),
		alertasEnvejecidas: pendientes
			.map((a) => ({
				id: a.id,
				score: a.score,
				banda: a.banda,
				estado: a.estado,
				diasAbierta: Math.floor((ahora - a.createdAt.getTime()) / DIA_MS),
			}))
			.sort((a, b) => b.diasAbierta - a.diasAbierta)
			.slice(0, 10),
		controlesSinRevisar,
		senalesQueNuncaDisparan,
		justificacionesRepetidas: repetidas.map((r) => ({
			actorId: r.actorId,
			nombre: r.nombre,
			texto: r.texto ?? "",
			veces: r.veces,
		})),
	};
}
