## What

<!-- One or two lines. Link the issue: Closes #… -->

## App and connector

Every feature ships in both (CLAUDE.md, Workflow). Tick what applies, or say why one side can't exist.

- [ ] App UI (mobile, 390px)
- [ ] Connector tool in `src/server/mcp/` (+ `SERVER_INSTRUCTIONS` if Claude should reach for it)
- [ ] Loggable? A kind in `recent_logs` and `undo_log`
- [ ] Shared read/write in `src/server/`, used by both
- [ ] `docs/claude-connector.md` tool table updated
- [ ] Rule 3 checked: no workout or Strava details in any tool answer
- [ ] Not applicable (why):

## Checks

- [ ] `pnpm typecheck && pnpm lint && pnpm test`
- [ ] Migration? `supabase db reset` + `pnpm db:types`, types committed, RLS on new tables
- [ ] Changed `src/ai/`? `pnpm eval` summary pasted below
- [ ] Demo data still fake; demo account refused where it should be
