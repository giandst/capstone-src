/**
 * Measurement harness: runs the engine over an evaluation batch and scores it against a
 * ground truth held outside the ingested CSV.
 *
 * Reports **per control** and **per batch, never merged**. Merging the self-authored batch
 * with an independent one destroys the distinction that makes the evaluation credible
 * (evaluation-methodology.md).
 *
 * Run: bun run datasets/evaluacion/harness.ts [lote-b-ground-truth.json ...]
 */
import { puntuar } from "../../packages/api/src/motor/motor";
import type {
	ContextoEvaluacion,
	DefinicionControl,
	EventoEvaluable,
	PersonaEvaluable,
	ProveedorEvaluable,
} from "../../packages/api/src/motor/tipos";

const DIR = new URL(".", import.meta.url).pathname;

/** Mirrors the seeded definition so the harness needs no database. */
const DEFINICION: DefinicionControl = {
	id: "control-cep-compras-01",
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
		ventanaDias: 30,
		proporcionMinima: 0.8,
		minimoCompras: 3,
	},
	version: 1,
	senales: [
		{ codigo: "adjudicacion_sin_competencia", peso: 0.35, orden: 1 },
		{ codigo: "proveedor_recientemente_constituido", peso: 0.3, orden: 2 },
		{ codigo: "apellido_compartido_con_solicitante", peso: 0.2, orden: 3 },
		{ codigo: "fraccionamiento", peso: 0.15, orden: 4 },
	],
};

type Rol = "conducta" | "control_negativo" | "contexto";

interface FilaGT {
	id_compra: string | null;
	rol: Rol;
	es_conducta_tipica?: boolean;
	cubierta_por_diseno?: boolean;
	conducta?: string;
	sin_fila?: boolean;
	tipo_de_control?: string;
	nota?: string;
}

interface LoteGT {
	lote: string;
	nombre: string;
	dataset: string;
	filas: FilaGT[];
	limitacion_declarada: string;
	autoria?: Record<string, string>;
}

function parseCsv(texto: string): Array<Record<string, string>> {
	const lineas = texto.trim().split("\n");
	const cabeceras = lineas[0].split(",").map((h) => h.trim());
	return lineas.slice(1).map((linea) => {
		const celdas = linea.split(",");
		return Object.fromEntries(
			cabeceras.map((h, i) => [h, (celdas[i] ?? "").trim()]),
		);
	});
}

function aEvento(fila: Record<string, string>): EventoEvaluable {
	return {
		id: fila.id_compra,
		tipo: "compra",
		fecha: new Date(fila.fecha),
		monto: Number(fila.monto),
		proveedorRut: fila.rut_proveedor,
		solicitanteRut: fila.rut_solicitante,
		aprobadorRut: fila.rut_aprobador,
		datos: fila.n_oferentes ? { n_oferentes: Number(fila.n_oferentes) } : {},
	};
}

function aProveedor(fila: Record<string, string>): ProveedorEvaluable {
	return {
		rut: fila.rut_proveedor,
		razonSocial: fila.razon_social_proveedor,
		fechaConstitucion: fila.fecha_constitucion_proveedor
			? new Date(fila.fecha_constitucion_proveedor)
			: null,
		flagPep: fila.flag_pep === "1",
		causasJudiciales: Number(fila.causas_judiciales || 0),
	};
}

function aSolicitante(fila: Record<string, string>): PersonaEvaluable {
	return {
		rut: fila.rut_solicitante,
		nombres: fila.nombres_solicitante,
		apellidoPaterno: fila.apellido_paterno_solicitante,
		apellidoMaterno: fila.apellido_materno_solicitante || null,
	};
}

interface Medicion {
	id: string;
	rol: Rol;
	esConducta: boolean;
	cubierta: boolean;
	sinFila: boolean;
	alerta: boolean;
	score: number;
	banda: string;
	disparadas: string[];
	clase: "VP" | "FP" | "FN" | "VN";
}

