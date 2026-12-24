// Records the web app flow for one book and logs when each step happens.
// Usage: node scripts/record.mjs <name> <source.txt> <target.txt> <title> <author> <stress 0|1>
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { basename } from "node:path";

const [name, sourceFile, targetFile, title, author, stress] = process.argv.slice(2);
const APP = process.env.APP_URL ?? "http://localhost:4173/";
const OUT = new URL("../out/clips/", import.meta.url).pathname;
const CHROME = process.env.CHROME_PATH;
mkdirSync(OUT, { recursive: true });

// ZOOM=2 renders the same 1600x900 layout at double resolution, so clips can be cropped close and stay sharp.
const ZOOM = Number(process.env.ZOOM ?? "1");
const CSS_W = Number(process.env.VIEW_W ?? "1600");
const CSS_H = Number(process.env.VIEW_H ?? "900");
const VIEW = { width: CSS_W * ZOOM, height: CSS_H * ZOOM };
const context = await chromium.launchPersistentContext(`${OUT}/../profile`, {
  executablePath: CHROME,
  headless: true,
  viewport: VIEW,
  deviceScaleFactor: ZOOM === 1 ? 1.2 : 1,
  colorScheme: "light",
  recordVideo: { dir: OUT, size: ZOOM === 1 ? { width: 1920, height: 1080 } : VIEW },
});
if (ZOOM !== 1) {
  await context.addInitScript((zoom) => {
    const apply = () => {
      const style = document.createElement("style");
      style.textContent = `html { zoom: ${zoom} !important; }`;
      document.head.appendChild(style);
    };
    if (document.head) apply();
    else document.addEventListener("DOMContentLoaded", apply);
  }, ZOOM);
}
const MATCH_ONLY = process.env.MATCH_ONLY === "1";
const CURSOR = `
  window.__zoom = ${ZOOM};
  window.addEventListener("DOMContentLoaded", () => {
    const dot = document.createElement("div");
    dot.innerHTML = '<svg width="22" height="32" viewBox="0 0 22 32"><path d="M2 2 L2 26 L8 20 L12.5 30 L16.5 28.2 L12 18.5 L20 18.5 Z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
    dot.style.cssText = "position:fixed;left:-40px;top:-40px;width:22px;height:32px;margin:-2px 0 0 -2px;pointer-events:none;z-index:2147483647;transform-origin:2px 2px;transition:transform .12s;filter:drop-shadow(0 2px 3px rgba(0,0,0,.25))";
    document.body.appendChild(dot);
    addEventListener("mousemove", (e) => {
      const x = e.clientX / window.__zoom, y = e.clientY / window.__zoom;
      dot.style.left = x + "px"; dot.style.top = y + "px";
      const chip = document.getElementById("drag-chip");
      if (chip) { chip.style.left = x + 14 + "px"; chip.style.top = y + 10 + "px"; }
    }, true);
    addEventListener("mousedown", () => { dot.style.transform = "scale(.85)"; }, true);
    addEventListener("mouseup", () => { dot.style.transform = ""; }, true);
  });`;
await context.addInitScript(CURSOR);
const page = context.pages()[0] ?? (await context.newPage());
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const started = Date.now();
const marks = {};
const mark = (key) => (marks[key] = (Date.now() - started) / 1000);
const pause = (ms) => page.waitForTimeout(ms);
let pointer = { x: 0, y: 0 };
async function moveTo(x, y) {
  const distance = Math.hypot(x - pointer.x, y - pointer.y) / ZOOM;
  const ms = Math.min(900, Math.max(450, 350 + distance * 0.7));
  const steps = Math.round(ms / 16);
  const from = pointer;
  for (let i = 1; i <= steps; i++) {
    const s = i / steps;
    const eased = s < 0.5 ? 4 * s ** 3 : 1 - (-2 * s + 2) ** 3 / 2;
    await page.mouse.move(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased);
    await pause(ms / steps);
  }
  pointer = { x, y };
}
async function glide(locator) {
  await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: "center", behavior: "smooth" });
  });
  await pause(700);
  const box = await locator.boundingBox();
  if (box) await moveTo(box.x + box.width / 2, box.y + box.height / 2);
  await pause(200);
}
async function press(locator) {
  await glide(locator);
  await locator.click();
}
const next = page.getByRole("button", { name: "Next", exact: true });
const rects = {};
async function rect(key, locator) {
  const box = await locator.boundingBox();
  if (box) rects[key] = { ...box, at: (Date.now() - started) / 1000 };
}

