<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
  <img src="assets/hero-light.svg" width="100%" alt="The word SKILLS in tall, clean letters. The I is a red pocketknife with its tools open: a blade, a pen nib, a mouse pointer, a magnifying glass, a corkscrew, a strip of film and a bottle opener.">
</picture>

These are my skills for <a href="https://claude.com/product/claude-code"><img src="assets/stamp-claude-code.svg" align="absmiddle" alt="Claude Code"></a>, <a href="https://openai.com/codex/"><img src="assets/stamp-codex.svg" align="absmiddle" alt="Codex"></a>, <a href="https://cursor.com/"><img src="assets/stamp-cursor.svg" align="absmiddle" alt="Cursor"></a> and other coding agents.

```bash
npx skills@latest add perkzen/skills
```

To get newer versions later, run `npx skills@latest update`.

<p align="center">
  <a href="#before-after-video"><img src="assets/cards/before-after-video.svg" width="32%" alt="before-after-video: a strip of film with the old and the new version of a list"></a>
  <a href="#flow-review"><img src="assets/cards/flow-review.svg" width="32%" alt="flow-review: one screen leads to two others, one with a tick and one with a cross"></a>
  <a href="#improve-architecture"><img src="assets/cards/improve-architecture.svg" width="32%" alt="improve-architecture: a tangled rope runs into a neat stack of blocks"></a>
  <a href="#kiss"><img src="assets/cards/kiss.svg" width="32%" alt="kiss: red lips"></a>
  <a href="#pr"><img src="assets/cards/pr.svg" width="32%" alt="pr: a page with a before and an after picture, stamped with a tick"></a>
  <a href="#release-watch"><img src="assets/cards/release-watch.svg" width="32%" alt="release-watch: a stopwatch"></a>
</p>

## [before-after-video](skills/before-after-video/SKILL.md)

Records a side-by-side video of a UI change. Both versions play the same steps at the same moment.

<img src="assets/before-after-video.gif" width="100%" alt="A packing list before and after a redesign, side by side. The same items are ticked off on both at the same moment.">

```text
Make a before/after video of this PR.
```

Needs `ffmpeg`, Chrome, and Playwright in your project.

## [flow-review](skills/flow-review/SKILL.md)

Takes a picture of every state of a UI change, on phone and desktop, and draws them as flows. The arrows split for each outcome: green when it works, red when it fails. Press Play to walk through it all.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/flow-review-dark.webp">
  <img src="assets/flow-review-light.webp" width="100%" alt="A flow review of a packing list. Play is pressed, and the view goes from screen to screen along the arrows: the list, the empty form, saving, and a green arrow to the added item. Then it pulls back to the whole flow, where a red arrow leads from saving to the screen where the server refused.">
</picture>
</p>

```text
Make a flow review of this PR.
```

Needs Chrome, and Playwright in your project. To put the review in the PR description too, it also needs `ffmpeg` and the GitHub CLI, 2.99 or newer.

## [improve-architecture](skills/improve-architecture/SKILL.md)

Finds the tangled parts of a codebase and fixes them. It works on its own branch, keeps the behavior the same, and makes one tested commit per refactor. There is no report to read and nothing to approve along the way.

```text
/improve-architecture the checkout code
```

Based on [improve-codebase-architecture](https://github.com/mattpocock/skills/tree/main/skills/engineering/improve-codebase-architecture) by Matt Pocock, which shows you a report and lets you choose.

## [kiss](skills/kiss/SKILL.md)

Keep it simple, stupid. Says the agent's last message again, short and in plain words.

```text
/kiss
```

## [pr](skills/pr/SKILL.md)

Opens a pull request that is quick to review. The description says why the change exists, shows its shape, proves it works and warns what could break.

```text
Open a PR for this.
```

Needs the [GitHub CLI](https://cli.github.com/).

## [release-watch](skills/release-watch/SKILL.md)

Watches a release for an hour and tells you if it broke something. It notes how production looked before, then compares requests, logs, errors, speed and product events with that. It never rolls back on its own.

```text
I just released. Watch it for an hour.
```

Needs access to your hosting logs and error tracker, through an MCP server or a command line tool.

---

Everything here is under the [MIT License](LICENSE).
