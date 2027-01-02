#!/usr/bin/env node
import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const USAGE = `flow-review.mjs <command> <plan.mjs>

  capture <plan> [phone|desktop] [flow,...]   play the flows and take a picture of every state
  page    <plan>                              build review.html and a picture of each flow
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

// Runs in the page: what a person would call this control.
function nameOf(element) {
  const text = [
    element.getAttribute("aria-label"),
    element.labels?.[0]?.innerText,
    element.innerText,
    element.title,
    element.querySelector("img, svg")?.getAttribute("aria-label"),
    element.placeholder,
  ].find((name) => name?.trim());
  const name = (text ?? "").trim().split("\n")[0];
  return name.length > 32 ? `${name.slice(0, 31).trimEnd()}…` : name;
}

async function play(browser, userAgent, { device, flow, dir }) {
  const { width, height, scale } = DEVICES[device];
  const folder = path.join(OUT, dir);
  const states = [];
  const problems = [];
  const warnings = new Set();
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });

  const nextFile = (caption, type = ".png", link = {}) => {
    const slug = caption.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    const file = `${[String(states.length + 1).padStart(2, "0"), slug].filter(Boolean).join("-")}${type}`;
    states.push({ caption, file, ...link });
    return path.join(folder, file);
  };
  const indexOf = (caption) => {
    const from = states.findLastIndex((state) => state.caption === caption);
    if (from < 0) throw new Error(`"${flow.name}" has no state "${caption}" to go on from`);
    return from;
  };

  if (flow.images) {
    for (const [caption, file, { at, by, ok } = {}] of flow.images) {
      const link = { by, ok, ...(at && { from: indexOf(at) }) };
      await copyFile(path.resolve(path.dirname(planPath), file), nextFile(caption, path.extname(file), link));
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
    let from; // the state that at() went back to
    let scene; // what the last picture shows
    let presses = [];
    const readScene = () => page.evaluate(() => `${location.href} ${scrollX} ${scrollY}`).catch(() => {});
    // The middle and the size of the button on the last picture, as shares of its width and height.
    const findSpot = async (target) => {
      if (presses.length || !states.length || scene !== (await readScene())) return;
      const box = await target.boundingBox();
      const view = page.viewportSize();
      if (!box || view.width !== width || view.height !== height) return;
      const spot = [(box.x + box.width / 2) / width, (box.y + box.height / 2) / height, box.width / width, box.height / height];
      return spot.every((share) => share > 0 && share <= 1) ? spot : undefined;
    };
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
        press: async (target) => {
          presses.push({ name: await target.evaluate(nameOf), spot: await findSpot(target) });
          await (phone ? target.tap() : target.click());
        },
        at: async (caption) => {
          from = indexOf(caption);
          presses = [];
          scene = await readScene();
        },
        hold: async (match) => {
          let release;
          const released = new Promise((resolve) => (release = resolve));
          // why: the page can cancel a request while it is held
          await page.route(match, (route) => released.then(() => route.fallback()).catch(() => {}));
          return release;
        },
        state: async (caption, { settle = 500, by, ok } = {}) => {
          await sleep(settle);
          const names = presses.map((press) => press.name).filter(Boolean);
          const link = { from, by: by ?? names.join(", "), ok, spot: presses[0]?.spot };
          const picture = await page.screenshot({ path: nextFile(caption, ".png", link), style: plan.style });
          from = undefined;
          presses = [];
          scene = await readScene();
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

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const aboutOf = (takes) => [plan.about, describeTakes(takes)].filter(Boolean).join(" ");

// One state per number, with its picture on each device. page.html draws them.
function reviewOf(takes) {
  const flows = plan.flows.map((flow, i) => {
    const played = takes.filter((take) => take.flow === flow);
    const longest = played.reduce((a, b) => (b.states.length > a.states.length ? b : a));
    const states = longest.states.map(({ caption, by, from, ok }, j) => {
      const shots = played.flatMap(({ device, dir, states }) =>
        states[j] ? [[device, { file: `${dir}/${states[j].file}`, spot: states[j].spot }]] : [],
      );
      return { caption, by, from, ok, shots: Object.fromEntries(shots) };
    });
    return { name: flow.name, number: i + 1, title: flow.title, states };
  });
  const devices = sectionsOf(takes).map(({ device, label, width, height }) => ({ name: device, label, width, ratio: height / width }));
  return { title: plan.title, about: aboutOf(takes), notes: plan.notes ?? [], devices, flows };
}

async function build() {
  const takes = await readTakes();
  const template = await readFile(new URL("page.html", import.meta.url), "utf8");
  const data = JSON.stringify(reviewOf(takes)).replaceAll("<", "\\u003c");
  const title = `${escapeHtml(plan.title)} flow review`;
  await writeFile(PAGE, template.replace("TITLE", () => title).replace("DATA", () => data));

  const browser = await launch(loadPlaywright());
  try {
    const page = await browser.newPage({
      viewport: { width: 1600, height: 1100 },
      deviceScaleFactor: 1.5,
      reducedMotion: "reduce",
    });
    await page.goto(pathToFileURL(PAGE).href);
    await page.addStyleTag({ content: ":root { --top: 150px }" }); // room for the title
    for (const { dir, device, flow } of takes) {
      const button = page.locator(`[data-device="${device}"]`);
      if (await button.isVisible()) await button.click();
      await page.locator(`[data-flow="${flow.name}"]`).click();
      await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
      const box = await page.locator("#board").boundingBox();
      const title = await page.locator("#board > h2").boundingBox();
      const file = path.join(OUT, dir, "overview.png");
      await page.screenshot({
        path: file,
        clip: { x: box.x - 40, y: title.y - 30, width: box.width + 80, height: box.y + box.height - title.y + 60 },
        style: "#top, #tools { display: none } #board > h2 { visibility: visible }",
      });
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
    escapeHtml(aboutOf(takes)),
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

  for (const take of takes) if (take.states.length > 1) await record(take);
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
