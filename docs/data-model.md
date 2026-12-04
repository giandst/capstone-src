# Data model

## Overview

Tables and relationships only.

```mermaid
erDiagram
    user ||--o| perfil : "has rol"
    user |o--o{ lote_ingesta : uploads
    user |o--o{ control : authors
    user ||--o{ revision : performs
    user ||--o{ caso : opens

    lote_ingesta |o--o{ evento : contains
    proveedor |o--o{ evento : supplies
    persona |o--o{ evento : requests
    persona |o--o{ evento : approves

    control ||--o{ control_senal : weights
    senal ||--o{ control_senal : "used in"

    evento ||--o{ alerta : raises
    control ||--o{ alerta : evaluates
    alerta ||--o{ alerta_senal : "breakdown[]"
    senal |o..o{ alerta_senal : "names"
    alerta ||--o{ revision : "reviewed by"
    alerta ||--o{ caso : "escalated to"
```

## Detail

Entity-relationship view of `packages/db/src/schema/mpd.ts`. `created_at` and `updated_at` are omitted from every table. Of the Better-Auth tables, only `user` is shown; `session`, `account` and `verification` are auth plumbing.

```mermaid
erDiagram
    user {
        text id PK
        text name
        text email UK
    }
    perfil {
        text user_id PK, FK
        text rol "encargado | comite | auditor"
    }

    proveedor {
        text rut PK
        text razon_social
        timestamp fecha_constitucion
        boolean flag_pep
        integer causas_judiciales
        timestamp enriquecido_en
        text enriquecido_desde
    }
    persona {
        text rut PK
        text nombres
        text apellido_paterno
        text apellido_materno
        text cargo
    }
    lote_ingesta {
        text id PK
        text nombre_archivo
        integer filas_leidas
        integer filas_aceptadas
        text actor_id FK
    }
    evento {
        text id PK
        text tipo "compra | pago | transferencia"
        timestamp fecha
        real monto
        text proveedor_rut FK
        text solicitante_rut FK
        text aprobador_rut FK
        json datos "type-specific payload"
        json fila_original "CSV row as received"
        text lote_id FK
    }

    senal {
        text codigo PK
        text nombre
        text descripcion
        text familia "intrinseca | relacional"
        text lee
        text tipo_evento "null = any type"
    }
    control {
        text id PK
        text codigo UK
        text nombre
        text descripcion
        text delito "corrupcion_entre_particulares | lavado_de_activos"
        text tipo_evento
        real umbral_alerta
        real umbral_media
        real umbral_alta
        json parametros
        integer version
        boolean activo
        text autorado_por FK
    }
    control_senal {
        text control_id PK, FK
        text senal_codigo PK, FK
        real peso
        integer orden
    }

    alerta {
        text id PK
        text evento_id FK
        text control_id FK
        text control_codigo "frozen at run time"
        integer control_version
        json definicion_snapshot "definition that ran"
        real score
        text banda "baja | media | alta"
        text estado "abierta | en_revision | descartada | escalada | cerrada"
    }
    alerta_senal {
        text id PK
        text alerta_id FK
        text senal_codigo "no FK, kept as evaluated"
        boolean disparo
        real peso
        real contribucion
        text detalle "why it fired"
        json datos
        integer orden
    }
    revision {
        text id PK
        text alerta_id FK
        text accion "revisar | descartar | escalar | cerrar"
        text justificacion
        text actor_id FK
    }
    caso {
        text id PK
        text alerta_id FK
        text delito
        text resumen
        text abierto_por FK
    }

    user ||--o| perfil : "has rol"
    user |o--o{ lote_ingesta : uploads
    user |o--o{ control : authors
    user ||--o{ revision : performs
    user ||--o{ caso : opens

    lote_ingesta |o--o{ evento : contains
    proveedor |o--o{ evento : supplies
    persona |o--o{ evento : requests
    persona |o--o{ evento : approves

    control ||--o{ control_senal : weights
    senal ||--o{ control_senal : "used in"

    evento ||--o{ alerta : raises
    control ||--o{ alerta : evaluates
    alerta ||--o{ alerta_senal : "breakdown[]"
    senal |o..o{ alerta_senal : "names"
    alerta ||--o{ revision : "reviewed by"
    alerta ||--o{ caso : "escalated to"
```

## Notes

- Controles are rows: `control` plus its weighted `control_senal` entries fully describe what a control does. The detector code is registered by `senal.codigo`.
- `alerta_senal` is the persisted `breakdown[]`. It is never recomputed, and together with `definicion_snapshot` it keeps an Alerta readable as the decision it was, even after its control changes.
- `revision` is append-only. An Alerta's state changes only through new revisions, and `justificacion` is required on descartar and cerrar.
- `proveedor` holds the latest enrichment for each RUT. The point-in-time record is `evento.fila_original`.
- Roles live in `perfil` rather than on `user`, so the domain stays out of the Better-Auth schema.
