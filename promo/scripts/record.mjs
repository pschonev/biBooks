// Records the web app flow for one book and logs when each step happens.
// Usage: node scripts/record.mjs <name> <source.txt> <target.txt> <title> <author> <stress 0|1>
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, renameSync } from "node:fs";

const [name, sourceFile, targetFile, title, author, stress] = process.argv.slice(2);
const APP = process.env.APP_URL ?? "http://localhost:4173/";
const OUT = new URL("../out/clips/", import.meta.url).pathname;
const CHROME = process.env.CHROME_PATH;
mkdirSync(OUT, { recursive: true });

const context = await chromium.launchPersistentContext(`${OUT}/../profile`, {
  executablePath: CHROME,
  headless: true,
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 1.2,
  colorScheme: "light",
  recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } },
});
const MATCH_ONLY = process.env.MATCH_ONLY === "1";
const CURSOR = `
  window.addEventListener("DOMContentLoaded", () => {
    const dot = document.createElement("div");
    dot.style.cssText = "position:fixed;left:-40px;top:-40px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(27,27,27,.55);box-shadow:0 0 0 3px rgba(255,255,255,.8);pointer-events:none;z-index:2147483647;transition:transform .15s";
    document.body.appendChild(dot);
    addEventListener("mousemove", (e) => { dot.style.left = e.clientX + "px"; dot.style.top = e.clientY + "px"; }, true);
    addEventListener("mousedown", () => { dot.style.transform = "scale(.7)"; }, true);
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
async function glide(locator) {
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await pause(200);
}
async function press(locator) {
  await glide(locator);
  await locator.click();
}
const next = page.getByRole("button", { name: "Next", exact: true });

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
const files = page.locator('input[type="file"]');
await files.nth(0).setInputFiles(sourceFile);
await pause(1400);
await files.nth(1).setInputFiles(targetFile);
await pause(2200);

await next.click();
await pause(1200);
mark("cleanup");
await chapterTitle(0);
await chapterTitle(1);
mark("chapters-done");
await pause(800);

await next.click();
await pause(1000);
mark("align");
await pause(600);
mark("start-click");
await press(page.getByRole("button", { name: "Start matching" }));
await page.waitForFunction(() => /Review the matches/.test(document.body.innerText), null, { timeout: 600000 });
mark("review");
if (MATCH_ONLY) {
  await pause(1500);
  const v = page.video();
  await context.close();
  renameSync(await v.path(), `${OUT}/${name}.webm`);
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ marks, errors }, null, 2));
  console.log(name, JSON.stringify(marks), "errors:", errors);
  process.exit(0);
}
await pause(1500);
const spots = page.getByText(/Spots to check/).first();
await spots.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "smooth" }));
await pause(1200);
mark("spots");
const pair = page.locator("text=/Pair \\d+:/").first();
if (await pair.count()) {
  await press(pair);
  await pause(1600);
  const approve = page.getByRole("button", { name: "Looks right" }).first();
  if (await approve.count()) {
    await glide(approve);
    await pause(400);
    mark("approve");
    await approve.click();
    await pause(1600);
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
writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ marks, errors }, null, 2));
console.log(name, JSON.stringify(marks), "errors:", errors);
