#!/usr/bin/env node
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const USAGE = `before-after.mjs <command> <plan.mjs>

  rehearse <plan> <before|after> [scene,...]   run the scenes, save one screenshot per beat
  record   <plan> <before|after> [scene,...]   run the scenes and capture every frame
  compose  <plan>                              cut both recordings into before-after.mp4
  sheet    <plan>                              tile frames of the finished video for checking

Everything is written to out/ next to the plan.`;

const SIDES = ["before", "after"];
const FPS = 60;
const SCALE = 2;
const BACKGROUND = "#2a2e36";
const HEADER = 112;
const MARGIN = 24;
const GAP = 32;

const [command, planArg, ...rest] = process.argv.slice(2);
if (!["rehearse", "record", "compose", "sheet"].includes(command) || !planArg) {
  console.error(USAGE);
  process.exit(2);
}

const run = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const planPath = path.resolve(planArg);
const plan = (await import(pathToFileURL(planPath).href)).default;
const OUT = path.join(path.dirname(planPath), "out");
const VIDEO = path.join(OUT, "before-after.mp4");
const VIEW = plan.viewport ?? { width: 1280, height: 800 };

async function pool(items, size, work) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index], index);
      }
    }),
  );
  return results;
}

async function launch(args = []) {
  // why: an installed skill has no node_modules, so Playwright comes from the project
  const roots = [planPath, path.join(process.cwd(), "package.json")];
  const names = ["playwright-core", "playwright", "@playwright/test"];
  let chromium;
  for (const root of roots) {
    for (const name of names) {
      try {
        chromium ??= createRequire(root)(name).chromium;
      } catch {}
    }
  }
  if (!chromium) {
    throw new Error(
      `Playwright not found. Run: npm install --no-save --prefix "${path.dirname(planPath)}" playwright-core`,
    );
  }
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

const overlay = (hide) => `(() => {
  const add = () => {
    if (document.getElementById("rec-cursor")) return;
    const style = document.createElement("style");
    style.textContent = ${JSON.stringify(
      `${hide.length ? `${hide.join(",")}{display:none!important}` : ""}
      #rec-cursor{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;translate:-40px -40px}
      .rec-ring{position:fixed;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:2.5px solid #2f7bff;z-index:2147483646;pointer-events:none;transition:opacity .35s,scale .35s}`,
    )};
    const cursor = document.createElement("div");
    cursor.id = "rec-cursor";
    cursor.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l14 8.2-6.3 1.4L7.6 17.6z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.append(style, cursor);
    addEventListener("mousemove", (e) => { cursor.style.translate = (e.clientX - 3) + "px " + (e.clientY - 2) + "px"; }, true);
    addEventListener("mousedown", (e) => {
      const ring = document.createElement("div");
      ring.className = "rec-ring";
      ring.style.left = e.clientX + "px";
      ring.style.top = e.clientY + "px";
      document.documentElement.append(ring);
      requestAnimationFrame(() => requestAnimationFrame(() => { ring.style.opacity = 0; ring.style.scale = 1.7; }));
      setTimeout(() => ring.remove(), 1500);
    }, true);
  };
  if (document.readyState === "complete") add(); else addEventListener("load", add);
})()`;

async function capture(browser, side, scene, recording) {
  const { url } = plan[side];
  const dir = path.join(OUT, side, scene.name);
  const shots = path.join(OUT, "rehearsal");
  const problems = [];
  const pageErrors = new Set();
  if (recording) await rm(dir, { recursive: true, force: true });
  await mkdir(recording ? dir : shots, { recursive: true });

  const context = await browser.newContext({
    colorScheme: "light",
    ...plan.context,
    ...scene.context,
    viewport: VIEW,
    deviceScaleFactor: SCALE,
  });
  await plan.setup?.({ context, side, url });
  const allowed = new Set([new URL(url).host, ...(plan.allowHosts ?? [])]);
  await context.route("**/*", (route) => {
    const request = route.request();
    if (!request.isNavigationRequest()) return route.fallback();
    let embedded = false;
    try {
      embedded = request.frame().parentFrame() !== null;
    } catch {}
    return embedded || allowed.has(new URL(request.url()).host)
      ? route.fallback()
      : route.abort("aborted");
  });

  const page = await context.newPage();
  context.on("page", (popup) => void popup.close().catch(() => {}));
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => pageErrors.add(e.message.slice(0, 300)));
  page.on("console", (m) => {
    if (m.type() === "error") pageErrors.add(m.text().slice(0, 300));
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(url)) {
      pageErrors.add(`${r.status()} ${r.url().slice(0, 200)}`);
    }
  });
  await page.addInitScript(overlay(plan.hide ?? []));

  const cdp = await context.newCDPSession(page);

  const frames = [];
  const writes = [];
  const beats = [];
  let rate = 1;
  let at = { x: VIEW.width * 0.6, y: VIEW.height * 0.8 };

  const center = async (target) => {
    if (!target.boundingBox) return target;
    await target.waitFor({ state: "visible" });
    const box = await target.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const glide = async (target, ms = 450) => {
    const to = await center(target);
    const from = at;
    const start = performance.now();
    for (let k = 0; k < 1; ) {
      k = Math.min(1, (performance.now() - start) / ms);
      const eased = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
      await page.mouse.move(
        from.x + (to.x - from.x) * eased,
        from.y + (to.y - from.y) * eased,
      );
      if (k < 1) await sleep(14);
    }
    at = to;
  };
  // why: the press lands 600ms after the call on both sides, however long the element takes to find
  const click = async (target) => {
    const start = performance.now();
    await glide(target);
    await sleep(Math.max(0, 600 - (performance.now() - start)));
    await page.mouse.down();
    await sleep(40);
    await page.mouse.up();
  };
  const slow = async (times) => {
    rate = 1 / times;
    await cdp.send("Animation.enable");
    await cdp.send("Animation.setPlaybackRate", { playbackRate: rate });
  };
  const beat = async (id, ms, action) => {
    const start = Date.now();
    await action?.();
    const used = Date.now() - start;
    if (used > ms) problems.push(`beat "${id}" took ${used}ms, longer than its ${ms}ms`);
    await sleep(Math.max(0, ms - used));
    beats.push({ id, start: start / 1000, seconds: ms / 1000, slowed: 1 / rate });
    if (!recording) {
      const name = `${side}-${scene.name}-${String(beats.length).padStart(2, "0")}-${id}.jpg`;
      await page.screenshot({ path: path.join(shots, name), type: "jpeg", quality: 75, scale: "css" });
    }
  };

  try {
    await page.goto(new URL(scene.path ?? "/", url).href, { waitUntil: "load", timeout: 90_000 });
    await scene.ready?.(page);
    await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(at.x, at.y);
    await sleep(600);

    if (recording) {
      cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
        void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
        const file = `${String(frames.length).padStart(5, "0")}.jpg`;
        frames.push({ time: metadata.timestamp, file });
        writes.push(writeFile(path.join(dir, file), Buffer.from(data, "base64")));
      });
      await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 92,
        maxWidth: VIEW.width * SCALE,
        maxHeight: VIEW.height * SCALE,
      });
      await sleep(400);
    }
    await scene.run({ page, side, beat, click, glide, slow });
    if (recording) {
      await sleep(200);
      await cdp.send("Page.stopScreencast");
      if (!frames.length) throw new Error("Chrome sent no frames");
    }
  } catch (error) {
    problems.push(error.message.split("\n").slice(0, 6).join(" "));
    const shot = path.join(OUT, `failed-${side}-${scene.name}.png`);
    await page.screenshot({ path: shot }).then(() => problems.push(`see ${shot}`), () => {});
  }
  await Promise.all(writes);
  if (recording && !problems.length) {
    // why: Chrome can deliver frames out of order
    frames.sort((a, b) => a.time - b.time);
    await writeFile(path.join(dir, "take.json"), JSON.stringify({ frames, beats }));
  }
  await context.close();

  console.log(`${problems.length ? "FAILED" : "ok"}  ${side} ${scene.name}: ${beats.length} beats${recording ? `, ${frames.length} frames` : ""}`);
  for (const problem of problems) console.log(`    ${problem}`);
  for (const error of pageErrors) console.log(`    page error: ${error}`);
  return !problems.length;
}

async function play(recording) {
  const [side, only] = rest;
  if (!SIDES.includes(side)) throw new Error(`Say which side: ${SIDES.join(" or ")}`);
  const names = only?.split(",");
  const unknown = names?.filter((name) => !plan.scenes.some((s) => s.name === name)) ?? [];
  if (unknown.length) throw new Error(`No scene named ${unknown.join(", ")}`);
  const scenes = plan.scenes.filter((s) => !names || names.includes(s.name));
  const browser = await launch([
    // why: without it Chrome streams an emulated 2x page at 1x
    `--force-device-scale-factor=${SCALE}`,
    "--hide-scrollbars",
    "--mute-audio",
    "--force-color-profile=srgb",
    ...(plan.launchArgs ?? []),
  ]);
  try {
    const passed = await pool(scenes, recording ? 1 : 3, (s) => capture(browser, side, s, recording));
    if (passed.includes(false)) process.exitCode = 1;
  } finally {
    await close(browser);
  }
}

const even = (n) => 2 * Math.round(n / 2);
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function headerHtml(clip, paneWidth) {
  const label = (side, color, left) =>
    `<div style="position:absolute;left:${left}px;top:68px;width:${paneWidth}px;height:32px;display:flex;align-items:center;gap:14px;white-space:nowrap;overflow:hidden">
      <b style="font-size:24px;color:${color}">${side.toUpperCase()}</b>
      <span style="font-size:20px;color:#b4bcc8">${escapeHtml(plan[side].label)}</span></div>`;
  const badge = clip.slowed > 1
    ? `<span style="font-size:22px;font-weight:700;background:#f5b83d;color:${BACKGROUND};border-radius:18px;padding:4px 14px">SLOWED ${Number(clip.slowed.toFixed(1))}X</span>`
    : "";
  return `<body style="margin:0;background:${BACKGROUND};font-family:system-ui,sans-serif">
    <div style="position:absolute;left:${MARGIN}px;top:12px;height:40px;display:flex;align-items:center;gap:20px;white-space:nowrap;color:#fff;font-size:30px;font-weight:600">
      <span>${escapeHtml(clip.heading)}</span>${badge}</div>
    ${label("before", "#ff8a7a", MARGIN)}${label("after", "#6fdc9a", MARGIN + paneWidth + GAP)}`;
}

async function readTakes() {
  const takes = {};
  for (const side of SIDES) {
    for (const scene of plan.scenes) {
      const file = path.join(OUT, side, scene.name, "take.json");
      takes[`${side}/${scene.name}`] = JSON.parse(
        await readFile(file, "utf8").catch(() => {
          throw new Error(`No recording of "${scene.name}" on ${side}. Run: record ${planArg} ${side} ${scene.name}`);
        }),
      );
    }
  }
  return takes;
}

function listClips(takes) {
  const clips = [];
  let section = 0;
  let title;
  for (const scene of plan.scenes) {
    const opens = scene.title !== title;
    if (opens) section++;
    title = scene.title;
    scene.clips.forEach((clip, index) => {
      const starts = SIDES.map((side) => {
        const beat = takes[`${side}/${scene.name}`].beats.find((b) => b.id === clip.beat);
        if (!beat) throw new Error(`Scene "${scene.name}" recorded no beat "${clip.beat}" on ${side}`);
        return beat;
      });
      const crop = clip.crop ?? [0, 0, VIEW.width, VIEW.height];
      const [x, y, w, h] = crop;
      if (x < 0 || y < 0 || x + w > VIEW.width || y + h > VIEW.height) {
        throw new Error(`The crop ${crop.join(", ")} of "${scene.name}" leaves the ${VIEW.width}x${VIEW.height} viewport`);
      }
      const from = clip.from ?? 0;
      const seconds = clip.seconds ?? starts[0].seconds - from;
      const stretch = clip.stretch ?? 1;
      clips.push({
        scene: scene.name,
        starts: starts.map((beat) => beat.start + from),
        seconds,
        stretch,
        slowed: starts[0].slowed * stretch,
        crop,
        section: opens && index === 0 ? `${section}. ${scene.title}` : null,
        heading: `${section}. ${scene.title}: ${clip.caption}`,
        count: Math.round(seconds * stretch * FPS),
      });
    });
  }
  return clips;
}

function frameList(side, clip, take, start) {
  const end = start + clip.seconds;
  const first = Math.max(0, take.frames.findLastIndex((f) => f.time <= start));
  const shown = take.frames.slice(first).filter((f, i) => i === 0 || f.time < end);
  const line = (frame) =>
    `file '${path.join(OUT, side, clip.scene, frame.file).replaceAll("'", "'\\''")}'`;
  const lines = shown.flatMap((frame, i) => {
    const seconds = (shown[i + 1]?.time ?? end) - Math.max(frame.time, start);
    return [line(frame), `duration ${(Math.max(seconds, 0.001) * clip.stretch).toFixed(6)}`];
  });
  return ["ffconcat version 1.0", ...lines, line(shown.at(-1)), ""].join("\n");
}

async function compose() {
  const takes = await readTakes();
  const clips = listClips(takes);
  const work = path.join(OUT, "clips");
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });

  const fit = Math.min(1280 / VIEW.width, 900 / VIEW.height);
  const paneWidth = Math.max(even(VIEW.width * fit), 640);
  const paneHeight = even(VIEW.height * fit);
  const width = MARGIN * 2 + GAP + paneWidth * 2;
  const height = HEADER + paneHeight + MARGIN;
  const file = (i, suffix) => path.join(work, `${String(i).padStart(2, "0")}${suffix}`);

  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    for (const [i, clip] of clips.entries()) {
      await page.setContent(headerHtml(clip, paneWidth));
      await page.screenshot({ path: file(i, ".png") });
    }
  } finally {
    await close(browser);
  }

  await pool(clips, 3, async (clip, i) => {
    for (const [k, side] of SIDES.entries()) {
      const take = takes[`${side}/${clip.scene}`];
      await writeFile(file(i, `-${side}.txt`), frameList(side, clip, take, clip.starts[k]));
    }
    const [x, y, w, h] = clip.crop.map((n) => Math.round(n * SCALE));
    // why: the frames are full-range BT.601 JPEGs and the video is BT.709, so the colors shift without the conversion
    const pane = `fps=${FPS},crop=${w}:${h}:${x}:${y},scale=${paneWidth}:${paneHeight}:force_original_aspect_ratio=decrease:flags=lanczos:in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv444p,tpad=stop_mode=clone:stop_duration=2,setsar=1`;
    const place = (left) => `x=${left}+(${paneWidth}-w)/2:y=${HEADER}+(${paneHeight}-h)/2:format=yuv444`;
    const graph = [
      `[0:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,setsar=1[bg]`,
      `[1:v]${pane}[a]`,
      `[2:v]${pane}[b]`,
      `[bg][a]overlay=${place(MARGIN)}[half]`,
      `[half][b]overlay=${place(MARGIN + paneWidth + GAP)},format=yuv420p[v]`,
    ].join(";");
    await run("ffmpeg", [
      ...["-y", "-loglevel", "error"],
      ...["-loop", "1", "-framerate", `${FPS}`, "-i", file(i, ".png")],
      ...["-f", "concat", "-safe", "0", "-i", file(i, "-before.txt")],
      ...["-f", "concat", "-safe", "0", "-i", file(i, "-after.txt")],
      ...["-filter_complex", graph, "-map", "[v]", "-frames:v", `${clip.count}`, "-r", `${FPS}`],
      ...["-c:v", "libx264", "-threads", "3", "-preset", "medium", "-crf", "16"],
      ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"],
      file(i, ".mp4"),
    ]);
  });

  await writeFile(file("all", ".txt"), clips.map((_, i) => `file '${path.basename(file(i, ".mp4"))}'\n`).join(""));
  await run("ffmpeg", [
    ...["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", file("all", ".txt")],
    ...["-c", "copy", "-movflags", "+faststart", VIDEO],
  ]);

  let time = 0;
  const index = clips.map((clip) => {
    const start = time;
    time += clip.count / FPS;
    if (clip.section) {
      console.log(`${Math.floor(start / 60)}:${(start % 60).toFixed(1).padStart(4, "0")}  ${clip.section}`);
    }
    return { start, seconds: clip.count / FPS };
  });
  await writeFile(path.join(OUT, "index.json"), JSON.stringify(index));
  console.log(`${VIDEO}  ${time.toFixed(1)}s  ${width}x${height}`);
}

async function sheet() {
  const index = JSON.parse(await readFile(path.join(OUT, "index.json"), "utf8"));
  const dir = path.join(OUT, "sheets");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const moments = index.flatMap(({ start, seconds }) => [start + seconds * 0.4, start + seconds - 0.1]);
  await pool(moments, 4, (time, i) =>
    run("ffmpeg", [
      ...["-y", "-loglevel", "error", "-ss", time.toFixed(3), "-i", VIDEO, "-frames:v", "1"],
      ...["-vf", "scale=1000:-2", path.join(dir, `frame-${String(i).padStart(3, "0")}.png`)],
    ]),
  );
  const rows = Math.min(4, Math.ceil(moments.length / 2));
  await run("ffmpeg", [
    ...["-y", "-loglevel", "error", "-framerate", "1", "-i", path.join(dir, "frame-%03d.png")],
    ...["-vf", `tile=2x${rows}:padding=6`, path.join(dir, "sheet-%02d.png")],
  ]);
  console.log(`${Math.ceil(moments.length / (rows * 2))} sheet(s) in ${dir}, two frames per clip in order`);
}

try {
  if (command === "compose") await compose();
  else if (command === "sheet") await sheet();
  else await play(command === "record");
} catch (error) {
  console.error(error.code === "ENOENT" && error.path === "ffmpeg" ? "ffmpeg is not installed" : error.stderr || error.message);
  process.exitCode = 1;
}
process.exit();