async function medirLote(archivoGt: string) {
	const gt: LoteGT = JSON.parse(await Bun.file(`${DIR}${archivoGt}`).text());
	const filasCsv = parseCsv(await Bun.file(`${DIR}${gt.dataset}`).text());
	const eventos = filasCsv.map(aEvento);
	const porId = new Map(filasCsv.map((f) => [f.id_compra, f]));

	const mediciones: Medicion[] = [];

	for (const entrada of gt.filas) {
		if (entrada.rol === "contexto") continue;

		const esConducta = entrada.es_conducta_tipica === true;
		const cubierta = entrada.cubierta_por_diseno === true;

		// A conducta with no row has no data footprint at all. It cannot be scored, and it
		// counts as a miss on purpose: otherwise recall measures only what a CSV can hold.
		if (entrada.sin_fila || entrada.id_compra === null) {
			mediciones.push({
				id: "(sin rastro)",
				rol: entrada.rol,
				esConducta,
				cubierta,
				sinFila: true,
				alerta: false,
				score: 0,
				banda: "—",
				disparadas: [],
				clase: "FN",
			});
			continue;
		}

		const fila = porId.get(entrada.id_compra);
		if (!fila) {
			throw new Error(
				`${archivoGt}: la fila ${entrada.id_compra} no existe en ${gt.dataset}`,
			);
		}

		const evento = aEvento(fila);
		const historial = eventos.filter(
			(e) =>
				e.proveedorRut === evento.proveedorRut &&
				e.fecha.getTime() < evento.fecha.getTime(),
		);

		const ctx: ContextoEvaluacion = {
			evento,
			proveedor: aProveedor(fila),
			solicitante: aSolicitante(fila),
			aprobador: null,
			historial,
			parametros: {},
		};

		const r = puntuar(DEFINICION, ctx);
		const disparadas = r.breakdown
			.filter((c) => c.disparo)
			.map((c) => c.codigo);

		const clase: Medicion["clase"] = esConducta
			? r.superaUmbral
				? "VP"
				: "FN"
			: r.superaUmbral
				? "FP"
				: "VN";

		mediciones.push({
			id: entrada.id_compra,
			rol: entrada.rol,
			esConducta,
			cubierta,
			sinFila: false,
			alerta: r.superaUmbral,
			score: r.score,
			banda: r.banda,
			disparadas,
			clase,
		});
	}

	return { gt, mediciones };
}

function tasa(numerador: number, denominador: number): string {
	if (denominador === 0) return "n/a";
	return (numerador / denominador).toFixed(3);
}

