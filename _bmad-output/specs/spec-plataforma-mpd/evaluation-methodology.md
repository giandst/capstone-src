# Evaluation methodology and the circular-evaluation countermeasure

## Synthetic data is the instrument, not a compromise

Planted casos give **ground truth**, so precisión and recall can actually be measured. Real data has no labels. This inverts the original proposal's named weakness — *no real data to train ML on* — into the evaluation methodology of the thesis.

It also reinforces the choice of rules-based scoring: an auditor asking "why 0.87?" can be answered by a breakdown, and cannot be answered by an opaque model.

## The harness (CAP-11)

- Run the engine over the dataset.
- Compare the alertas produced against the ground truth held **outside** the ingested CSV (see `demo-dataset.md`).
- Report **precisión and recall per control**.

Per control, not in aggregate — the unit of the claim is a control, because a control is what the derivation chain produces.

## The sharpest risk: circular evaluation

If the same person designs both the planted casos and the señales that catch them, the evaluation proves nothing. The panel question is: *"you built the data to match your rules."* This is the counter-risk to the synthetic-data reframe and it must be answered explicitly, in the document, not in code.

## Countermeasure — separate the two authorships in time and in source

All four of the following:

1. **A second batch derived only from the legal derivation.** Casos written from the *conductas típicas* taken from the law, **before** looking at which señales were implemented. Some will be conductas the engine cannot catch. That is the point: the misses are a finding, not a defect.
2. **Negative controls.** Rows that look suspicious on a dimension no señal reads, and rows that legitimately trip a señal — a genuinely new proveedor, a legitimately small compra. Measure the false positives and report them.
3. **A blind third-party batch.** A supervisor, classmate or panel-facing reviewer plants casos **without being shown the señal definitions**; score blind against it.
4. **Report the batches separately.** The self-authored batch demonstrates the mechanism. The independent batch is the one that carries evidential weight. Merging them destroys the distinction that makes the evaluation credible.

## The honest limitation, stated regardless of the numbers

Synthetic data measures whether the señales detect the conductas **as derived**. It does not measure whether they detect real fraud. This limitation goes in the thesis whatever the precisión and recall turn out to be — as does the structural blind spot in `senales-catalog.md`, the conductas that leave no data trace at all.

## Design stance the numbers are read against

**Precision over recall.** A control with high recall and poor precision is not a safer system; it is a system whose alerts get dismissed reflexively. A control that fires too often is reported as a defect of that control.

---

## Resultados del lote B (2026-10-08)

Primera corrida del harness (`bun run evaluar`) sobre `datasets/evaluacion/lote-b-derivacion.csv`, 18 filas: 8 conductas típicas derivadas de la ley, 5 controles negativos, 5 filas de contexto.

| Métrica | Valor | |
|---|---|---|
| Precisión | **0.667** | VP 2 / (VP 2 + FP 1) |
| Recall sobre todas las conductas | **0.250** | VP 2 / (VP 2 + FN 6) — la cifra honesta |
| Recall sobre lo que el diseño cubre | **0.500** | solo conductas con señal implementada |
| F1 | 0.364 | |

Los números son bajos y se reportan tal cual. Un recall de 0.25 sobre las conductas del tipo penal es el resultado correcto para un sistema cuyas señales observan circunstancias correlacionadas y no el delito.

### Tres hallazgos, que valen más que las métricas

**1. El rastro directo del tipo penal, aislado, no levanta alerta.** `adjudicación sin competencia` es la única señal que lee el elemento típico de CP art. 287 bis —*favorecer la contratación con un oferente sobre otro*— y pesa 0.35 contra un umbral de 0.50. Una adjudicación directa sin ninguna otra circunstancia concurrente (LB-01) se puntúa y no se alerta. La ponderación, derivada de la fuerza del rastro, deja al rastro jurídicamente más relevante por debajo del umbral.

**2. "Vistas pero no alertadas" es una categoría propia.** En tres conductas (LB-01, LB-07c, LB-08) una señal disparó y el score no alcanzó el umbral: la evidencia quedó registrada en la puntuación y ninguna persona fue avisada. Para un sistema de cumplimiento esto no equivale a *no ver nada*, y el harness lo reporta aparte.

**3. La heurística de apellido produce un falso positivo con costo real.** NC-05 es un proveedor único certificado, adjudicado sin competencia por esa razón, cuya razón social contiene por casualidad el apellido del solicitante —*Reyes*, uno de los más frecuentes de Chile—. Dos señales disparan por coincidencia, el score cruza el umbral y una persona pierde tiempo. Es el costo declarado de la señal relacional más barata del catálogo.

### Brecha estructural cuantificada

Cuatro de las ocho conductas no las lee ninguna señal implementada:

