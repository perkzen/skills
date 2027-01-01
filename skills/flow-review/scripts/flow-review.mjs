#!/usr/bin/env node
import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const USAGE = `flow-review.mjs <command> <plan.mjs>

  capture <plan> [phone|desktop] [flow,...]   play the flows and take a picture of every state
  page    <plan>                              build review.html, the recordings and the overviews
  pr      <plan> [number|url]                 put the review in the PR description

Everything is written to out/ next to the plan.`;

const DEVICES = {
  phone: { label: "Phone", width: 402, height: 874, scale: 2, recording: "320:696" },
  desktop: { label: "Desktop", width: 1280, height: 800, scale: 1, recording: "960:600" },
};
const START = "<!-- flow-review:start -->";
const END = "<!-- flow-review:end -->";
const BLOCK = new RegExp(`^${START}$[^]*?^${END}$`, "m");

const [command, planArg, ...rest] = process.argv.slice(2);
if (!["capture", "page", "pr"].includes(command) || !planArg) {
  console.error(USAGE);
  process.exit(2);
}

const run = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const planPath = path.resolve(planArg);
const plan = (await import(pathToFileURL(planPath).href)).default;
const OUT = path.join(path.dirname(planPath), "out");
const PAGE = path.join(OUT, "review.html");

// One entry per flow and device. Flows keep their number on both devices.
function listTakes() {
  const names = plan.flows.map((flow) => flow.name ?? "");
  const bad = names.filter((name, i) => !/^[a-z0-9-]+$/.test(name) || names.indexOf(name) !== i);
  if (bad.length) {
    throw new Error(`Flow name "${bad[0]}": use a-z, 0-9 and dashes, and each name once`);
  }
  const typo = [plan, ...plan.flows].flatMap((o) => o.devices ?? []).find((d) => !(d in DEVICES));
  if (typo) throw new Error(`Device "${typo}": use ${Object.keys(DEVICES).join(" or ")}`);
  return Object.keys(DEVICES).flatMap((device) =>
    plan.flows.flatMap((flow, i) =>
      (flow.devices ?? plan.devices ?? [device]).includes(device)
        ? [{ device, flow, number: i + 1, dir: `${device}/${flow.name}` }]
        : [],
    ),
  );
}

function loadPlaywright() {
  // why: an installed skill has no node_modules, so Playwright comes from the project
  for (const root of [planPath, path.join(process.cwd(), "package.json")]) {
    for (const name of ["playwright-core", "playwright", "@playwright/test"]) {
      try {
        return createRequire(root)(name);
      } catch {}
    }
  }
  throw new Error(
    `Playwright not found. Run: npm install --no-save --prefix "${path.dirname(planPath)}" playwright-core`,
  );
}

async function launch({ chromium }, args = []) {
  // why: Chrome can crash when a page closes, which ends the run, so it is only the fallback
  try {
    return await chromium.launch({ channel: "chromium", args });
  } catch (error) {
    return await chromium.launch({ channel: "chrome", args }).catch(() => {
      throw error;
    });
  }
}

// why: Chrome can start Google's updater, and Playwright then waits minutes for that to end as well
const close = (browser) => Promise.race([browser.close(), sleep(3_000)]);

async function readCommit() {
  try {
    const { stdout: commit } = await run("git", ["rev-parse", "HEAD"]);
    const { stdout: changes } = await run("git", ["status", "--porcelain"]);
    return { commit: commit.trim(), dirty: changes !== "" };
  } catch {
    return {};
  }
}

