# Skills

My agent skills for Claude Code, Codex, Cursor and other coding agents.

## Install

```bash
npx skills@latest add perkzen/skills
```

The installer lets you pick which skills to install and which agents to install them for.

Install a single skill:

```bash
npx skills@latest add perkzen/skills --skill hello-world
```

Update installed skills:

```bash
npx skills@latest update
```

## Adding a skill

Create `skills/<skill-name>/SKILL.md`:

```markdown
---
name: skill-name
description: What it does and when the agent should use it.
---

Instructions for the agent.
```

Extra files (scripts, references, templates) can sit next to `SKILL.md` in the same folder. Commit and push; `npx skills update` picks up the change.
