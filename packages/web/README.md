# Web

The React frontend and Hono API run on one origin: pages at `/`, API at `/api`. Vite serves both during development; Bun serves both in production.

| Path | Owns |
| --- | --- |
| `src/frontend/` | React pages, components, styles, and typed API queries |
| `src/backend/` | API procedures, auth, database, and business rules |
| `src/shared/` | Shared types and pure helpers |
| `src/web/`, `src/api/`, `src/__server.ts` | Runable entrypoints and framework adapters |
| `public/`, `drizzle/` | Static assets and SQL migrations, respectively |

From the repository root, run `bun run dev`, `bun run typecheck`, or `bun run build`. These commands target web only. The port comes from `__ports.cjs`. Environment configuration stays in the repository root `.env`; neither frontend nor backend needs a separate copy.

From this package, run `bun test tests/surface.test.ts src/backend/services` for local regression tests. The surface tests run against disposable SQLite.