// Drags a file chip from the left edge onto the drop zone, then drops the real file there.
async function dragFile(side, path) {
  const heading = side === 0 ? "Book you are reading" : "Translation";
  const zone = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: heading, exact: true }) })
    .locator("div.border-dashed");
  const box = await zone.boundingBox();
  const name = basename(path);
  await page.evaluate((label) => {
    const chip = document.createElement("div");
    chip.id = "drag-chip";
    chip.textContent = "\u{1F4D6} " + label;
    chip.style.cssText = "position:fixed;left:-300px;top:-300px;padding:8px 14px;border-radius:10px;background:#fff;color:#1b1b1b;font:600 15px Literata,Georgia,serif;box-shadow:0 10px 30px rgba(0,0,0,.18),0 0 0 1px rgba(0,0,0,.08);pointer-events:none;z-index:2147483646;white-space:nowrap";
    document.body.appendChild(chip);
  }, name);
  pointer = { x: box.x - 260 * ZOOM, y: box.y + box.height * 0.2 };
  await page.mouse.move(pointer.x, pointer.y);
  await pause(250);
  await moveTo(box.x + box.width / 2, box.y + box.height / 2);
  const data = await page.evaluateHandle(({ b64, fileName }) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], fileName, { type: "application/epub+zip" }));
    return transfer;
  }, { b64: readFileSync(path).toString("base64"), fileName: name });
  await zone.dispatchEvent("dragover", { dataTransfer: data });
  await pause(450);
  mark(`drop-${side}`);
  await zone.dispatchEvent("drop", { dataTransfer: data });
  await page.evaluate(() => document.getElementById("drag-chip")?.remove());
}

async function chapterTitle(side) {
  const lines = page.locator('[role="listbox"]').nth(side).locator('[role="option"]');
  await lines.nth(0).click();
  await pause(500);
  await page.getByRole("button", { name: "Use as chapter title" }).nth(side).click();
  await pause(700);
  await page.getByRole("button", { name: "Create chapter" }).click();
  await pause(900);
}

await page.goto(APP);
await page.waitForSelector('input[type="file"]', { timeout: 180000 });
const fresh = page.getByRole("button", { name: "Start fresh" });
if (await fresh.count()) await fresh.click();
await pause(800);

mark("texts");
const EPUB = sourceFile.endsWith(".epub");
await rect("upload", page.locator("main section").filter({ hasText: "Book you are reading" }).first().locator(".."));
if (EPUB) {
  await dragFile(0, sourceFile);
  await pause(900);
  await dragFile(1, targetFile);
  await page.waitForFunction(() => (document.body.innerText.match(/\d+ sentences/g) ?? []).length >= 2, null, { timeout: 60000 });
  mark("texts-ready");
  await pause(1800);
} else {
  const files = page.locator('input[type="file"]');
  await files.nth(0).setInputFiles(sourceFile);
  await pause(1400);
  await files.nth(1).setInputFiles(targetFile);
  await pause(2200);
}

await next.click();
await pause(1200);
mark("cleanup");
if (!EPUB) {
  await chapterTitle(0);
  await chapterTitle(1);
}
const CLEAN_LINE = process.env.CLEAN_LINE;
if (CLEAN_LINE) {
  const lists = page.locator('[role="listbox"]');
  await lists.nth(0).evaluate((el) => el.scrollIntoView({ block: "start" }));
  await pause(300);
  mark("clean-start");
  await pause(900);
  const line = lists.nth(1).locator('[role="option"]').filter({ hasText: CLEAN_LINE }).first();
  const box = await line.boundingBox();
  await moveTo(box.x + box.width * 0.4, box.y + box.height / 2);
  await pause(250);
  mark("clean-select");
  await page.mouse.down();
  await page.mouse.up();
  await pause(800);
  mark("clean-delete");
  await page.keyboard.press("Delete");
  await pause(1600);
  mark("clean-done");
}
mark("chapters-done");
await pause(800);

