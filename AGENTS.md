## Навигация по проекту

Сначала прочитайте [CODEMAP.md](CODEMAP.md): действующие страницы, данные, стили и проверки. Визуальные требования — [DESIGN.md](DESIGN.md), граница финансовых операций — [SECURITY.md](SECURITY.md). Не возвращайте удалённые демостраницы или старые макеты. `npm run check:unused` должен проходить.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## PolyDesk deployment

The application uses Supabase directly through its official SDKs and CLI. Never add a demo seed or load legacy localStorage financial state. Production starts with empty user-owned data. Financial writes are server-only and require verified upstream data; do not turn the estimate engine into an execution provider.

Deployment is connected to `dimaqim/polydesk` branch `main` through Vercel. For the currently authorized release, commit and push only after typecheck, lint, tests, build and secret scanning pass. Keep `.env*`, `.deploy/`, `.vercel/`, `.agents/`, screenshots and test traces out of commits. Supabase service keys never use NEXT_PUBLIC_. SQL files are append-only once applied.
