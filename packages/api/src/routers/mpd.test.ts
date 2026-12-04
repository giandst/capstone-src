/**
 * Integration tests over the router, without HTTP.
 *
 * These cover what was until now only verified by hand against a running
 * executable: the role gates, the independence rule, the validations that must
 * reject, and the ingesta-to-cierre path. Twenty-odd manual checks with no
 * regression protection is how a subtle rule breaks silently — the independence
 * rule in particular depends on the alerta's estado, so it is not visible in a
 * type signature.
 *
 * A real SQLite file is used rather than a mock: the queries are the thing under
 * test, and a mocked database would only prove the mocks agree with themselves.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const RUTA_DB = `${import.meta.dir}/../../../../packages/db/prueba-integracion.db`;

// Set before importing anything that reads it: the db module resolves the URL at
// module load.
process.env.DATABASE_URL = `file:${RUTA_DB}`;
process.env.BETTER_AUTH_SECRET ??=
	"prueba-integracion-secreto-de-32-caracteres";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.CORS_ORIGIN ??= "http://localhost:3000";

type Rol = "encargado" | "comite" | "auditor";

// `rol` admite null a propósito: una cuenta sin perfil es un caso que hay que
// poder probar, no uno que el tipo deba impedir expresar.
// biome-ignore lint/suspicious/noExplicitAny: el caller se tipa en tiempo de ejecución
let llamar: (rol: Rol | null, actor?: string) => any;
// biome-ignore lint/suspicious/noExplicitAny: filas de la base en las aserciones
let db: any;
// biome-ignore lint/suspicious/noExplicitAny: tablas del esquema
let schema: any;
let rolDeUsuario: (userId: string) => Promise<Rol | null>;

const CSV_COMPRAS = [
	"id_compra,fecha,monto,rut_proveedor,razon_social_proveedor,fecha_constitucion_proveedor,flag_pep,causas_judiciales,n_oferentes,rut_solicitante,nombres_solicitante,apellido_paterno_solicitante,apellido_materno_solicitante,rut_aprobador,nombres_aprobador,apellido_paterno_aprobador,apellido_materno_aprobador",
	// Cuatro señales a la vez: adjudicación única, proveedor nuevo, apellido
	// compartido y la tercera compra bajo el umbral.
	"T-1,2026-08-25,4850000,77.812.455-9,Comercial Muñoz Hermanos Ltda,2026-08-20,0,0,1,12.345.678-9,Carlos Alberto,Muñoz,Rojas,11.445.778-3,Patricio,Valenzuela,Díaz",
	"T-2,2026-09-02,4620000,77.812.455-9,Comercial Muñoz Hermanos Ltda,2026-08-20,0,0,1,12.345.678-9,Carlos Alberto,Muñoz,Rojas,11.445.778-3,Patricio,Valenzuela,Díaz",
	"T-3,2026-09-10,4780000,77.812.455-9,Comercial Muñoz Hermanos Ltda,2026-08-20,0,0,1,12.345.678-9,Carlos Alberto,Muñoz,Rojas,11.445.778-3,Patricio,Valenzuela,Díaz",
	// Limpia: competitiva, proveedor antiguo, sin vínculo.
	"T-4,2026-09-12,1200000,76.111.222-3,Distribuidora Andes SpA,2011-04-12,0,0,4,15.332.887-1,María Paz,Herrera,Vidal,11.445.778-3,Patricio,Valenzuela,Díaz",
].join("\n");

beforeAll(async () => {
	for (const sufijo of ["", "-wal", "-shm"]) {
		if (existsSync(RUTA_DB + sufijo)) rmSync(RUTA_DB + sufijo);
	}

	// El esquema se crea con el mismo generador que usa el proyecto.
	const { $ } = await import("bun");
	await $`bunx drizzle-kit push --dialect sqlite --schema ./src/schema --url ${`file:${RUTA_DB}`} --force`
		.cwd(`${import.meta.dir}/../../../db`)
		.quiet();

	db = (await import("@capstone-src/db")).db;
	schema = await import("@capstone-src/db/schema/mpd");
	const { user } = await import("@capstone-src/db/schema/auth");
	const { seedMpd } = await import("@capstone-src/db/seed/mpd");
	const { appRouter } = await import("./index");
	rolDeUsuario = (await import("../context")).rolDeUsuario;

	await seedMpd();

	// Un usuario por rol. Se insertan directo porque la autenticación no es lo
	// que estas pruebas verifican.
	const usuarios: Array<[string, Rol]> = [
		["u-encargado", "encargado"],
		["u-comite", "comite"],
		["u-auditor", "auditor"],
	];
	for (const [id, rol] of usuarios) {
		await db
			.insert(user)
			.values({ id, name: id, email: `${id}@prueba.cl`, emailVerified: true })
			.onConflictDoNothing();
		await db
			.insert(schema.perfil)
			.values({ userId: id, rol })
			.onConflictDoUpdate({ target: schema.perfil.userId, set: { rol } });
	}

	llamar = (rol: Rol | null, actor = `u-${rol}`) =>
		appRouter.createCaller({
			auth: null,
			rol,
			session: {
				user: { id: actor, name: actor },
				session: { id: `s-${actor}` },
				// biome-ignore lint/suspicious/noExplicitAny: la sesión real trae más campos
			} as any,
		});
});

afterAll(() => {
	for (const sufijo of ["", "-wal", "-shm"]) {
		if (existsSync(RUTA_DB + sufijo)) rmSync(RUTA_DB + sufijo);
	}
});

describe("ingesta y puntuación", () => {
	test("ingiere el archivo y levanta alertas en la misma llamada", async () => {
		const r = await llamar("encargado").mpd.ingesta.subir({
			nombreArchivo: "prueba.csv",
			contenido: CSV_COMPRAS,
			tipo: "compra",
		});

		expect(r.filasLeidas).toBe(4);
		expect(r.filasAceptadas).toBe(4);
		expect(r.rechazos).toHaveLength(0);
		// Las tres compras al proveedor vinculado alertan; la limpia no.
		expect(r.alertasCreadas).toBe(3);
	});

	test("rechaza las filas malformadas y acepta el resto, con el motivo", async () => {
		const r = await llamar("encargado").mpd.ingesta.subir({
			nombreArchivo: "malo.csv",
			contenido: [
				"id_compra,fecha,monto,rut_proveedor,razon_social_proveedor,n_oferentes",
				"OK-1,2026-08-01,1000000,76.900.111-1,Buena SpA,3",
				"MAL-1,fecha-invalida,2000000,76.900.222-2,Otra SpA,2",
				"MAL-2,2026-08-02,no-es-numero,76.900.333-3,Tercera SpA,1",
			].join("\n"),
			tipo: "compra",
		});

		expect(r.filasAceptadas).toBe(1);
		expect(r.rechazos).toHaveLength(2);
		expect(r.rechazos[0]?.motivo).toContain("fecha invalida");
		// El número de fila cuenta la cabecera: la primera mala es la 3.
		expect(r.rechazos[0]?.fila).toBe(3);
	});

	test("la cola se ordena por score descendente", async () => {
		const filas = await llamar("encargado").mpd.alertas.listar({});
		const scores = filas.map((f: { score: number }) => f.score);
		expect(scores).toEqual([...scores].sort((a, b) => b - a));
		expect(scores.length).toBeGreaterThan(0);
	});

	test("el desglose se devuelve tal como quedó almacenado, con la definición congelada", async () => {
		const [primera] = await llamar("encargado").mpd.alertas.listar({});
		const d = await llamar("encargado").mpd.alertas.detalle({ id: primera.id });

		expect(d.breakdown.length).toBe(4);
		expect(
			d.breakdown.every((c: { detalle: string }) => c.detalle.length > 0),
		).toBe(true);
		expect(d.alerta.definicionSnapshot).toHaveProperty(
			"codigo",
			"cep-compras-01",
		);
		expect(d.alerta.definicionSnapshot).toHaveProperty("version", 1);
	});
});

describe("autorización por rol", () => {
	test("el auditor no puede ingerir archivos", async () => {
		await expect(
			llamar("auditor").mpd.ingesta.subir({
				nombreArchivo: "x.csv",
				contenido: "a,b\n1,2",
				tipo: "compra",
			}),
		).rejects.toThrow(/requiere el rol encargado/);
	});

	test("el auditor no puede autorar controles", async () => {
		await expect(
			llamar("auditor").mpd.controles.crear({
				codigo: "auditor-no-puede",
				nombre: "Intento del auditor",
				delito: "corrupcion_entre_particulares",
				tipoEvento: "compra",
				umbralAlerta: 0.5,
				umbralMedia: 0.4,
				umbralAlta: 0.7,
				parametros: {},
				senales: [{ codigo: "fraccionamiento", peso: 1 }],
			}),
		).rejects.toThrow(/requiere el rol encargado/);
	});

	test("el auditor sí puede leer la cola y el detalle", async () => {
		const filas = await llamar("auditor").mpd.alertas.listar({});
		expect(filas.length).toBeGreaterThan(0);
		const d = await llamar("auditor").mpd.alertas.detalle({ id: filas[0].id });
		expect(d.breakdown.length).toBeGreaterThan(0);
	});

	test("el auditor puede leer la efectividad: es para quien está pensada", async () => {
		const e = await llamar("auditor").mpd.efectividad();
		expect(e.resumen.alertasTotales).toBeGreaterThan(0);
	});

	// CAP-6: quien audita lee qué vigila un control, qué compone, cómo pesa y
	// dónde están sus umbrales. La guarda de la ruta web llegó a negarle esta
	// pantalla al auditor, que es el rol para el que la capacidad existe.
	test("los tres roles leen la lista de controles y la ficha, con umbrales", async () => {
		for (const rol of ["encargado", "comite", "auditor"] as const) {
			const lista = await llamar(rol).mpd.controles.listar();
			expect(lista.length, rol).toBeGreaterThan(0);

			const f = await llamar(rol).mpd.controles.ficha({
				codigo: lista[0].codigo,
			});
			expect(f.control.umbralAlerta, rol).toBeGreaterThan(0);
			expect(f.control.umbralMedia, rol).toBeGreaterThan(0);
			expect(f.control.umbralAlta, rol).toBeGreaterThan(0);
			expect(f.senales.length, rol).toBeGreaterThan(0);
			// El peso es la mitad de "cómo pesa": sin él la ficha no cumple CAP-6.
			expect(f.senales[0].peso, rol).toBeGreaterThan(0);
		}
	});

	// Esto antes concedía el rol de encargado. Una cuenta sin perfil quedaba
	// operando el modelo completo, de modo que la ausencia de rol tiene que
	// negar incluso la lectura.
	test("una sesión sin rol asignado no accede a nada, ni de lectura", async () => {
		const sinRol = llamar(null, "u-sin-perfil");

		const operaciones: Array<[string, () => Promise<unknown>]> = [
			["listar", () => sinRol.mpd.alertas.listar({})],
			["efectividad", () => sinRol.mpd.efectividad()],
			["controles", () => sinRol.mpd.controles.listar()],
			[
				"ingesta",
				() =>
					sinRol.mpd.ingesta.subir({
						nombreArchivo: "x.csv",
						contenido: "a,b\n1,2",
						tipo: "compra",
					}),
			],
		];

		for (const [nombre, operacion] of operaciones) {
			await expect(operacion(), nombre).rejects.toThrow(
				/no tiene un rol asignado/,
			);
		}
	});

	// El caller de las otras pruebas recibe el rol ya resuelto, de modo que esto
	// cubre el paso anterior: de dónde sale ese rol.
	test("el rol sale del perfil, y sin perfil no sale ninguno", async () => {
		expect(await rolDeUsuario("u-comite")).toBe("comite");
		expect(await rolDeUsuario("u-auditor")).toBe("auditor");
		expect(await rolDeUsuario("no-existe")).toBeNull();
	});

	test("miRol sí responde sin rol, para que la interfaz pueda decirlo", async () => {
		const r = await llamar(null, "u-sin-perfil").miRol();
		expect(r.rol).toBeNull();
	});
});

describe("independencia: la regla depende del estado, no sólo del rol", () => {
	let escaladaId: string;

	test("el encargado escala una alerta", async () => {
		const filas = await llamar("encargado").mpd.alertas.listar({
			estado: "abierta",
		});
		escaladaId = filas[0].id;

		const r = await llamar("encargado").mpd.alertas.revisar({
			alertaId: escaladaId,
			accion: "escalar",
			justificacion: "Indicios concurrentes; se deriva al comité.",
		});
		expect(r.estado).toBe("escalada");
	});

	test("el encargado NO puede cerrar lo que escaló", async () => {
		await expect(
			llamar("encargado").mpd.alertas.revisar({
				alertaId: escaladaId,
				accion: "cerrar",
				justificacion: "Intento del encargado.",
			}),
		).rejects.toThrow(/comité de ética puede resolverla/);
	});

	test("el encargado tampoco puede descartarla", async () => {
		await expect(
			llamar("encargado").mpd.alertas.revisar({
				alertaId: escaladaId,
				accion: "descartar",
				justificacion: "Intento por la otra vía.",
			}),
		).rejects.toThrow(/comité de ética puede resolverla/);
	});

	test("el comité NO puede intervenir en una alerta no escalada", async () => {
		const abiertas = await llamar("encargado").mpd.alertas.listar({
			estado: "abierta",
		});
		await expect(
			llamar("comite").mpd.alertas.revisar({
				alertaId: abiertas[0].id,
				accion: "revisar",
			}),
		).rejects.toThrow(/resuelve alertas escaladas/);
	});

	test("el comité sí puede cerrar la escalada, y queda como su actor", async () => {
		const r = await llamar("comite").mpd.alertas.revisar({
			alertaId: escaladaId,
			accion: "cerrar",
			justificacion: "Revisado por el comité. Se confirma el conflicto.",
		});
		expect(r.estado).toBe("cerrada");

		const d = await llamar("auditor").mpd.alertas.detalle({ id: escaladaId });
		const cierre = d.revisiones.find(
			(x: { accion: string }) => x.accion === "cerrar",
		);
		expect(cierre.actorId).toBe("u-comite");
	});

	// CAP-9: la acción registrada nombra a quien la hizo. El id ya estaba, pero
	// la pantalla no mostraba actor alguno, y un rastro sin personas no contesta
	// «quién revisó esto». El rol va junto al nombre porque es lo que hace legible
	// la independencia: una misma alerta escalada por un rol y cerrada por otro.
	test("el rastro nombra a cada actor y con qué rol intervino", async () => {
		const d = await llamar("auditor").mpd.alertas.detalle({ id: escaladaId });

		const porAccion = new Map(
			d.revisiones.map((r: { accion: string }) => [r.accion, r]),
		);
		const escalar = porAccion.get("escalar");
		const cerrar = porAccion.get("cerrar");

		expect(escalar.actorNombre).toBe("u-encargado");
		expect(escalar.actorRol).toBe("encargado");
		expect(cerrar.actorNombre).toBe("u-comite");
		expect(cerrar.actorRol).toBe("comite");

		// Lo que vuelve legible la separación: dos roles distintos en la misma
		// alerta, uno que escaló y otro que resolvió.
		expect(escalar.actorRol).not.toBe(cerrar.actorRol);
	});
});

describe("validaciones que deben rechazar", () => {
	test("cerrar sin justificación escrita", async () => {
		const abiertas = await llamar("encargado").mpd.alertas.listar({
			estado: "abierta",
		});
		await expect(
			llamar("encargado").mpd.alertas.revisar({
				alertaId: abiertas[0].id,
				accion: "cerrar",
			}),
		).rejects.toThrow(/exige una justificacion escrita/);
	});

	test("un control que compone una señal sin detector en el motor", async () => {
		await expect(
			llamar("encargado").mpd.controles.crear({
				codigo: "senal-fantasma",
				nombre: "Control con señal inexistente",
				delito: "corrupcion_entre_particulares",
				tipoEvento: "compra",
				umbralAlerta: 0.5,
				umbralMedia: 0.4,
				umbralAlta: 0.7,
				parametros: {},
				senales: [{ codigo: "no_existe_esta_senal", peso: 1 }],
			}),
		).rejects.toThrow(/no tiene detector/);
	});

	test("umbral de banda media sobre el de banda alta", async () => {
		await expect(
			llamar("encargado").mpd.controles.crear({
				codigo: "umbrales-invertidos",
				nombre: "Umbrales invertidos",
				delito: "corrupcion_entre_particulares",
				tipoEvento: "compra",
				umbralAlerta: 0.5,
				umbralMedia: 0.9,
				umbralAlta: 0.3,
				parametros: {},
				senales: [{ codigo: "fraccionamiento", peso: 1 }],
			}),
		).rejects.toThrow(/banda media no puede ser mayor/);
	});

	test("un código de control ya usado", async () => {
		await expect(
			llamar("encargado").mpd.controles.crear({
				codigo: "cep-compras-01",
				nombre: "Duplicado",
				delito: "corrupcion_entre_particulares",
				tipoEvento: "compra",
				umbralAlerta: 0.5,
				umbralMedia: 0.4,
				umbralAlta: 0.7,
				parametros: {},
				senales: [{ codigo: "fraccionamiento", peso: 1 }],
			}),
		).rejects.toThrow(/Ya existe un control/);
	});
});

describe("autoría de controles y reevaluación", () => {
	test("un control autorado levanta alertas sobre lo ya ingerido", async () => {
		const creado = await llamar("encargado").mpd.controles.crear({
			codigo: "prueba-frac-01",
			nombre: "Sólo fraccionamiento",
			delito: "corrupcion_entre_particulares",
			tipoEvento: "compra",
			umbralAlerta: 0.5,
			umbralMedia: 0.5,
			umbralAlta: 0.8,
			parametros: {
				umbralAprobacion: 5_000_000,
				ventanaDias: 30,
				proporcionMinima: 0.8,
				minimoCompras: 3,
			},
			senales: [{ codigo: "fraccionamiento", peso: 1 }],
		});

		const r = await llamar("encargado").mpd.controles.reevaluar({
			controlId: creado.id,
		});
		// La tercera compra de la serie cumple el fraccionamiento.
		expect(r.alertasCreadas).toBeGreaterThan(0);
	});

	test("la ficha se genera de la misma definición que ejecutó el motor", async () => {
		const f = await llamar("auditor").mpd.controles.ficha({
			codigo: "prueba-frac-01",
		});
		expect(f.control.umbralAlerta).toBe(0.5);
		expect(f.senales).toHaveLength(1);
		expect(f.senales[0]?.codigo).toBe("fraccionamiento");
		expect(f.alertasEmitidas.length).toBeGreaterThan(0);
	});

	test("reevaluar dos veces no duplica alertas de la misma versión", async () => {
		const ctl = await llamar("encargado").mpd.controles.listar();
		const prueba = ctl.find(
			(c: { codigo: string }) => c.codigo === "prueba-frac-01",
		);
		const r = await llamar("encargado").mpd.controles.reevaluar({
			controlId: prueba.id,
		});
		expect(r.alertasCreadas).toBe(0);
	});
});

describe("el registro de revisión es de sólo anexión", () => {
	test("cada acción agrega una fila y ninguna reemplaza a otra", async () => {
		const abiertas = await llamar("encargado").mpd.alertas.listar({
			estado: "abierta",
		});
		const id = abiertas[0].id;

		await llamar("encargado").mpd.alertas.revisar({
			alertaId: id,
			accion: "revisar",
		});
		await llamar("encargado").mpd.alertas.revisar({
			alertaId: id,
			accion: "descartar",
			justificacion: "Sin mérito tras revisión.",
		});

		const d = await llamar("auditor").mpd.alertas.detalle({ id });
		expect(d.revisiones).toHaveLength(2);
		expect(d.revisiones.map((r: { accion: string }) => r.accion)).toEqual([
			"revisar",
			"descartar",
		]);
		// La justificación del cierre queda almacenada, no derivada.
		expect(d.revisiones[1]?.justificacion).toContain("Sin mérito");
	});
});

describe("el enriquecimiento que se muestra es el del momento, no el de hoy", () => {
	test("una re-ingesta del mismo proveedor no altera la explicación de una alerta anterior", async () => {
		const [alerta] = await llamar("encargado").mpd.alertas.listar({});
		const antes = await llamar("auditor").mpd.alertas.detalle({
			id: alerta.id,
		});

		// La misma contraparte vuelve a entrar con enriquecimiento distinto: el
		// archivo la declara constituida veinte años antes y con causas judiciales.
		await llamar("encargado").mpd.ingesta.subir({
			nombreArchivo: "reenriquecido.csv",
			contenido: [
				"id_compra,fecha,monto,rut_proveedor,razon_social_proveedor,fecha_constitucion_proveedor,flag_pep,causas_judiciales,n_oferentes",
				"RE-1,2026-11-20,900000,77.812.455-9,Comercial Muñoz Hermanos Ltda,2005-01-15,1,7,4",
			].join("\n"),
			tipo: "compra",
		});

		const despues = await llamar("auditor").mpd.alertas.detalle({
			id: alerta.id,
		});

		// La fila del proveedor sí cambió: es estado actual, no historia.
		expect(despues.evento.proveedorFechaConstitucion).not.toEqual(
			antes.evento.proveedorFechaConstitucion,
		);

		// Lo que la alerta muestra NO cambió: viene de la fila original del archivo.
		expect(despues.enriquecimientoAlMomento.fechaConstitucion).toEqual(
			antes.enriquecimientoAlMomento.fechaConstitucion,
		);
		expect(despues.enriquecimientoAlMomento.flagPep).toBe(
			antes.enriquecimientoAlMomento.flagPep,
		);

		// Y el desglose almacenado sigue diciendo lo mismo que el día que corrió.
		const senal = (d: typeof antes) =>
			d.breakdown.find(
				(c: { senalCodigo: string }) =>
					c.senalCodigo === "proveedor_recientemente_constituido",
			)?.detalle;
		expect(senal(despues)).toBe(senal(antes));
	});

	test("si el archivo no trajo las columnas, se dice en lugar de rellenar con el valor de hoy", async () => {
		const filas = await llamar("encargado").mpd.alertas.listar({});
		const detalles = await Promise.all(
			filas.map((f: { id: string }) =>
				llamar("auditor").mpd.alertas.detalle({ id: f.id }),
			),
		);
		// Toda alerta declara de dónde salieron sus valores.
		for (const d of detalles) {
			expect(typeof d.enriquecimientoAlMomento.desdeFilaOriginal).toBe(
				"boolean",
			);
		}
	});
});

describe("competencia del comité: ve lo escalado, no la cola completa", () => {
	test("el encargado ve toda la cola", async () => {
		const todas = await llamar("encargado").mpd.alertas.listar({});
		expect(todas.length).toBeGreaterThan(1);
	});

	test("el comité ve menos que el encargado, y sólo lo que le compete", async () => {
		const todas = await llamar("encargado").mpd.alertas.listar({});
		const suyas = await llamar("comite").mpd.alertas.listar({});

		expect(suyas.length).toBeLessThan(todas.length);
		// Cada una está escalada o lleva una intervención del comité.
		const detalles = await Promise.all(
			suyas.map((a: { id: string }) =>
				llamar("comite").mpd.alertas.detalle({ id: a.id }),
			),
		);
		for (const d of detalles) {
			const intervino = d.revisiones.some(
				(r: { actorId: string }) => r.actorId === "u-comite",
			);
			expect(d.alerta.estado === "escalada" || intervino).toBe(true);
		}
	});

	test("el auditor sigue viendo la cola completa: es el punto de su rol", async () => {
		const todas = await llamar("encargado").mpd.alertas.listar({});
		const delAuditor = await llamar("auditor").mpd.alertas.listar({});
		expect(delAuditor.length).toBe(todas.length);
	});

	test("el comité no alcanza por URL directa una alerta que su cola no muestra", async () => {
		const todas = await llamar("encargado").mpd.alertas.listar({});
		const suyas = await llamar("comite").mpd.alertas.listar({});
		const suyasIds = new Set(suyas.map((a: { id: string }) => a.id));
		const ajena = todas.find((a: { id: string }) => !suyasIds.has(a.id));

		expect(ajena).toBeDefined();
		await expect(
			llamar("comite").mpd.alertas.detalle({ id: ajena.id }),
		).rejects.toThrow(/alertas escaladas y a las que ha resuelto/);
	});

	test("el catálogo de señales es de quien autora controles", async () => {
		const delEncargado =
			await llamar("encargado").mpd.controles.catalogoSenales();
		expect(delEncargado.length).toBeGreaterThan(0);

		for (const rol of ["comite", "auditor"] as const) {
			await expect(llamar(rol).mpd.controles.catalogoSenales()).rejects.toThrow(
				/requiere el rol encargado/,
			);
		}
	});
});
