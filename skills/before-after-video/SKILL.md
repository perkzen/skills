---
name: before-after-video
description: Records a side-by-side before/after video of a UI change by playing the same steps on both versions in Chrome. Use when the user wants a before/after or comparison video of a PR, branch or redesign.
---

# Before/after video

One MP4: BEFORE on the left, AFTER on the right, both doing the same thing at the same moment, with captions, zoomed crops and slow motion. `scripts/before-after.mjs`, next to this file, does the recording and editing. You write a **plan**: a file listing the scenes to play.

Needs `ffmpeg`, Chrome, and Playwright in the project (without it, the script prints the install command).

## 1. List what a user would see change

Read the whole diff and list every visible change. Each one gets a scene, or a reason it can't be shown that you tell the user at the end. Leave out screens that didn't change.

## 2. Serve both versions

BEFORE is the merge base (`git merge-base <base> <head>`), AFTER is the head. Give each its own worktree and a free port. If the project only runs on one port, serve and record one version at a time, and clear the framework's build cache when you switch commits.

- Give both sides the same data, from a local or test database. The scenes click real buttons, so keep them away from production, payments and anything that sends messages.
- Leave servers you didn't start running.

Done when you have opened both URLs and each shows its own version of the change.

## 3. Write the plan

Put it in a gitignored folder. Everything the script makes lands in `out/` beside it.

```js
// plan.mjs
const menu = [420, 240, 440, 275]; // x, y, width, height in page pixels

export default {
  before: { label: "main 1a2b3c4", url: "http://localhost:4001" },
  after: { label: "PR head 5d6e7f8", url: "http://localhost:4002" },
  hide: ["nextjs-portal"], // dev badges
  setup: async ({ context, side, url }) => {
    await context.addCookies([{ name: "session", value: process.env.SESSION_COOKIE, url }]);
  },
  scenes: [
    {
      name: "menu",
      title: "Payment menu",
      path: "/billing",
      ready: (page) => page.getByRole("button", { name: "Options" }).waitFor(),
      run: async ({ page, beat, click }) => {
        await beat("rest", 1500);
        await beat("open", 1500, () => click(page.getByRole("button", { name: "Options" })));
      },
      clips: [
        { beat: "rest", caption: "the new card" },
        { beat: "open", caption: "open the options", crop: menu },
        { beat: "open", caption: "the same click", crop: menu, from: 0.55, seconds: 0.5, stretch: 5 },
      ],
    },
  ],
};
```

Logins never go in the plan. Keep them in an env file next to it, and load that file by starting the commands below with `node --env-file=<file>`. If only the user can sign in, ask them to fill in the file, and don't open it.

A **beat** is one action with a fixed length in milliseconds. Both sides get the same length, which keeps them in step. A **clip** is what the viewer sees of a beat: one beat can feed several clips.

| Where | Field | Meaning |
| --- | --- | --- |
| plan | `viewport` | page size, 1280x800 by default |
| plan, scene | `context` | Playwright context options: `colorScheme`, `storageState`, `isMobile`, `userAgent` |
| plan | `allowHosts` | other hosts the page may navigate to, such as a sign-in host; the rest are blocked and new tabs are closed |
| plan | `launchArgs` | extra Chrome flags, such as `--use-fake-device-for-media-stream` |
| scene | `ready` | waits for the screen and gets it into its starting state, off camera |
| scene | `run` | gets `page`, `side`, `beat`, `click`, `glide` (move the cursor) and `slow` |
| clip | `from`, `seconds` | the part of the beat to show; all of it by default |
| clip | `stretch` | slows the recording by that factor; the SLOWED badge is added for you |

Choosing clips:

- **Small change** (an icon, spacing): the whole screen first, then a crop.
- **Fast change** (under about 300 ms): normal speed first, then slowed. `await slow(5)` before a beat makes Chrome play CSS animations slower, which is smoothest. Motion driven by JavaScript ignores it, so use `stretch` there.
- **Scenes with the same `title`** in a row share one section.
- **Selectors** must match on both sides. When the change renamed something, use a regex or branch on `side`.

## 4. Rehearse

```bash
node <this skill>/scripts/before-after.mjs rehearse plan.mjs before
node <this skill>/scripts/before-after.mjs rehearse plan.mjs after
```

This also warms up dev servers, so the first compile isn't in the recording. Look at the screenshots in `out/rehearsal/`. `hide` can hide an error overlay too, so read the page errors the script prints and compare the two sides.

Check what BEFORE really does here. PR descriptions are sometimes wrong about the old behavior, and the captions have to match the recording.

Done when every scene prints `ok` on both sides and each screenshot shows what its caption says. A scene that changes data starts from the changed data next time: reset it before each run.

## 5. Record, compose, check

```bash
node <this skill>/scripts/before-after.mjs record plan.mjs before
node <this skill>/scripts/before-after.mjs record plan.mjs after
node <this skill>/scripts/before-after.mjs compose plan.mjs
node <this skill>/scripts/before-after.mjs sheet plan.mjs
```

Add scene names to redo only those: `record plan.mjs after menu`. Changing captions, crops or timing only needs `compose`.

Open every image in `out/sheets/`. Done when, in each clip:

- both sides are at the same step, and each shows the version its label names
- the change is visible without knowing where to look; otherwise crop closer or slow it down
- there is no error overlay, sign-in page, dev badge, secret or real person's data

## 6. Hand it over

Give the user `out/before-after.mp4` with the start time of each section, which `compose` prints, and the two commits. Add what you couldn't show, and any difference you noticed that the change didn't mention: a side-by-side is good at exposing regressions.

Stop the servers and remove the worktrees you made. The raw frames in `out/before` and `out/after` can reach a gigabyte: keep them while the user may want edits, and say where they are.
