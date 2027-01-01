---
name: flow-review
description: Takes a picture of every state of a UI change in Chrome, on phone and desktop, and puts them on one page with a recording of each flow. Use when the user wants a flow review, or to see every screen or state of a feature.
---

# Flow review

One page that shows a UI change without clicking through the app: each flow as a short recording and one picture per state, on phone and desktop, taken from the running app. `scripts/flow-review.mjs`, next to this file, takes the pictures and builds the page. You write a **plan**: a file with the flows to play.

Needs `ffmpeg`, Chrome, and Playwright in the project (without it, the script prints the install command).

If the project has its own flow-review skill (a different `SKILL.md` in `.claude/skills/flow-review/` or `.agents/skills/flow-review/`), follow that one instead: it knows the app.

## 1. List the flows and states

Read the whole diff, or the code of the feature the user named. A **flow** is one thing a user does, such as adding an item. A **state** is what they see at one moment of it. Look for:

- loading, loaded, empty and failed
- forms: untouched, invalid, saving, saved, refused
- every tab, filter, toggle and step
- every dialog, sheet and menu
- disabled controls, with the text that says why
- the rest of a page that is longer than the screen
- other viewers: a screen that depends on the plan, the role or a new account gets a flow for each

Done when every part a user can see is in at least one state, or on a list of what you can't show.

## 2. Serve the change

Run this checkout with a local or test database, and use a test account. The flows press real buttons, so end each one before it spends money, sends a message or deletes something you didn't make. Leave servers you didn't start running.

Done when the URL shows the change.

## 3. Write the plan

Put it in a gitignored folder. Everything the script makes lands in `out/` beside it.

```js
// plan.mjs
export default {
  title: "Packing list",
  about: "Signed in as Ana, whose list has eleven items.",
  url: "http://localhost:4001",
  style: "nextjs-portal { display: none }", // dev badges
  setup: async ({ context, url }) => {
    await context.addCookies([{ name: "session", value: process.env.SESSION_COOKIE, url }]);
  },
  flows: [
    {
      name: "add",
      title: "Add an item",
      run: async ({ page, state, press, hold }) => {
        await page.goto("/");
        await press(page.getByRole("button", { name: "Add item" }));
        await state("Empty form");
        await page.getByLabel("Name").fill("Travel adapter");
        const release = await hold("**/api/items");
        await press(page.getByRole("button", { name: "Save" }));
        await state("Saving");
        release();
        await page.getByText("Travel adapter added").waitFor();
        await state("Added");
      },
    },
  ],
};
```

Logins never go in the plan. Keep them in an env file next to it, and load that file by starting the commands below with `node --env-file=<file>`. If only the user can sign in, ask them to fill in the file, and don't open it.

`state` takes the picture half a second after the call. Wait for the content before it, as with "Added" above.

| Where | Field | Meaning |
| --- | --- | --- |
| plan | `title`, `about` | the page's heading, and one line on whose account and data it shows |
| plan | `style` | CSS for the pictures only: hide dev badges, blur private data |
| plan | `setup` | runs before every flow, each in a fresh browser profile; gets `context`, `device`, `flow` and `url` |
| plan | `notes` | a list of what to look at, shown above the pictures |
| plan | `launchArgs` | extra Chrome flags, such as `--use-fake-device-for-media-stream` |
| plan, flow | `devices` | `["phone"]` or `["desktop"]`; both by default |
| plan, flow | `context` | Playwright context options: `colorScheme`, `storageState`, `locale` |
| flow | `name`, `title` | the name is for the command line (a-z, 0-9 and dashes), the title for the page |
| flow | `run` | gets `page`, `device`, `state`, `press` (taps on the phone, clicks on the desktop) and `hold` (freezes matching requests until you call what it returns) |
| flow | `images` | in place of `run`, pictures you took yourself: `[["Caption", "file.png"]]`, with paths from the plan's folder |

Getting to the harder states:

- **Loading**: `hold` the request before you open the page. A skeleton that the server streams can't be held: get to the page by a click on another page, wait for the skeleton and use `state("Loading", { settle: 0 })`.
- **Failed**: `page.route("**/api/items", (route) => route.fulfill({ status: 500 }))` brings up the app's real error screen. Say in `notes` that you caused it.
- **Changed data** is still there on the next run, and the desktop runs after the phone. Reset it in `setup`.
- **Welcome dialogs and cookie banners** come back in every flow. Mark them as seen in `setup`, with a cookie or `context.addInitScript(() => localStorage.setItem("welcomed", "1"))`.
- **Only on one device**, such as scrolling down on the phone: put it at the end of the flow, inside `if (device === "phone")`, so that both devices keep the same numbers.
- **Two copies of a control**, one per screen size: add `.filter({ visible: true })`.
- **Screens Chrome can't reach**, such as a native app: take the pictures in a simulator and pass them as `images`, with `devices: ["phone"]`.

## 4. Take the pictures

```bash
node <this skill>/scripts/flow-review.mjs capture plan.mjs
```

Add a device or flow names to redo only those: `capture plan.mjs phone add`.

Done when every flow prints `ok` and you know the cause of each page error and warning under it. A failed request can look like a normal empty screen.

## 5. Build the page and check it

```bash
node <this skill>/scripts/flow-review.mjs page plan.mjs
```

Open every `overview.png` it lists, and the busiest pictures at full size. Done when each picture:

- shows what its caption says, with nothing left over from the step before
- has no text or control that is cut off, overlapping or off the screen
- has no error overlay, sign-in page, dev badge, secret or real person's data

If the change is your own work, fix what it got wrong and capture again. Otherwise leave the code as it is.

Write `notes` last, since the numbers follow the order of the plan: every problem that stays and every question for the user, with the number of its picture (2.3 is the third state of the second flow). Then run `page` again.

## 6. Hand it over

Give the user `out/review.html`. If you have a tool that publishes private pages, such as Claude Code's Artifact, publish it there together with the pictures and recordings it links to, and give them the link.

When the user wants it in the pull request:

```bash
node <this skill>/scripts/flow-review.mjs pr plan.mjs 123
```

This adds each flow's overview and recording to the end of the description, where everyone who can open the PR sees them. Running it again replaces them. It needs `gh` 2.99 or newer and write access.

Tell the user what the pictures brought to light and what they don't cover. The phone is Chrome posing as an iPhone, so bugs that only Safari has don't show.

Stop the servers you started, and put back the data your flows changed.
