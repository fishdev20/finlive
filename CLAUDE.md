@AGENTS.md

# Claude Code only

- Project skills are linked from `.claude/skills/` to `.agents/skills/`. Edit the originals.
- `.claude/settings.json` asks before edits to application files. A prompt there means the manual implementation policy applies: continue only if the user asked for that edit.
- Keep project facts in the repository, not in Claude's own memory, so that Codex sees them too.
