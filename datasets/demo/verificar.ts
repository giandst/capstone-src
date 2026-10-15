/**
 * Verifies the demo dataset against the engine and its ground-truth file, with no
 * database and no ingest code involved.
 *
 * This runs before the ingest path exists on purpose: it proves the dataset is correct
 * on its own terms, so a later failure in the slice is a failure of the slice and not of
 * the fixture. Re-run it whenever the CSV, the ground truth, or the weights change.
 *
 * Run: bun run datasets/demo/verificar.ts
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

interface FilaEsperada {
	id_compra: string;
	senales_esperadas: string[];
	score_esperado: number;
	banda_esperada: string;
	alerta_esperada: boolean;
	nota: string;
}

interface GroundTruth {
	control_evaluado: {
		codigo: string;
		delito: string;
		umbral_alerta: number;
		umbral_media: number;
		umbral_alta: number;
		pesos: Record<string, number>;
	};
	casos_plantados: Array<{
		caso: string;
		titulo: string;
		filas: FilaEsperada[];
	}>;
	filas_limpias: string[];
	resumen_esperado: Record<string, number>;
}

function parseCsv(texto: string): Array<Record<string, string>> {
	const lineas = texto.trim().split("\n");
	const cabeceras = lineas[0].split(",");
	return lineas.slice(1).map((linea) => {
		const celdas = linea.split(",");
		return Object.fromEntries(cabeceras.map((h, i) => [h, celdas[i] ?? ""]));
	});
}

const gt: GroundTruth = JSON.parse(
	await Bun.file(`${DIR}ground-truth-demo-v1.json`).text(),
);
const filas = parseCsv(await Bun.file(`${DIR}compras-demo-v1.csv`).text());

// The definition under test, mirrored from the seed so this script needs no database.
const definicion: DefinicionControl = {
	id: "control-cep-compras-01",
	codigo: gt.control_evaluado.codigo,
	nombre: "Favorecimiento de un oferente en compras",
	delito: "corrupcion_entre_particulares",
	tipoEvento: "compra",
	umbralAlerta: gt.control_evaluado.umbral_alerta,
	umbralMedia: gt.control_evaluado.umbral_media,
	umbralAlta: gt.control_evaluado.umbral_alta,
	parametros: {
		umbralAprobacion: 5_000_000,
		minimoOferentes: 2,
		maximoDiasConstitucion: 90,
		ventanaDias: 30,
		proporcionMinima: 0.8,
		minimoCompras: 3,
	},
	version: 1,
	senales: Object.entries(gt.control_evaluado.pesos).map(
		([codigo, peso], i) => ({
			codigo,
			peso,
			orden: i + 1,
		}),
	),
};

function aEvento(fila: Record<string, string>): EventoEvaluable {
	return {
		id: fila.id_compra,
		tipo: "compra",
		fecha: new Date(fila.fecha),
		monto: Number(fila.monto),
		proveedorRut: fila.rut_proveedor,
		solicitanteRut: fila.rut_solicitante,
		aprobadorRut: fila.rut_aprobador,
		datos: { n_oferentes: Number(fila.n_oferentes) },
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

const eventos = filas.map(aEvento);
const esperadoPorId = new Map<string, FilaEsperada>();
for (const caso of gt.casos_plantados) {
	for (const fila of caso.filas) esperadoPorId.set(fila.id_compra, fila);
}

let fallos = 0;
const resultados: Array<{
	id: string;
	score: number;
	banda: string;
	alerta: boolean;
	disparadas: string[];
}> = [];

for (const fila of filas) {
	const evento = aEvento(fila);
	// Prior eventos for the same proveedor — what fraccionamiento reads.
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

	const r = puntuar(definicion, ctx);
	const disparadas = r.breakdown.filter((c) => c.disparo).map((c) => c.codigo);
	resultados.push({
		id: fila.id_compra,
		score: r.score,
		banda: r.banda,
		alerta: r.superaUmbral,
		disparadas,
	});

	const esperado = esperadoPorId.get(fila.id_compra);

	if (esperado) {
		const problemas: string[] = [];
		if (Math.abs(r.score - esperado.score_esperado) > 1e-6) {
			problemas.push(`score ${r.score} != ${esperado.score_esperado}`);
		}
		if (r.banda !== esperado.banda_esperada) {
			problemas.push(`banda ${r.banda} != ${esperado.banda_esperada}`);
		}
		if (r.superaUmbral !== esperado.alerta_esperada) {
			problemas.push(`alerta ${r.superaUmbral} != ${esperado.alerta_esperada}`);
		}
		const esperadas = [...esperado.senales_esperadas].sort().join(",");
		if ([...disparadas].sort().join(",") !== esperadas) {
			problemas.push(
				`senales [${disparadas.join(", ")}] != [${esperado.senales_esperadas.join(", ")}]`,
			);
		}
		if (problemas.length) {
			fallos++;
			console.log(`✗ ${fila.id_compra}  ${problemas.join("; ")}`);
		} else {
			console.log(
				`✓ ${fila.id_compra}  score ${r.score}  ${r.banda}  ${r.superaUmbral ? "ALERTA" : "sin alerta"}`,
			);
		}
	} else if (r.superaUmbral) {
		// A clean row that raises an alerta is a false positive the fixture did not predict.
		fallos++;
		console.log(
			`✗ ${fila.id_compra}  FALSO POSITIVO: score ${r.score}, senales [${disparadas.join(", ")}]`,
		);
	}
}

const alertas = resultados.filter((r) => r.alerta);
const resumen = {
	filas_totales: filas.length,
	filas_plantadas: esperadoPorId.size,
	filas_limpias: gt.filas_limpias.length,
	alertas_esperadas: alertas.length,
	alertas_banda_alta: alertas.filter((r) => r.banda === "alta").length,
	alertas_banda_media: alertas.filter((r) => r.banda === "media").length,
};

console.log("\nResumen observado:");
for (const [clave, valor] of Object.entries(resumen)) {
	const esperado = gt.resumen_esperado[clave];
	const ok = esperado === undefined || esperado === valor;
	if (!ok) fallos++;
	console.log(
		`  ${ok ? "✓" : "✗"} ${clave}: ${valor}${ok ? "" : ` (esperado ${esperado})`}`,
	);
}

if (fallos > 0) {
	console.log(
		`\n${fallos} discrepancia(s) entre el dataset y su ground truth.`,
	);
	process.exit(1);
}
console.log("\nDataset conforme a su ground truth.");