async function play(browser, userAgent, { device, flow, dir }) {
  const { width, height, scale } = DEVICES[device];
  const folder = path.join(OUT, dir);
  const states = [];
  const problems = [];
  const warnings = new Set();
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });

  const nextFile = (caption, type = ".png") => {
    const slug = caption.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    const file = `${[String(states.length + 1).padStart(2, "0"), slug].filter(Boolean).join("-")}${type}`;
    states.push({ caption, file });
    return path.join(folder, file);
  };

  if (flow.images) {
    for (const [caption, file] of flow.images) {
      await copyFile(path.resolve(path.dirname(planPath), file), nextFile(caption, path.extname(file)));
    }
  } else {
    const phone = device === "phone";
    const context = await browser.newContext({
      baseURL: plan.url,
      viewport: { width, height },
      deviceScaleFactor: scale,
      colorScheme: "light",
      ...(phone && { isMobile: true, hasTouch: true, userAgent }),
      ...plan.context,
      ...flow.context,
    });
    context.setDefaultTimeout(12_000);
    context.setDefaultNavigationTimeout(90_000);
    let page;
    let last;
    try {
      await plan.setup?.({ context, device, flow, url: plan.url });
      page = await context.newPage();
      page.on("pageerror", (e) => warnings.add(`page error: ${e.message.slice(0, 300)}`));
      page.on("console", (m) => {
        if (m.type() !== "error") return;
        // why: Chrome reports a failed request here, but leaves its address out of the text
        const address = m.text().startsWith("Failed to load resource") ? ` ${m.location().url.slice(0, 200)}` : "";
        warnings.add(`page error: ${m.text().slice(0, 300)}${address}`);
      });
      await flow.run({
        page,
        device,
        press: (target) => (phone ? target.tap() : target.click()),
        hold: async (match) => {
          let release;
          const released = new Promise((resolve) => (release = resolve));
          // why: the page can cancel a request while it is held
          await page.route(match, (route) => released.then(() => route.fallback()).catch(() => {}));
          return release;
        },
        state: async (caption, { settle = 500 } = {}) => {
          await sleep(settle);
          const picture = await page.screenshot({ path: nextFile(caption), style: plan.style });
          if (last?.equals(picture)) warnings.add(`"${caption}" looks exactly like "${states.at(-2).caption}"`);
          last = picture;
        },
      });
      if (!states.length) problems.push("the flow never called state()");
    } catch (error) {
      problems.push(error.message.split("\n").slice(0, 6).join(" "));
      const shot = path.join(folder, "failed.png");
      await page?.screenshot({ path: shot }).then(() => problems.push(`see ${shot}`), () => {});
    }
    await context.close();
  }

  if (!problems.length) {
    const take = { states, at: new Date().toISOString(), ...(await readCommit()) };
    await writeFile(path.join(folder, "take.json"), JSON.stringify(take));
  }
  console.log(`${problems.length ? "FAILED" : "ok"}  ${device} ${flow.name}: ${states.length} states`);
  for (const problem of problems) console.log(`    ${problem}`);
  for (const warning of warnings) console.log(`    ${warning}`);
  return !problems.length;
}

async function capture() {
  const wanted = rest.flatMap((arg) => arg.split(","));
  const devices = wanted.filter((name) => name in DEVICES);
  const flows = wanted.filter((name) => !(name in DEVICES));
  const unknown = flows.filter((name) => !plan.flows.some((flow) => flow.name === name));
  if (unknown.length) throw new Error(`No device or flow named ${unknown.join(", ")}`);
  const takes = listTakes().filter(
    ({ device, flow }) =>
      (!devices.length || devices.includes(device)) && (!flows.length || flows.includes(flow.name)),
  );
  if (!takes.length) throw new Error("No flow in the plan runs on that device");

  const playwright = loadPlaywright();
  const browser = await launch(playwright, ["--mute-audio", ...(plan.launchArgs ?? [])]);
  try {
    for (const take of takes) {
      const passed = await play(browser, playwright.devices["iPhone 13"].userAgent, take);
      if (!passed) process.exitCode = 1;
    }
  } finally {
    await close(browser);
  }
}

async function readTakes() {
  return Promise.all(
    listTakes().map(async (take) => {
      const saved = await readFile(path.join(OUT, take.dir, "take.json"), "utf8").catch(() => {
        throw new Error(
          `No pictures of "${take.flow.name}" on ${take.device}. Run: capture ${planArg} ${take.device} ${take.flow.name}`,
        );
      });
      return { ...take, ...JSON.parse(saved) };
    }),
  );
}

async function record({ dir, device, states }) {
  const size = DEVICES[device].recording;
  // why: pictures taken by hand can differ in size and format, so each one is its own input of 1.6 seconds
  const inputs = states.flatMap(({ file }) => ["-framerate", "5/8", "-i", file]);
  const graph = [
    ...states.map((_, i) => `[${i}]scale=${size}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${size}:(ow-iw)/2,setsar=1,format=rgb24[s${i}]`),
    `${states.map((_, i) => `[s${i}]`).join("")}concat=n=${states.length},setpts=N*1.6/TB,split[a][b]`,
    "[a]palettegen[p]",
    "[b][p]paletteuse=dither=bayer:bayer_scale=5",
  ].join(";");
  await run("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex", graph, "recording.gif"], {
    cwd: path.join(OUT, dir),
  });
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const sectionsOf = (takes) =>
  Object.keys(DEVICES)
    .map((device) => ({ device, ...DEVICES[device], takes: takes.filter((t) => t.device === device) }))
    .filter((section) => section.takes.length);

