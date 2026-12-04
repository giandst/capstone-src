# Architecture

Container view of the platform supporting the Modelo de Prevención del Delito.

```mermaid
flowchart LR
    subgraph usuarios["Usuarios"]
        encargado(["Encargado de cumplimiento<br/>operates the modelo"])
        comite(["Comité<br/>resolves escalated Casos"])
        auditor(["Auditor<br/>reads everything, writes nothing"])
    end

    subgraph web["apps/web — React + TanStack Router"]
        rutas["Rutas<br/>dashboard · ingesta · alertas<br/>casos · controles · efectividad"]
        ui["packages/ui<br/>shadcn/ui"]
        rutas --> ui
    end

    subgraph server["apps/server — Hono on Bun"]
        authRoute["/api/auth/*"]
        trpcRoute["/trpc/*"]
        estaticos["Static web build<br/>(portable mode, WEB_DIR)"]
    end

    subgraph api["packages/api — tRPC"]
        roles["Procedure builders<br/>lectura · encargado · comité"]
        router["mpd router<br/>ingesta · alertas · casos<br/>controles · efectividad"]
        servicios["mpd services<br/>ingesta · evaluación · efectividad"]
        subgraph motor["motor"]
            senales["Señales registry<br/>detectors"]
            puntuar["puntuar()<br/>returns { score, breakdown[] }"]
        end
        roles --> router --> servicios --> puntuar
        puntuar --> senales
    end

    authPkg["packages/auth<br/>Better-Auth"]

    subgraph db["packages/db — Drizzle"]
        esquema["Schema<br/>Proveedor · Evento · Señal · Control<br/>Alerta · revisión · Caso · perfil"]
    end

    sqlite[("SQLite file<br/>bun:sqlite")]
    turso[("Turso<br/>libsql")]

    usuarios --> rutas
    rutas -- "tRPC over HTTP" --> trpcRoute
    rutas -- "session cookie" --> authRoute
    usuarios -. "portable mode" .-> estaticos

    authRoute --> authPkg
    trpcRoute --> roles
    roles -- "session + rol" --> authPkg

    servicios --> esquema
    authPkg --> esquema
    esquema -- "local URL" --> sqlite
    esquema -- "remote URL" --> turso

    classDef rol fill:#fde68a,stroke:#b45309,color:#000
    class encargado,comite,auditor rol
```

## Notes

- Controles are declarative rows that a single engine evaluates. Adding a delito means adding configuration, not writing new code.
- The scorer always returns `{ score, breakdown[] }`, so every Alerta can be explained one señal at a time.
- The auditor can read everything and write nothing. This keeps the evaluation of the modelo independent.
- Portable mode serves the web build, the API and a local SQLite file from one Bun executable.