| Conducta | Motivo |
|---|---|
| LB-02 — se descarta la oferta más barata | `oferta más barata descartada`: candidata en la derivación §1.2, no implementada |
| LB-03c — concentración sostenida en un proveedor | `concentración en un proveedor`: candidata en la derivación §1.2, no implementada |
| LB-08 — vínculo familiar por afinidad, sin homonimia | la señal lee apellidos; un cuñado no comparte apellido |
| el beneficio entregado al solicitante | **sin rastro observable**: ocurre fuera de los sistemas de la organización (derivación §3) |

La última no tiene fila en el CSV y se cuenta como omisión a propósito. Si solo se midiera lo que un CSV puede contener, el recall mediría la cobertura del archivo y no la del sistema.

Además, NC-04 —proveedor con flag PEP y tres causas judiciales— no dispara nada: ambas columnas viajan en el CSV y **ninguna señal del slice las consume**. El sistema guarda silencio sobre una fila que un humano mirará dos veces.

### Estado de las cuatro contramedidas

| # | Contramedida | Estado |
|---|---|---|
| 1 | Lote derivado solo de la derivación legal | **Hecho** — lote B. Separación de *fuente*, no de *ignorancia*: ver abajo. |
| 2 | Controles negativos | **Hecho** — 5 filas, de los tres tipos que pide la metodología, con 1 falso positivo medido y reportado. |
| 3 | Lote ciego de un tercero | **PENDIENTE — no ejecutable por el autor.** Protocolo en `datasets/evaluacion/PROTOCOLO-LOTE-C.md`. |
| 4 | Reportar los lotes por separado | **Hecho** — el harness mide y reporta por lote y nunca promedia. |

### La separación de autoría lograda, y la que no

El lote B logra separación **de fuente**: los casos se construyeron recorriendo los elementos típicos del delito y preguntando qué rastro dejaría cada uno, no revisando qué señales existen. Por eso contiene conductas que el sistema no puede ver.

No logra separación **de ignorancia**: quien lo escribió ya conocía el catálogo, y lo escribió el 2026-10-08, después de implementar las señales el 2026-10-06. El orden está declarado en el ground truth del lote.

Por lo tanto **el lote B no responde la pregunta del panel**. Solo el lote C lo hace, y exige una persona distinta del autor. Si no se alcanza a ejecutar antes del Informe Final, se declara como limitación con los lotes A y B reportados por su valor real.

---

## Resultados por control (2026-11-20)

La metodología exige métricas **por control y no en agregado**, y desde que existe
un segundo control esa exigencia dejó de cumplirse sola: el arnés medía sólo el
primero. Ahora la definición bajo prueba viene del propio archivo de verdad
fundamental, de modo que medir un control nuevo es agregar un lote y no tocar el
arnés.

| Lote | Control | Delito | Precisión | Recall total | Recall sobre lo cubierto |
|---|---|---|---|---|---|
| B | `cep-compras-01` | corrupción entre particulares | 0,667 | 0,250 | 0,500 |
| E | `lav-pagos-01` | lavado de activos | **1,000** | **0,500** | **1,000** |

**Los lotes no se promedian.** Son controles distintos sobre delitos distintos, y
una cifra única escondería justo lo que la comparación muestra.

### Lo que la comparación revela, y que ninguno de los dos lotes decía solo

El control de lavado mide mejor en las tres cifras, y la razón no es que esté
mejor construido: es que **su catálogo cubre proporcionalmente más de lo que su
tipo penal exige**. De las cuatro conductas derivadas del art. 27, dos tienen
señal y dos no. De las ocho del art. 287 bis, cuatro tienen señal.

El recall sobre lo cubierto lo deja ver: 1,000 en lavado frente a 0,500 en
corrupción. Cuando una señal existe, ambos controles detectan; la diferencia está
en cuántas conductas quedaron sin señal, no en la calidad de la detección.

Precisión 1,000 en el lote E tampoco es un logro del control: el lote tiene tres
controles negativos y ninguno produjo falso positivo, lo que con tres casos es
más una ausencia de evidencia que una evidencia de ausencia. Se reporta con esa
advertencia.

### Las dos omisiones del lote E, y por qué se cuentan

- **LE-03, triangulación de pago.** La derivación la identificó como candidata y
  el dato que la soportaría —el RUT del contrato frente al RUT del pago— no está
  modelado. Omisión por dato ausente, no por descuido.
- **El dolo.** El art. 27 exige actuar «a sabiendas». Ningún dato contiene un
  estado mental. Se cuenta como omisión por la misma razón que el beneficio en el
  lote B: si sólo se midiera lo que un CSV puede contener, el recall mediría la
  cobertura del archivo y no la del sistema.

Las dos refuerzan la formulación de la derivación §3: **las señales no observan el
delito, observan circunstancias objetivas correlacionadas con él.**