function describeTakes(takes) {
  const day = new Date(takes.map((take) => take.at).sort().at(-1));
  const date = day.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const commits = new Set(takes.filter((take) => take.commit).map((take) => take.commit.slice(0, 7)));
  const at = commits.size ? ` at ${[...commits].join(", ")}` : "";
  const extra = takes.some((take) => take.dirty) ? " with uncommitted changes" : "";
  return `Captured on ${date}${at}${extra}.`;
}

function pageHtml(takes) {
  const dark = "--paper:#151817;--ink:#e9ecea;--quiet:#9aa39e;--line:#343a37;--pen:#ff7485;color-scheme:dark";
  const sections = sectionsOf(takes);
  const figure = (src, caption, number) =>
    `<figure><a href="${src}" target="_blank"><img src="${src}" alt="${escapeHtml(caption)}" loading="lazy"></a><figcaption><b>${number}</b> ${escapeHtml(caption)}</figcaption></figure>`;
  const recording = (dir, still) =>
    `<figure class="recording"><a href="${dir}/recording.gif" target="_blank"><picture><source media="(prefers-reduced-motion: reduce)" srcset="${dir}/${still}"><img src="${dir}/recording.gif" alt="Recording" loading="lazy"></picture></a><figcaption>Recording</figcaption></figure>`;
  const article = ({ dir, device, flow, number, states }) => `
    <article id="${device}-${flow.name}">
      <h3>${number}. ${escapeHtml(flow.title)}</h3>
      <div class="frames">
        ${[
          ...(states.length > 1 ? [recording(dir, states[0].file)] : []),
          ...states.map(({ caption, file }, i) => figure(`${dir}/${file}`, caption, `${number}.${i + 1}`)),
        ].join("\n        ")}
      </div>
    </article>`;
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(plan.title)} flow review</title>
<meta name="claude:search" content="Flow review of ${escapeHtml(plan.title)}: a picture of every state and a recording of every flow, on ${sections.map((s) => s.label.toLowerCase()).join(" and ")}. A screenshot review of a UI change.">
<meta name="claude:viewport-fit-sides" content="cover">
<style>
  :root { --paper:#eff1ef; --ink:#1a1e1c; --quiet:#5d6661; --line:#cfd5d1; --pen:#c4122f }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${dark} } }
  :root[data-theme="dark"] { ${dark} }
  * { box-sizing: border-box }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.5 system-ui, sans-serif }
  main { max-width: 1240px; margin: auto; padding-block: 48px 80px; padding-left: max(20px, env(safe-area-inset-left, 0px)); padding-right: max(20px, env(safe-area-inset-right, 0px)) }
  h1, h2, h3, p, ul, figure { margin: 0 }
  h1 { font-size: 32px; line-height: 1.2; text-wrap: balance }
  h2 { font-size: 24px; line-height: 1.3 }
  h2 small { font-size: 15px; font-weight: 400; color: var(--quiet) }
  h3 { font-size: 17px }
  a { color: inherit }
  a:focus-visible { outline: 3px solid var(--pen); outline-offset: 3px }
  header { display: grid; gap: 8px; max-width: 68ch }
  header p, nav { color: var(--quiet) }
  nav { display: flex; gap: 16px }
  .notes { margin-top: 32px; max-width: 68ch }
  .notes h2 { font-size: 17px; color: var(--pen) }
  .notes ul { padding-left: 20px }
  .notes li { margin-top: 6px }
  .notes li::marker { color: var(--pen) }
  section { margin-top: 56px; scroll-margin-top: 16px }
  article { display: grid; gap: 14px; margin-top: 28px }
  .frames { display: grid; gap: 28px 20px }
  .phone .frames { grid-template-columns: repeat(auto-fill, minmax(min(40%, 220px), 1fr)) }
  .desktop .frames { grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr)) }
  figure { min-width: 0 }
  figure a { display: block }
  img { display: block; width: 100%; height: auto; object-fit: contain; object-position: top; box-shadow: 0 0 0 1px var(--line); border-radius: 6px }
  .phone img { aspect-ratio: 402 / 874; border-radius: 20px }
  .desktop img { aspect-ratio: 1280 / 800 }
  figcaption { margin-top: 8px; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere }
  figcaption b { font-variant-numeric: tabular-nums }
  .recording figcaption { color: var(--quiet) }
  .recording figcaption::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: var(--pen) }
