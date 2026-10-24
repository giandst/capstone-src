---
title: "ADR-001 — Topología de dos instancias: plano de control global y despliegue por cliente"
estado: aceptada
fecha: 2026-10-24
decide: Grupo 7 — De Sinis Tudor Mutis, Quiñenao, Reyes
alcance_de_implementacion: ninguno en esta iteración (ver §7)
---

# ADR-001 — Topología de dos instancias

**En español, como el PRD y la derivación, porque es material de tesis. Los demás companions técnicos del SPEC siguen en inglés.**

## 1. Contexto

El prototipo de esta iteración opera como una instancia única para una
organización (RNF-06). Eso es suficiente para demostrar el motor, pero deja sin
responder una pregunta que cualquier organización haría antes de adoptar la
plataforma: **¿dónde quedan nuestros datos?**

El sistema trata RUT y nombres de personas, `flag_PEP` y `causas_judiciales`
—datos que la **Ley 21.719** califica como personales y, en parte, sensibles—.
Esa ley rige plenamente desde el **1 de diciembre de 2026** e impone al
responsable del tratamiento registro de actividades, evaluación de impacto para
tratamientos de alto riesgo, notificación de brechas y derechos del titular.

Al mismo tiempo, los **controles son la interpretación del texto legal**. La
cadena de derivación (ver `derivacion-delitos.md`) traduce una norma en un
control, y cuando la norma cambia —como ocurrió con la Ley 21.595— esa
interpretación debe actualizarse. Mantener esa interpretación de forma
independiente en cada organización garantiza que todas queden desactualizadas
de formas distintas.

## 2. Decisión

Se adopta una topología de **dos instancias con responsabilidades separadas**:

**Instancia global (operada por el proveedor).** Mantiene el catálogo de
controles y de señales, el enriquecimiento desde fuentes públicas chilenas, y la
habilitación de licencias. No almacena ningún evento, alerta, caso ni
justificación de ninguna organización.

**Instancia cliente (desplegada por la organización, en su infraestructura).**
Almacena todos sus eventos, alertas, desgloses, revisiones, casos y cierres con
justificación. Consume el catálogo de controles desde la instancia global y lo
persiste localmente. Evalúa con ese catálogo local.

```
   INSTANCIA GLOBAL  (proveedor)              INSTANCIA CLIENTE  (organización)
   ──────────────────────────────             ────────────────────────────────
   catálogo de controles y señales   ──────▶  catálogo local persistido
   enriquecimiento público (RUT)     ──────▶  caché de enriquecimiento
   habilitación de licencia          ──────▶  estado de licencia
                                               eventos
                                     ◀──────   latido de licencia
                                               alertas y desgloses
                                               revisiones y cierres
                                               casos
                                               ─ nunca sale de aquí ─
```

El flujo de datos identificables es **unidireccional: global → cliente**. Lo
único que viaja en sentido contrario es el latido de licencia y, si se
implementara, telemetría agregada sin identificadores.

## 3. Por qué

**Custodia de datos.** La organización ya es el responsable del tratamiento bajo
la Ley 21.719. Una topología donde el proveedor nunca posee los datos elimina
del lado del proveedor la evaluación de impacto, el registro de actividades de
tratamiento y la obligación de notificación de brechas, y evita crear un
encargado de tratamiento donde no hace falta. No es una ventaja comercial: es
una reducción de riesgo jurídico para ambas partes.

**Una sola interpretación legal, mantenida en un lugar.** Cuando una ley se
reforma, el catálogo se actualiza una vez y queda disponible para todas las
organizaciones. La alternativa —cada organización mantiene su propia versión—
produce divergencia silenciosa justo donde resulta más costosa.

**El enriquecimiento público es el mismo para todos.** SII, Poder Judicial, CMF,
Diario Oficial y las listas PEP devuelven lo mismo a cualquiera que pregunte por
un RUT. Consultarlas una vez en la instancia global, y no N veces desde N
organizaciones, es lo correcto técnicamente y lo único sostenible frente a las
fuentes.

**La decisión D1 es lo que lo habilita.** Un control es una definición
declarativa y no código (ver `control-model.md`). Distribuir controles es, por
tanto, enviar datos: no exige desplegar binarios ni versionar una aplicación por
cliente. Esta topología no habría sido posible con controles codificados, y es
la validación retroactiva de una decisión tomada en la Fase 2 por otras razones.

## 4. Consecuencias que obligan a cambiar el diseño

### 4.1 La traza de evidencia no puede depender de la instancia global

`alerta.definicionSnapshot` ya congela la definición que efectivamente corrió.
Con controles remotos esa copia deja de ser una precaución y pasa a ser **el
único registro** de cómo era un control gestionado por un tercero.

Obligaciones que de ahí se siguen:

- La instancia cliente **persiste la definición completa** de cada control que
  recibe, no una referencia a ella, con su versión y la fecha de recepción.
- Una alerta debe poder explicarse por completo con datos locales, sin consultar
  la instancia global y sin importar si esa instancia aún existe.
- La organización debe poder responder «¿este control operaba el 14 de marzo?»
  por sí sola. Si la respuesta depende de qué servía el proveedor ese día, la
  evidencia no es evidencia.

**Si esto se implementa mal, la tesis central del proyecto se rompe.** Bien
implementado, la refuerza: la evidencia es local, completa y verificable sin el
proveedor.

### 4.2 La licencia no puede bloquear el acceso a la evidencia

