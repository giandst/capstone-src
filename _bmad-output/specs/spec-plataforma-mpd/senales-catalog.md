# Catálogo de señales

A señal is a reusable detector shared across controles. Two families, split by what they read — and that split is what made cutting external integrations costless.

- **Intrínsecas** — the shape of the transaction itself. Internal data only, zero integration risk.
- **Relacionales** — who the counterparty is. Normally external data; in this iteration fed from **CSV columns** (see `demo-dataset.md`), so both families run in the prototype with zero integrations and the señal library is exercised at full breadth.

## Slice scope

Phase 2 implements **two or three señales only** — enough to make one control meaningful. The recommended starting set is marked *slice* below. The remainder is Phase 7 widening, taken only after `ingest → score → explain → review → close` runs end to end.

## Intrínsecas

| Señal | Reads | Delito(s) | Tier |
|---|---|---|---|
| `adjudicación sin competencia` | `n_oferentes` on the compra — the award had a single bidder | corrupción entre particulares | **slice** |
| `fraccionamiento` | several compras to the same proveedor each just under the approval threshold | corrupción entre particulares · lavado de activos | **slice** |
| solicitante approves their own compra | approver identity vs. solicitante identity | corrupción entre particulares | widen |
| precio muy fuera de mercado | compra amount vs. a reference | corrupción entre particulares | widen |
| timing anómalo | date/time of the compra (weekend, cierre de ejercicio) | corrupción entre particulares · lavado de activos | widen |
| proveedor shares bank account, address or phone with an employee | counterparty contact fields vs. employee records | corrupción entre particulares | widen |
| agregación temporal | rolling-window sum over the same proveedor crossing the limit | corrupción entre particulares | widen |

`adjudicación sin competencia` is the only señal in this catalog that reads the **typical element** of CP art. 287 bis — favouring the contracting of *one oferente over another*. Every other señal bound to that delito reads motive or enabling circumstance, not the conduct the statute describes. Derived 2026-09-19; see `derivacion-delitos.md` §1.2.

`fraccionamiento` is the load-bearing one: it fires for **both** delitos in scope, which is the concrete evidence that señales are a layer rather than per-control code.

`agregación temporal` exists specifically as the counter-signal to under-threshold evasion — the detection shadow a published threshold creates.

## Relacionales

| Señal | Reads (CSV column in this iteration) | Delito(s) | Tier |
|---|---|---|---|
| proveedor recientemente constituido | `fecha_constitucion_proveedor` vs. compra date | corrupción entre particulares | **slice** |
| apellido compartido con el solicitante | proveedor name vs. solicitante name | corrupción entre particulares | **slice** |
| PEP involucrado | `flag_PEP` | corrupción entre particulares · lavado de activos | widen |
| causas judiciales pendientes | `causas_judiciales` | corrupción entre particulares | widen |

The composition *proveedor recientemente constituido + causas judiciales + PEP*, screened before approval, **is debida diligencia de terceros** — a standard, named MPD component reached from first principles through the derivation chain. That arrival validates both the chain and the engine model.

## Structural blind spot

Señales read data. Anything that leaves no data trace — cash, favours, rigged bidding — is invisible to every señal in this catalog, no matter how many are added. That blind spot belongs to the **canal de denuncias** (the people sensor), which is out of scope. Stating which conductas the controles structurally cannot see is more defensible than implying full coverage.

## Design stance

**Precision over recall.** A señal that fires too often is a defect, not a safety margin: alert fatigue trains the encargado to dismiss everything, and a system trained to be dismissed is a modelo de papel with better graphics.

---

## Segundo delito en ejecución (2026-11-20)

El catálogo ya no sirve a un solo delito. `lav-pagos-01` está ligado a **lavado de
activos** (Ley 19.913 art. 27) sobre eventos de tipo `pago`, y se agregó sin tocar
el motor: es un conjunto de filas.

| Señal | Lee | Delito(s) | Tipo de evento |
|---|---|---|---|
| `fraccionamiento` | monto, fecha y contraparte | corrupción entre particulares · lavado de activos | **cualquiera** |
| `pep_involucrado` | `flag_PEP` | lavado de activos | pago |

**`fraccionamiento` con `tipoEvento: null`.** La señal lee sólo campos genéricos, de
modo que la misma implementación sirve a un control sobre compras y a otro sobre
pagos. Registrarla como `compra` era una laguna del modelo que la derivación del
segundo delito dejó al descubierto: fijarla a un solo tipo habría obligado a
duplicar el detector, que es exactamente lo que la arquitectura existe para evitar.

Los pesos difieren entre controles y eso es el punto: 0,15 en el control de
corrupción, donde el fraccionamiento es rastro habilitante, y 0,60 en el de lavado,
donde fragmentar para mantenerse bajo el umbral de reporte **es** la conducta
típica. La misma señal, distinta relevancia jurídica, declarada en la configuración.

Los dos controles son independientes por diseño: la corrupción entre particulares
no es delito base del art. 27, y el argumento arquitectónico nunca necesitó que lo
fuera (`derivacion-delitos.md` §2.3).

## Agregación temporal, y por qué no cierra el problema (2026-11-20)

`agregacion_temporal` suma lo transferido a una contraparte en una ventana móvil
y dispara cuando el total cruza un límite agregado, sin que ningún evento
individual lo haga.

Es distinta de `fraccionamiento`, que exige que cada evento esté *cerca* del
umbral y por eso detecta el corte deliberado en la línea. Ésta detecta la forma
opuesta: montos muy por debajo que sólo importan juntos. Seis pagos de cuatro
millones no disparan nada en `fraccionamiento` y disparan todo aquí.

**Responde la pregunta abierta #2 del PRD, y la respuesta es que no basta.** El
límite agregado es a su vez un umbral publicado: quien lo conozca puede
mantenerse bajo él igual que bajo el primero. La medida mueve la línea, no la
elimina. El problema es estructural de cualquier umbral que el sistema publique,
y la mitigación real no es otra señal sino restringir quién ve la configuración
de umbrales. Se reporta como una evasión cerrada, no como la familia.

Por eso pesa 0,25 en el control de lavado y por sí sola no alcanza el umbral de
alerta: un patrón de agregación no es necesariamente evasión. Con una contraparte
expuesta políticamente sí llega a 0,50 y alerta. `fraccionamiento` pesa 0,50
porque fragmentar para mantenerse bajo el umbral de reporte **es** la conducta
típica del art. 27, y por sí sola debe alertar.