</style>
<main>
  <header>
    <h1>${escapeHtml(plan.title)}</h1>
    <p>${plan.about ? `${escapeHtml(plan.about)} ` : ""}${describeTakes(takes)}</p>
    ${sections.length > 1 ? `<nav aria-label="Devices">${sections.map((s) => `<a href="#${s.device}">${s.label}</a>`).join("")}</nav>` : ""}
  </header>
  ${plan.notes?.length ? `<div class="notes"><h2>What to look at</h2><ul>${plan.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul></div>` : ""}
  ${sections
    .map(
      (s) => `<section class="${s.device}" id="${s.device}">
    <h2>${s.label} <small>${s.width} × ${s.height}</small></h2>${s.takes.map(article).join("")}
  </section>`,
    )
    .join("\n  ")}
</main>
`;
}

async function build() {
  const takes = await readTakes();
  for (const take of takes) if (take.states.length > 1) await record(take);
  await writeFile(PAGE, pageHtml(takes));

  const browser = await launch(loadPlaywright());
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 800 },
      deviceScaleFactor: 2,
      colorScheme: "light",
    });
    await page.goto(pathToFileURL(PAGE).href);
    await page.addStyleTag({ content: ".recording{display:none}.frames{padding:20px;background:var(--paper)}" });
    await page.evaluate(() =>
      Promise.all(
        [...document.images].map((image) => {
          image.loading = "eager";
          return image.decode();
        }),
      ),
    );
    for (const { dir, device, flow } of takes) {
      const file = path.join(OUT, dir, "overview.png");
      await page.locator(`#${device}-${flow.name} .frames`).screenshot({ path: file });
      console.log(file);
    }
  } finally {
    await close(browser);
  }
  console.log(PAGE);
}

function prBlock(takes) {
  const flow = ({ dir, flow, number, states }, open) => {
    const captions = states.map(({ caption }, i) => `${number}.${i + 1} ${caption}`).join(", ");
    return [
      `<details${open ? " open" : ""}>`,
      `<summary><b>${number}. ${escapeHtml(flow.title)}</b></summary>`,
      "",
      `![${captions.replace(/[\\[\]]/g, "\\$&")}](./${dir}/overview.png)`,
      ...(states.length > 1 ? ["", `![Recording](./${dir}/recording.gif)`] : []),
      "",
      "</details>",
    ];
  };
  return [
    START,
    "## Flow review",
    "",
    `${plan.about ? `${escapeHtml(plan.about)} ` : ""}${describeTakes(takes)}`,
    ...(plan.notes?.length ? ["", "**What to look at**", "", ...plan.notes.map((note) => `- ${escapeHtml(note)}`)] : []),
    ...sectionsOf(takes).flatMap((s) => ["", `### ${s.label}`, "", ...s.takes.flatMap((take, i) => flow(take, i === 0))]),
    END,
  ].join("\n");
}

async function publish() {
  const takes = await readTakes();
  const { stdout } = await run("gh", ["pr", "view", ...rest, "--json", "url,body,headRefOid"]);
  const { url, body, headRefOid } = JSON.parse(stdout);
  if (takes.some((take) => take.dirty || take.commit !== headRefOid)) {
    console.log(`The PR is at ${headRefOid.slice(0, 7)}. ${describeTakes(takes)} Capture again if the UI changed in between.`);
  }

  const block = prBlock(takes);
  const next = BLOCK.test(body)
    ? body.replace(BLOCK, () => block)
    : `${body.trimEnd()}\n\n${block}\n`.trimStart();
  await writeFile(path.join(OUT, "pr.md"), next);

  const files = takes.flatMap(({ dir, states }) => [
    `${dir}/overview.png`,
    ...(states.length > 1 ? [`${dir}/recording.gif`] : []),
  ]);
  // why: gh uploads each file and swaps its local path in the description for the uploaded one, 50 files at a time
  for (let i = 0; i < files.length; i += 50) {
    const attach = files.slice(i, i + 50).flatMap((file) => ["--attach", file]);
    await run("gh", ["pr", "edit", url, ...(i ? [] : ["--body-file", "pr.md"]), ...attach], { cwd: OUT });
  }
  console.log(url);
}

try {
  await { capture, page: build, pr: publish }[command]();
} catch (error) {
  console.error(
    error.code === "ENOENT" && error.syscall?.startsWith("spawn") ? `${error.path} is not installed` : error.stderr || error.message,
  );
  process.exitCode = 1;
}
process.exit();