await next.click();
await pause(1000);
mark("align");
await pause(600);
mark("start-click");
await press(page.getByRole("button", { name: "Start matching" }));
await pause(400);
await rect("progress", page.locator("main section").filter({ hasText: /Cancel/ }).last());
await page.waitForFunction(() => /Review the matches/.test(document.body.innerText), null, { timeout: 600000 });
mark("review");
if (MATCH_ONLY) {
  await pause(1500);
  const v = page.video();
  await context.close();
  renameSync(await v.path(), `${OUT}/${name}.webm`);
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ marks, rects, zoom: ZOOM, errors }, null, 2));
  console.log(name, JSON.stringify(marks), "errors:", errors);
  process.exit(0);
}
await pause(1500);
const showSpots = page.getByRole("button", { name: "Show", exact: true });
if (await showSpots.count()) {
  await press(showSpots);
  await pause(700);
}
const spots = page.getByText(/Spots to check/).first();
await spots.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "smooth" }));
await pause(1200);
mark("spots");
const pair = page.locator("text=/Pair \\d+:/").nth(Number(process.env.SPOT ?? "0"));
if (await pair.count()) {
  await press(pair);
  await pause(1600);
  const approve = page.getByRole("button", { name: "Looks right" }).first();
  if (await approve.count()) {
    await glide(approve);
    await pause(400);
    const box = await approve.boundingBox();
    mark("approve");
    await approve.click();
    await pause(350);
    if (box) await moveTo(box.x + box.width + 260 * ZOOM, box.y + 40 * ZOOM);
    mark("pointer-away");
    await pause(1200);
  }
}
mark("review-done");

await next.click();
await pause(1000);
mark("details");
const titleBox = page.getByRole("textbox", { name: /Title/ }).first();
await titleBox.fill("");
await titleBox.pressSequentially(title, { delay: 40 });
await page.getByRole("textbox", { name: /Author/ }).first().pressSequentially(author, { delay: 40 });
await pause(1500);
mark("preview");
if (stress === "1") {
  const box = page.getByRole("checkbox", { name: /stress marks/i });
  await box.scrollIntoViewIfNeeded();
  await pause(600);
  mark("stress");
  await box.check();
  await page.waitForFunction(() => {
    const frame = document.querySelector('section[aria-label="Preview"] iframe');
    return frame && /\u0301/.test(frame.getAttribute("srcdoc") ?? "");
  }, null, { timeout: 300000 });
  mark("stress-done");
  await pause(2500);
}
async function savePreview(layout) {
  await page.waitForFunction(() => !/Updating…|Preparing the preview/.test(document.body.innerText), null, { timeout: 120000 });
  await pause(800);
  const html = await page.locator('iframe[title="Preview of the finished book"]').getAttribute("srcdoc");
  writeFileSync(`${OUT}/${name}-preview-${layout}.html`, html ?? "");
}
await savePreview("alternating");
const side = page.getByText("Side by side", { exact: true });
await side.scrollIntoViewIfNeeded();
await pause(600);
mark("layout");
await side.click();
await pause(2500);
mark("layout-done");
await savePreview("side-by-side");
await page.screenshot({ path: `${OUT}/${name}-final.png` });

await next.click();
await pause(2000);
mark("download");
await pause(1500);
mark("end");

const video = page.video();
const shots = await context.newPage();
await shots.setViewportSize({ width: 600, height: 820 });
for (const layout of ["alternating", "side-by-side"]) {
  await shots.goto(`file://${OUT}/${name}-preview-${layout}.html`);
  await shots.waitForTimeout(500);
  await shots.screenshot({ path: `${OUT}/${name}-page-${layout}.png` });
}
await context.close();
renameSync(await video.path(), `${OUT}/${name}.webm`);
writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ marks, rects, zoom: ZOOM, errors }, null, 2));
console.log(name, JSON.stringify(marks), "errors:", errors);
