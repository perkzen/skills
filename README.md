<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
  <img src="assets/hero-light.svg" width="100%" alt="The word SKILLS in tall, clean letters. The I is a red pocketknife with its tools open: a blade, a pen nib, a mouse pointer, a magnifying glass, a corkscrew, a strip of film and a bottle opener.">
</picture>

These are my skills for <a href="https://claude.com/product/claude-code"><img src="assets/stamp-claude-code.svg" align="absmiddle" alt="Claude Code"></a>, <a href="https://openai.com/codex/"><img src="assets/stamp-codex.svg" align="absmiddle" alt="Codex"></a>, <a href="https://cursor.com/"><img src="assets/stamp-cursor.svg" align="absmiddle" alt="Cursor"></a> and other coding agents.

```bash
npx skills@latest add perkzen/skills
```

To get newer versions later, run `npx skills@latest update`.

## before-after-video

[This skill](skills/before-after-video/SKILL.md) records a side-by-side video of a UI change. Both versions play the same steps at the same moment.

<img src="assets/before-after-video.gif" width="100%" alt="A packing list before and after a redesign, side by side. The same items are ticked off on both at the same moment.">

Ask your agent for one:

> Make a before/after video of this PR.

It needs `ffmpeg`, Chrome, and Playwright in your project.

## flow-review

[This skill](skills/flow-review/SKILL.md) takes a picture of every state of a UI change, on phone and desktop, and draws them as flows. Arrows run from the button you press to the screen it opens, and split for each outcome: green when it works, red when it fails. Press Play to walk through it all, zoom in and out, or press the buttons in the pictures yourself.

<img src="assets/flow-review.gif" width="100%" alt="A flow review of a packing list: seven phone screens joined by thin arrows on a light grey canvas. Play is pressed, and the view flies from the list to the empty form, the missing name and saving. There it splits in two: green when the item is added, red when the server refuses it. Then the same flow is shown on the desktop.">

Ask your agent for one:

> Make a flow review of this PR.

It needs Chrome, and Playwright in your project. Ask it to put the review in the PR description too: that takes `ffmpeg` and the GitHub CLI, 2.99 or newer.

## improve-architecture

[This skill](skills/improve-architecture/SKILL.md) finds the tangled parts of a codebase and fixes them. It works on its own branch, keeps the behavior the same, and makes one tested commit per refactor. There is no report to read and nothing to approve along the way.

Type it in any project, with an area if you have one in mind:

> /improve-architecture the checkout code

It is based on [improve-codebase-architecture](https://github.com/mattpocock/skills/tree/main/skills/engineering/improve-codebase-architecture) by Matt Pocock, which shows you a report and lets you choose.

## kiss

Keep it simple, stupid. [This skill](skills/kiss/SKILL.md) says the agent's last message again, short and in plain words.

Type it after an answer that is too long:

> /kiss

## pr

[This skill](skills/pr/SKILL.md) opens a pull request that is quick to review. The description says why the change exists, shows its shape, proves it works and warns what could break.

Ask your agent for one:

> Open a PR for this.

It needs the [GitHub CLI](https://cli.github.com/).

## release-watch

[This skill](skills/release-watch/SKILL.md) watches a release for an hour and tells you if it broke something. It notes how production looked before, then compares requests, logs, errors, speed and product events with that. It never rolls back on its own.

Ask your agent for one:

> I just released. Watch it for an hour.

It needs access to your hosting logs and error tracker, through an MCP server or a command line tool.

Everything here is under the [MIT License](LICENSE).
