<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
  <img src="assets/hero-light.svg" width="100%" alt="The word “skills” on a handwriting practice sheet, with numbered strokes to follow. Every letter is traced except the last.">
</picture>

# Agent skills

For Claude Code, Codex, Cursor and other coding agents.

```bash
npx skills@latest add perkzen/skills
```

The installer asks which skills you want and which agents to install them for.

## Skills

### [before-after-video](skills/before-after-video)

Records a side-by-side before/after video of a UI change by playing the same steps on both versions in Chrome.

<img src="assets/before-after-video.gif" width="100%" alt="Side-by-side recording of a packing list before and after a redesign. The same items are ticked off on both at the same moment.">

Ask your agent for a before/after video of a PR, a branch or a redesign, and you get an MP4 like this one. It needs `ffmpeg`, Chrome, and Playwright in your project.

```bash
npx skills@latest add perkzen/skills --skill before-after-video
```

### [hello-world](skills/hello-world)

An example that shows the layout of this repo. It only replies that the install worked.

```bash
npx skills@latest add perkzen/skills --skill hello-world
```

## Updating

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

Scripts, references and templates can sit next to it in the same folder. Commit and push, and `npx skills@latest update` picks up the change.

## License

[MIT License](LICENSE)