La habilitación por licencia es legítima para la **evaluación de eventos
nuevos**. No lo es para la lectura de la evidencia ya producida.

Razón: el art. 3 inc. 3 de la Ley 20.393 exige a la organización acreditar que
su modelo fue adoptado **e implementado**. Un corte de servicio que le impida
leer su propio registro de vigilancia y decisión la deja sin poder acreditarlo,
y si en esa ventana ocurre un delito, la indisponibilidad del proveedor pasa a
formar parte del problema.

Modo de degradación requerido, en orden de deterioro:

| Estado de licencia | Evaluación de eventos nuevos | Lectura de evidencia histórica | Actualización del catálogo |
|---|---|---|---|
| Vigente | sí | sí | sí |
| Vencida | **no** | **sí** | no |
| Sin conectividad | sí, con catálogo local | sí | no |

La lectura de la evidencia histórica **nunca** se bloquea. Es dato de la
organización, no funcionalidad del proveedor.

### 4.3 La evaluación debe funcionar sin conectividad

Si la instancia cliente necesitara a la global para puntuar, una caída del
proveedor detendría el monitoreo de cumplimiento de todas las organizaciones.
El catálogo se cachea localmente y la evaluación corre contra esa caché; sólo
las *actualizaciones* requieren red. El enriquecimiento sin caché degrada a
señal no evaluable, que el motor ya registra como hueco en el desglose en lugar
de fallar.

### 4.4 Lo que esta topología no resuelve

- **El punto ciego estructural se mantiene.** Las señales siguen observando
  circunstancias correlacionadas y no el delito. La topología no cambia nada de
  eso.
- **La sombra de detección empeora.** Si el catálogo es común y público para los
  clientes, quien conozca los umbrales del catálogo podrá esconderse bajo ellos
  en cualquier organización. Los umbrales deberán ser parametrizables localmente
  aunque la composición de señales venga del catálogo global.
- **Confianza en el proveedor.** La organización acepta que un tercero defina
  qué se vigila. La ficha del control es lo que hace esa confianza auditable:
  describe en lenguaje legible qué observa el control y cómo pondera, y se
  genera de la misma definición que se ejecutó.

## 5. Alternativas consideradas

**SaaS multi-tenant.** Una instancia del proveedor con todas las
organizaciones. Rechazada: concentra datos personales y sensibles de múltiples
organizaciones en el proveedor, que es exactamente el riesgo que la Ley 21.719
sanciona, y convierte al proveedor en encargado de tratamiento de todos sus
clientes. Ya estaba descartada en `scope-contract.md` §6 por razones de alcance;
esta decisión agrega la razón jurídica.

**Instancia aislada por cliente, sin plano de control.** Cada organización
despliega y mantiene su propio catálogo. Rechazada: la interpretación legal
divergiría organización por organización, y una reforma legal exigiría N
actualizaciones manuales. Es el statu quo de la iteración actual y no escala
más allá de un prototipo.

**Catálogo distribuido como paquete versionado.** El catálogo se publica como un
artefacto que la organización instala. Es una alternativa razonable y más simple
que una API, y queda registrada como variante de implementación: no cambia la
decisión, sólo el mecanismo de transporte.

## 6. Relación con el PRD vigente

Esta decisión **no contradice RNF-06**. Ese requisito establece una organización
por instancia, y la topología adoptada lo preserva: cada organización tiene su
propia instancia. Lo que se descartó en el alcance fue el *multi-tenant*
—múltiples organizaciones en una instancia—, que es el extremo opuesto de lo que
aquí se decide.

RNF-07 (sólo datos sintéticos) sigue vigente para el prototipo académico. Esta
topología es, precisamente, lo que permitiría a una implantación productiva
tratar datos reales sin que el proveedor los posea.

## 7. Estado de implementación

**No se implementa en esta iteración, y es una decisión deliberada.**

A la fecha de este documento quedan cuatro semanas para el Informe Final.
Construir dos instancias, un protocolo de sincronización y un mecanismo de
licenciamiento en ese plazo es el modo de falla que el propio equipo identificó
como su riesgo principal y que `scope-contract.md` existe para contener.

Lo que el prototipo actual **sí** demuestra respecto de esta decisión:

- La instancia existente es una instancia cliente legítima, con la instancia
  global ausente y el catálogo sembrado localmente. Es el estado de «sin
  conectividad» de la tabla de §4.2, funcionando.
- Los controles ya son definiciones declarativas persistidas localmente con su
  versión, que es el requisito de §4.1.
- `alerta.definicionSnapshot` ya congela la definición que corrió.
- El `enriquecedor de entidades` ya está perfilado como una interfaz con
  adaptadores (`control-model.md`), que es donde el enriquecimiento global se
  conectaría sin cambiar nada aguas arriba.

Es decir: **la arquitectura actual es el caso degradado de la arquitectura
decidida, y no un diseño distinto.** Esa es la razón por la que la decisión se
puede tomar ahora y construir después.

Queda como trabajo futuro, con esta prioridad:

1. Persistencia local del catálogo recibido, con versión y fecha de recepción.
2. Sincronización del catálogo, unidireccional global → cliente.
3. Modo de degradación por licencia, con la lectura de evidencia siempre
   disponible.
4. Enriquecimiento público desde la instancia global, detrás de la interfaz ya
   perfilada.
5. Parametrización local de umbrales sobre composiciones de catálogo global.