function imprimirLote(gt: LoteGT, mediciones: Medicion[]) {
	console.log(`\n${"═".repeat(78)}`);
	console.log(`LOTE ${gt.lote} — ${gt.nombre}`);
	console.log(
		`control: ${DEFINICION.codigo} v${DEFINICION.version}  ·  umbral de alerta ${DEFINICION.umbralAlerta}`,
	);
	console.log("═".repeat(78));

	const conductas = mediciones.filter((m) => m.esConducta);
	const negativos = mediciones.filter((m) => m.rol === "control_negativo");

	console.log("\nCONDUCTAS TIPICAS");
	for (const m of conductas) {
		const marca = m.clase === "VP" ? "✓ detectada" : "✗ omitida  ";
		const cobertura = m.cubierta ? "cubierta  " : "NO cubierta";
		const senales = m.sinFila
			? "sin rastro en los datos"
			: m.disparadas.length
				? m.disparadas.join(", ")
				: "ninguna senal disparo";
		console.log(
			`  ${marca}  ${m.id.padEnd(13)} ${cobertura}  score ${m.score.toFixed(2)}  ${senales}`,
		);
	}

	console.log("\nCONTROLES NEGATIVOS");
	for (const m of negativos) {
		const marca = m.clase === "VN" ? "✓ silencio " : "✗ FALSO POS";
		const senales = m.disparadas.length ? m.disparadas.join(", ") : "ninguna";
		console.log(
			`  ${marca}  ${m.id.padEnd(13)} score ${m.score.toFixed(2)}  ${senales}`,
		);
	}

	const vp = mediciones.filter((m) => m.clase === "VP").length;
	const fp = mediciones.filter((m) => m.clase === "FP").length;
	const fn = mediciones.filter((m) => m.clase === "FN").length;
	const vn = mediciones.filter((m) => m.clase === "VN").length;

	const cubiertas = conductas.filter((m) => m.cubierta);
	const vpCubiertas = cubiertas.filter((m) => m.clase === "VP").length;

	// A senal fired but the score stayed under the umbral: the evidence existed and no
	// human was told. Distinct from "saw nothing", and it matters for a compliance system.
	const vistasSinAlerta = conductas.filter(
		(m) => !m.alerta && m.disparadas.length > 0,
	);

	console.log("\nMATRIZ");
	console.log(`  VP ${vp}   FP ${fp}   FN ${fn}   VN ${vn}`);

	const precision = tasa(vp, vp + fp);
	const recallTotal = tasa(vp, vp + fn);
	const recallCubierto = tasa(vpCubiertas, cubiertas.length);

	console.log("\nMETRICAS (por control)");
	console.log(`  precision                         ${precision}   VP/(VP+FP)`);
	console.log(
		`  recall sobre TODAS las conductas  ${recallTotal}   VP/(VP+FN) — la cifra honesta`,
	);
	console.log(
		`  recall sobre lo que el diseno cubre ${recallCubierto}   solo conductas con senal implementada`,
	);
	if (precision !== "n/a" && recallTotal !== "n/a") {
		const p = Number(precision);
		const rc = Number(recallTotal);
		const f1 = p + rc === 0 ? 0 : (2 * p * rc) / (p + rc);
		console.log(`  F1 (sobre el recall total)        ${f1.toFixed(3)}`);
	}

	if (vistasSinAlerta.length) {
		console.log(
			"\nVISTAS PERO NO ALERTADAS — la senal disparo y el score no alcanzo el umbral",
		);
		for (const m of vistasSinAlerta) {
			console.log(
				`  ${m.id.padEnd(13)} score ${m.score.toFixed(2)} < ${DEFINICION.umbralAlerta}  (${m.disparadas.join(", ")})`,
			);
		}
		console.log(
			"  La evidencia existe en la puntuacion y ninguna persona fue avisada.",
		);
	}

	const brecha = conductas.filter((m) => !m.cubierta);
	if (brecha.length) {
		console.log(
			"\nBRECHA ESTRUCTURAL — conductas que ninguna senal implementada lee",
		);
		for (const m of brecha) {
			console.log(
				`  ${m.id.padEnd(13)} ${m.sinFila ? "sin rastro observable" : "senal no implementada"}`,
			);
		}
	}

	console.log(`\nLIMITACION DECLARADA\n  ${gt.limitacion_declarada}`);
	if (gt.autoria?.separacion_NO_lograda) {
		console.log(
			`\nSEPARACION DE AUTORIA NO LOGRADA\n  ${gt.autoria.separacion_NO_lograda}`,
		);
	}
}

const archivos = process.argv.slice(2);
const objetivos = archivos.length ? archivos : ["lote-b-ground-truth.json"];

for (const archivo of objetivos) {
	const { gt, mediciones } = await medirLote(archivo);
	imprimirLote(gt, mediciones);
}

console.log(`\n${"═".repeat(78)}`);
console.log(
	"Los lotes se reportan por separado y NO se promedian: el lote autoconstruido",
);
console.log(
	"demuestra el mecanismo, el lote ciego de un tercero es el que tiene peso",
);
console.log("evidencial. Promediarlos destruye esa distincion.");
console.log("═".repeat(78));
