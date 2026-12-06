"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
let chromium;
try { ({ chromium } = require("playwright")); }
catch { console.log("bubble_tail_browser_smoke: SKIP (playwright unavailable)"); process.exit(0); }

const PROJECT_ID = "project:33333333-3333-4333-8333-333333333333";
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, "bubble_tail_geometry.json"), "utf8"));

async function probeClasses(page) {
  return page.evaluate(cases => {
    state.width = 1024;
    state.height = 1024;
    const context = canvas.getContext("2d");
    const classify = (x, y) => {
      const pixel = context.getImageData(x, y, 1, 1).data;
      if (pixel[3] < 40) return "empty";
      if (pixel[0] < 80 && pixel[1] < 80 && pixel[2] < 80) return "stroke";
      if (pixel[0] > 200 && pixel[1] > 200 && pixel[2] > 200) return "fill";
      return "mixed";
    };
    const rows = [];
    for (const entry of cases) {
      state.elements.length = 0;
      const item = {
        id: id(),
        type: "bubble",
        preset_id: entry.preset_id,
        shape: entry.body === "oval" ? "oval" : "custom",
        x: entry.x,
        y: entry.y,
        w: entry.w,
        h: entry.h,
        rotation: 0,
        opacity: 1,
        fill: "#ffffff",
        stroke: "#111111",
        stroke_width: entry.stroke_width,
        stroke_style: "solid",
        decoration_style: "none",
        shadow_enabled: false,
        flip_x: entry.flip_x,
        flip_y: entry.flip_y,
        merge_overlap: false,
        comic_scope: "free",
        general_comic_scope: "page",
        user_modified_path: entry.user_modified_path,
        visible: true,
        tails: [entry.tail],
      };
      if (entry.path_points) item.path_points = entry.path_points.map(point => ({ ...point }));
      state.elements.push(item);
      setSelection([]);
      state.backgroundVisible = false;
      renderCanvas();
      for (const probe of entry.probes) {
        const px = Math.round(probe.x), py = Math.round(probe.y);
        const allowed = probe.expect === "empty" ? ["empty"] : [probe.expect, "mixed"];
        let uniform = classify(px, py) === probe.expect;
        for (let dx = -2; dx <= 2; dx += 1) {
          for (let dy = -2; dy <= 2; dy += 1) {
            if (!allowed.includes(classify(px + dx, py + dy))) uniform = false;
          }
        }
        rows.push({ case: entry.name, name: probe.name, expect: probe.expect, center: classify(px, py), uniform });
      }
    }
    return rows;
  }, CASES);
}

async function dragTailTip(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = visualTailPoint(item);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, tip: { ...item.tails[0].tip }, ratio, screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x + 40 * start.ratio, start.screen.y + 30 * start.ratio, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { tip: { ...item.tails[0].tip }, tail: item.tail, tail_tip_x: item.tail_tip_x, tail_side: item.tail_side };
  }, start.id);
  return { before: start.tip, after };
}

async function legacyMigration(page) {
  return page.evaluate(() => {
    const layout = {
      canvas: { width: 1024, height: 1024 },
      elements: [{
        id: "legacy-bubble", type: "bubble", shape: "oval", preset_id: "base-oval",
        x: 100, y: 100, w: 380, h: 245, rotation: 0, opacity: 1,
        fill: "#ffffff", stroke: "#111111", stroke_width: 5,
        tail: "bottom-right", tail_style: "dots", extra_tails: ["left"],
      }],
    };
    loadState(JSON.stringify(layout), { strict: true });
    const item = state.elements[0];
    return {
      tails: item.tails,
      tail: item.tail,
      tail_style: item.tail_style,
      extra_tails: item.extra_tails,
      tail_tip_x: item.tail_tip_x,
      tail_side: item.tail_side,
    };
  });
}

(async () => {
  const server = spawn(process.env.PYTHON || "python", ["-u", "tests/serve_browser_test.py"], { cwd: path.resolve(__dirname, "..") });
  server.stderr.on("data", () => {});
  let browser;
  try {
    const port = await new Promise((resolve, reject) => {
      let text = "";
      const timer = setTimeout(() => reject(new Error("API test server timeout")), 30000);
      server.stdout.on("data", chunk => {
        text += chunk;
        const found = /SBE_TEST_SERVER=(\d+)/.exec(text);
        if (found) { clearTimeout(timer); resolve(Number(found[1])); }
      });
      server.on("exit", code => { clearTimeout(timer); reject(new Error(`API test server exited ${code}`)); });
    });
    browser = await chromium.launch({ headless: true, ...(process.env.SBE_CHROMIUM_EXECUTABLE ? { executablePath: process.env.SBE_CHROMIUM_EXECUTABLE } : {}) });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}/speech-bubble-forge/static/project-editor.html?host=forge-project&projectId=${PROJECT_ID}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof forgeProjectAdapter !== "undefined" && forgeProjectAdapter?.manifest() && hasExplicitSavedLayout && dirtyTrackingEnabled);
    await page.waitForFunction(() => typeof renderCanvas === "function" && typeof defaultBubble === "function" && typeof BubbleTailCore === "object" && BubbleTailCore !== null);

    const probes = await probeClasses(page);
    assert.equal(probes.length, 28, "в эталоне 28 проб");
    probes.forEach(row => {
      assert.equal(row.center, row.expect, `${row.case}: ${row.name} — центр пробы`);
      assert.ok(row.uniform, `${row.case}: ${row.name} — окно 5×5 однородно`);
    });

    const drag = await dragTailTip(page);
    assert.ok(Math.abs(drag.after.tip.x - drag.before.x) > 0.01, "кончик сдвинулся по X");
    assert.ok(Math.abs(drag.after.tip.y - drag.before.y) > 0.01, "кончик сдвинулся по Y");
    assert.ok(drag.after.tip.x > drag.before.x, "кончик сдвинулся вправо");
    assert.ok(drag.after.tip.y > drag.before.y, "кончик сдвинулся вниз");
    assert.equal(drag.after.tail, undefined, "старые поля хвоста не пишутся");
    assert.equal(drag.after.tail_tip_x, undefined, "tail_tip_x не пишется");
    assert.equal(drag.after.tail_side, undefined, "tail_side не пишется");

    const migration = await legacyMigration(page);
    assert.equal(migration.tails.length, 2, "основной и дополнительный хвосты переведены в tails");
    assert.deepEqual(migration.tails[0].tip, { x: 0.95, y: 1.18 });
    assert.equal(migration.tails[0].style, "dots");
    assert.deepEqual(migration.tails[1].tip, { x: -0.18, y: 0.5 });
    assert.equal(migration.tails[1].style, "dots");
    assert.equal(migration.tail, undefined, "поле tail удалено");
    assert.equal(migration.tail_style, undefined, "поле tail_style удалено");
    assert.equal(migration.extra_tails, undefined, "поле extra_tails удалено");
    assert.equal(migration.tail_tip_x, undefined, "поле tail_tip_x удалено");
    assert.equal(migration.tail_side, undefined, "поле tail_side удалено");

    assert.deepEqual(pageErrors, []);
    console.log("bubble_tail_browser_smoke: OK");
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exit(1); });
