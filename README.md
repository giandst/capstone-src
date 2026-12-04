# Praxi

Web platform supporting the Chilean **Modelo de Prevención del Delito** required
by **Ley 20.393** and **Ley 21.595**. Built as an APT capstone for Ingeniería en
Informática at Duoc UC.

The product's output is a **defensible evidence trail**, not a dashboard: months
later it has to answer *was this control operating, who was responsible, who
reviewed it, and what was decided despite the warning?*

---

## Run the demo

Two commands from a clean clone. No `.env`, no database setup, no Docker.

```bash
bun install
./empaquetar.sh
```

That produces `dist-portable/`, a self-contained folder with the executable, the
built web app, a seeded database and the demo CSV files. Then:

```bash
cd dist-portable && ./INICIAR.sh
```

Open **http://localhost:3000**. Port in use? `PUERTO=4000 ./INICIAR.sh`.

`dist-portable/` runs on any Linux x64 machine with no Bun, no Node and no
repository — copy the folder to a USB stick and it works. It is not committed
(80+ MB); each person builds it once with `./empaquetar.sh`.

### Demo accounts

Password for all three: `demo1234`. The login screen also has one-click buttons.

| Correo   | Persona                 | Rol                      | Can |
|----------|-------------------------|--------------------------|-----|
| `a@a.cl` | Daniela Fuentes Carrasco| encargado de cumplimiento| Ingest CSV, author controles, work the queue |
| `b@b.cl` | Rodrigo Aravena Soto    | comité de ética          | Resolve escalated alertas only |
| `c@c.cl` | Claudia Mellado Rivas   | auditor externo          | Read everything, change nothing |

The roles are not cosmetic. An escalated alerta can only be resolved by the
comité, and the comité cannot touch one that was not escalated — the rule depends
on the alerta's *estado*, not only on the rol. The auditor is read-only by
design: Ley 20.393 art. 4 requires evaluation by an independent third party, and
an evaluator who can alter what they evaluate is not independent.

### A demo path that shows the whole argument

1. **Daniela** opens the top alerta (score 1.00) and reads why it fired — four
   señales with their weight and contribution, beside the ficha del control that
   produced them.
2. She escalates it with a written justificación. Her panel then reports it as
   sitting with the comité.
3. **Rodrigo** finds it in his queue, opens a caso and closes it with his own
   justificación.
4. **Claudia** reads the trail: both actors, each with their rol, and what each
   one decided.

---

## Develop

Running the dev servers (rather than the packaged build) needs env files:

```bash
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env
bun run db:push      # apply the schema
bun run dev          # web on :3001, API on :3000
```

### Checks

```bash
bun run check-types       # types across every workspace
bun run check             # Biome — note: rewrites files
bun test packages/api     # the test suite
bun run verificar-dataset # the demo dataset against its ground truth
```

---

## How it works

Three layers: **eventos → señales → controles**.

A `control` is **declarative data, not code**. It names which evento type it
watches, which señales it composes, their weights, its thresholds and which
delito it is bound to. The engine executes it with no per-control code path, so
adding a delito is configuration. The same definition is rendered as the **ficha
del control** that the auditor reads — a second representation of a control
anywhere would be a defect.

The scorer returns `{ score, breakdown[] }` and never a bare number. The
breakdown is **persisted** alongside the alerta rather than recomputed at read
time: the auditor asks about the decision as it was made, not as it would be made
today. The `revision` table is append-only.

### Layout

```
apps/
  web/        React + TanStack Router (file-based routes)
  server/     Hono — serves the tRPC API and, in portable mode, the web app
packages/
  api/        tRPC routers, the motor (señal detectors, scoring)
  db/         Drizzle schema, seeds
  auth/       Better-Auth
  ui/         shared shadcn/ui primitives
  env/        validated environment
datasets/demo/      synthetic CSV with ground truth held outside it
_bmad-output/       the SPEC and its companions — the canonical contract
```

Stack: Bun, Turborepo, TypeScript, Drizzle over SQLite/Turso, Biome.

### Conventions

Code, comments, commits and documentation in **English**. Business and domain
terminology stays in **Spanish**, accents included, and is never translated:
*control, señal, evento, alerta, caso, delito, proveedor, encargado de
cumplimiento*. This holds in schema columns, tRPC procedure names and UI copy
alike.
