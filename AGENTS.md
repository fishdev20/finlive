# FinLive agent instructions

Canonical rules for every coding agent (Claude Code, Codex). `CLAUDE.md` imports this file. Do not copy these rules elsewhere.

## Start and finish

1. Read `docs/HANDOFF.md`. Compare its branch, commit and file status with Git before trusting it, and report any mismatch.
2. Find the active task in `docs/tasks/BACKLOG.md` and read its OpenSpec change.
3. When the user stops work or switches agents, update the handoff with the `handoff` skill. Do not update it after a question, a review or a hint.

## Project

FinLive shows live public transport in Finland: national trains (Digitraffic) and HSL buses, trams, metro, commuter trains and ferries. One URL serves people as HTML and agents as Markdown or JSON.

Stack: React 19, TanStack Router and Query, Tailwind CSS 4, shadcn/ui on Base UI, MapLibre, Hono on Cloudflare Workers, Zod, TypeScript, Vitest, Playwright, pnpm.

## Manual implementation policy

**The user writes the application code.** Agents act as architects, planners, mentors, reviewers and verifiers.

- Do not create, edit or delete files in `src/`, `worker/`, `shared/`, `tests/`, `e2e/`, `scripts/`, `public/` or `.github/`, or the build configuration and dependency files in the root, unless the user asks for that specific edit.
- "Start the next task", "continue" and "apply the change" mean guide the user through it. They are not requests to edit code.
- Explain with short snippets. Do not write out the full solution unless asked.
- Do not hand implementation to subagents unless the user explicitly asks.
- When a task calls for it, agents may write OpenSpec artifacts, `docs/`, the backlog and the handoff.
- A review changes no files at all, the backlog and handoff included.

These rules override the defaults of any skill or plugin, including `openspec-apply-change`, `executing-plans`, `subagent-driven-development` and `test-driven-development`.

## Workflow

Explore → propose → plan tasks → user implements → review → verify → sync specs → archive.

- OpenSpec (`openspec/`) is the only specification system. Do not save specs or plans under `docs/superpowers/` or anywhere else.
- Each fact has one home. OpenSpec holds requirements, design and acceptance criteria. `docs/tasks/BACKLOG.md` holds status, priority, dependencies and evidence.
- Significant decisions are recorded in `docs/decisions/`.
- Use the project skills in `.agents/skills/`. The `openspec*` ones are generated, so do not edit them.

## Architecture constraints

- One public URL serves HTML, Markdown and JSON. Build Markdown and JSON from the resource document, never from rendered HTML.
- Layers: provider → service → resource document → renderer. `docs/ARCHITECTURE.md` lists what each directory must not do.
- `shared/domain` has no provider field names. `src/` never calls a provider directly.
- Unknown stays `null`. Never turn a missing speed into 0 or a missing delay into "on time". Label stale and partial data, and name the source.
- The Workers runtime does not let one request await another request's I/O. Share stored data only.
- Do not claim metrics FinLive does not have, such as history, uptime or punctuality over time.

## Design system

Follow `DESIGN_SYSTEM.md`. In short: semantic tokens only, yellow means brand, primary or selected, status is never colour alone, corners are square and panels flat. Check light and dark, phone and desktop.

## Testing

- `pnpm check` (types, lint, unit and integration tests) for every code change.
- `pnpm test:e2e` when pages, styles or public responses change. Run it one at a time: ports are fixed.
- `pnpm build` after browser tests or benchmarks, because they leave a test build in `dist/`.
- Never report a check as passing unless you ran it and saw the result. Say what was not run.

Details: `docs/TESTING.md`.

## Git

- Do not commit, push, merge, rebase or deploy without the user's approval for that action.
- Never stash, reset, clean or switch branches over someone else's uncommitted work.
- One task has one owner and one branch. Parallel work uses separate worktrees and must not touch the same files.

Branch names, commits, worktrees and pull requests: `docs/WORKFLOW.md`.

## Security

- The GitHub repository is public. Never put secrets, personal data or chat transcripts in files, commits, specs or handoffs.
- Never print or copy `.dev.vars`. Keep the key in `.dev.vars.e2e` empty.
- Secrets stay in the Worker. No endpoint may accept a URL to fetch.
- Escape provider text in Markdown.
- Ask before adding a dependency, third-party skill, plugin or MCP server.

## More context

| Question | Document |
| --- | --- |
| What exists, what is planned, what is broken | `docs/PROJECT_CONTEXT.md` |
| What comes next | `docs/ROADMAP.md` |
| How it works | `docs/ARCHITECTURE_OVERVIEW.md`, then `docs/ARCHITECTURE.md` |
| Why it is built this way | `docs/decisions/` |
