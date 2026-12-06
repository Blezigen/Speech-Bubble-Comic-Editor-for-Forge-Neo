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


async function twoTails(page) {
  const entry = CASES.find(candidate => candidate.name === "oval-default");
  return page.evaluate(entry => {
    state.width = 1024;
    state.height = 1024;
    state.elements.length = 0;
    const second = { tip: { x: 0.95, y: 1.18 }, bends: [], style: "pointed" };
    const item = {
      id: id(),
      type: "bubble",
      preset_id: entry.preset_id,
      shape: "oval",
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
      merge_overlap: false,
      comic_scope: "free",
      general_comic_scope: "page",
      visible: true,
      tails: [entry.tail, second],
    };
    state.elements.push(item);
    setSelection([]);
    state.backgroundVisible = false;
    renderCanvas();
    const context = canvas.getContext("2d");
    const classify = (x, y) => {
      const pixel = context.getImageData(x, y, 1, 1).data;
      if (pixel[3] < 40) return "empty";
      if (pixel[0] < 80 && pixel[1] < 80 && pixel[2] < 80) return "stroke";
      if (pixel[0] > 200 && pixel[1] > 200 && pixel[2] > 200) return "fill";
      return "mixed";
    };
    // The last wide quad lies outside the body, so its middle is inside the ribbon.
    const probeOf = tails => {
      const alone = { ...item, tails };
      const quads = tailShapes(alone, alone.w, alone.h).polygons.filter(polygon => polygon.length === 4);
      const wide = quads.filter(quad => Math.hypot(quad[1][0] - quad[2][0], quad[1][1] - quad[2][1]) >= 8);
      const quad = wide[wide.length - 1];
      const px = Math.round(item.x + (quad[0][0] + quad[2][0]) / 2);
      const py = Math.round(item.y + (quad[0][1] + quad[2][1]) / 2);
      return { x: px, y: py, kind: classify(px, py) };
    };
    return {
      single: tailShapes({ ...item, tails: [entry.tail] }, item.w, item.h).polygons.length,
      both: tailShapes(item, item.w, item.h).polygons.length,
      probes: [{ tip: entry.tail.tip, ...probeOf([entry.tail]) }, { tip: second.tip, ...probeOf([second]) }],
    };
  }, entry);
}

async function tailDropdown(page) {
  const id = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    syncProperties();
    return item.id;
  });
  const read = probe => page.evaluate(({ id, probe }) => {
    const item = state.elements.find(element => element.id === id);
    const context = canvas.getContext("2d");
    const shapes = tailShapes(item, item.w, item.h);
    const quads = shapes.polygons.filter(polygon => polygon.length === 4);
    const wide = quads.filter(quad => Math.hypot(quad[1][0] - quad[2][0], quad[1][1] - quad[2][1]) >= 8);
    const quad = wide.length ? wide[wide.length - 1] : null;
    const point = quad ? { x: Math.round(item.x + (quad[0][0] + quad[2][0]) / 2), y: Math.round(item.y + (quad[0][1] + quad[2][1]) / 2) } : probe;
    // The probe point sits on the tail axis, and the selection overlay paints that axis on top of
    // the tail, so sample the fill with the selection off and restore the selection right after.
    const selection = state.selection.slice();
    const selected = state.selected;
    const tailIndex = state.tailIndex;
    const tailBendIndex = state.tailBendIndex;
    setSelection([], null);
    renderCanvas();
    const pixel = point ? context.getImageData(point.x, point.y, 1, 1).data : null;
    const kind = !pixel ? null : pixel[3] < 40 ? "empty" : (pixel[0] < 80 && pixel[1] < 80 && pixel[2] < 80) ? "stroke" : (pixel[0] > 200 && pixel[1] > 200 && pixel[2] > 200) ? "fill" : "mixed";
    setSelection(selection, selected);
    state.tailIndex = tailIndex;
    state.tailBendIndex = tailBendIndex;
    renderCanvas();
    syncProperties();
    return {
      tailCount: item.tails.length,
      tip: item.tails[0] ? { ...item.tails[0].tip } : null,
      bends: item.tails[0] ? item.tails[0].bends.map(bend => ({ ...bend })) : [],
      autoCurve: item.tails[0] ? item.tails[0].auto_curve === true : false,
      axis: tailAxisPoints(item, 0).length,
      polygons: shapes.polygons.length,
      selectValue: document.querySelector("#properties [data-key=\"tail\"]").value,
      point,
      kind,
    };
  }, { id, probe });
  const before = await read(null);
  await page.selectOption("#properties [data-key=\"tail\"]", "bottom-right");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const created = await read(null);
  await page.selectOption("#properties [data-key=\"tail\"]", "none");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const cleared = await read(created.point);
  return { before, created, cleared };
}

async function bendDrag(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [{ x: 0.3, y: 0.9 }], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = visualBendPoint(item, 0, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, before: { ...item.tails[0].bends[0] }, ratio, screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x + 60 * start.ratio, start.screen.y + 20 * start.ratio, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { bend: { ...item.tails[0].bends[0] }, activeTail: state.tailIndex, activeBend: state.tailBendIndex };
  }, start.id);
  return { before: start.before, after };
}

async function tipInsideBody(page) {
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
    const point = visualTailPoint(item, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return {
      id: item.id,
      before: { ...item.tails[0].tip },
      ratio,
      screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio },
      center: { x: rect.left + (item.x + item.w / 2) * ratio, y: rect.top + (item.y + item.h / 2) * ratio },
    };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.center.x, start.center.y, { steps: 8 });
  const inside = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const tip = { ...item.tails[0].tip };
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    return { tip, polygons: tailShapes(item, item.w, item.h).polygons.length, inBody: bubbleBodyInside(item, w, h)(tip.x * w, tip.y * h) };
  }, start.id);
  await page.mouse.move(start.screen.x + 30 * start.ratio, start.screen.y + 40 * start.ratio, { steps: 6 });
  await page.mouse.up();
  const outside = await page.evaluate(id => ({ tip: { ...state.elements.find(element => element.id === id).tails[0].tip } }), start.id);
  return { before: start.before, inside, outside };
}

async function axisClickKeepsSelection(page) {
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
    const axis = tailAxisPoints(item, 0);
    const point = axis[Math.floor(axis.length * 0.7)];
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const local = visualToLocal(item, point);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, inBody: bubbleBodyInside(item, w, h)(local.x * w, local.y * h), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.up();
  return page.evaluate(({ id, inBody }) => {
    const item = state.elements.find(element => element.id === id);
    return { inBody, selected: state.selected === id, selection: state.selection.length, tails: item.tails.length };
  }, { id: start.id, inBody: start.inBody });
}

async function axisInsideBodyMovesBubble(page) {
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
    const axis = tailAxisPoints(item, 0);
    const point = axis[Math.floor(axis.length * 0.2)];
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const local = visualToLocal(item, point);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, x: item.x, y: item.y, inBody: bubbleBodyInside(item, w, h)(local.x * w, local.y * h), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x + 30 * start.ratio, start.screen.y + 40 * start.ratio, { steps: 6 });
  await page.mouse.up();
  return page.evaluate(({ id, x, y, inBody }) => {
    const item = state.elements.find(element => element.id === id);
    return { inBody, selected: state.selected === id, selection: state.selection.length, tails: item.tails.length, moved: Math.abs(item.x - x) + Math.abs(item.y - y) };
  }, { id: start.id, x: start.x, y: start.y, inBody: start.inBody });
}

async function resizeHandleOverAxis(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.5, y: 1.4 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = handlePoints(item).find(handle => handle.name === "s");
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const axisHit = findTailAxis(item, point);
    const local = axisHit ? visualToLocal(item, axisHit.point) : null;
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, h: item.h, axisHit: Boolean(axisHit), axisOutside: axisHit ? !bubbleBodyInside(item, w, h)(local.x * w, local.y * h) : false, handle: Boolean(findHandle(item, point)), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x, start.screen.y + 40 * start.ratio, { steps: 6 });
  await page.mouse.up();
  return page.evaluate(({ id, h, axisHit, axisOutside, handle }) => {
    const item = state.elements.find(element => element.id === id);
    return { axisHit, axisOutside, handle, selected: state.selected === id, tails: item.tails.length, grew: item.h - h };
  }, { id: start.id, h: start.h, axisHit: start.axisHit, axisOutside: start.axisOutside, handle: start.handle });
}

async function rotateHandleOverAxis(page) {
  const start = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.5, y: -0.9 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const point = rotationHandle(item);
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const axisHit = findTailAxis(item, point);
    const local = axisHit ? visualToLocal(item, axisHit.point) : null;
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, rotation: Number(item.rotation) || 0, axisHit: Boolean(axisHit), axisOutside: axisHit ? !bubbleBodyInside(item, w, h)(local.x * w, local.y * h) : false, rotateHandle: Boolean(findRotationHandle(item, point)), screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(start.screen.x, start.screen.y);
  await page.mouse.down();
  await page.mouse.move(start.screen.x + 40 * start.ratio, start.screen.y, { steps: 6 });
  await page.mouse.up();
  return page.evaluate(({ id, rotation, axisHit, axisOutside, rotateHandle }) => {
    const item = state.elements.find(element => element.id === id);
    return { axisHit, axisOutside, rotateHandle, selected: state.selected === id, tails: item.tails.length, turned: Math.abs((Number(item.rotation) || 0) - rotation) };
  }, { id: start.id, rotation: start.rotation, axisHit: start.axisHit, axisOutside: start.axisOutside, rotateHandle: start.rotateHandle });
}

async function bendAddRemove(page) {
  const setup = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed", auto_curve: true }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const axis = tailAxisPoints(item, 0);
    const point = axis[Math.floor(axis.length * 0.7)];
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, ratio, screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.dblclick(setup.screen.x, setup.screen.y);
  const added = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const handle = item.tails[0].bends.length ? visualBendPoint(item, 0, 0) : null;
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return {
      count: item.tails[0].bends.length,
      autoCurve: item.tails[0].auto_curve,
      activeBend: state.tailBendIndex,
      handle: handle ? { x: rect.left + handle.x * ratio, y: rect.top + handle.y * ratio } : null,
    };
  }, setup.id);
  if (added.handle) await page.mouse.dblclick(added.handle.x, added.handle.y);
  const removedByDoubleClick = await page.evaluate(id => state.elements.find(element => element.id === id).tails[0].bends.length, setup.id);
  await page.mouse.dblclick(setup.screen.x, setup.screen.y);
  const readded = await page.evaluate(id => state.elements.find(element => element.id === id).tails[0].bends.length, setup.id);
  await page.keyboard.press("Delete");
  const removedByKey = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { count: item.tails[0].bends.length, elements: state.elements.length, activeBend: state.tailBendIndex };
  }, setup.id);
  return { added, removedByDoubleClick, readded, removedByKey };
}

async function autoCurve(page) {
  const fixed = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed", auto_curve: true }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    refreshAutoTails(item);
    const first = item.tails[0].bends.map(bend => ({ ...bend }));
    item.tails[0].tip = { x: 0.95, y: 1.18 };
    refreshAutoTails(item);
    const second = item.tails[0].bends.map(bend => ({ ...bend }));
    item.tails[0].tip = { x: 0.05, y: 1.18 };
    refreshAutoTails(item);
    renderCanvas();
    const point = visualTailPoint(item, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return { id: item.id, first, second, ratio, screen: { x: rect.left + point.x * ratio, y: rect.top + point.y * ratio } };
  });
  await page.mouse.move(fixed.screen.x, fixed.screen.y);
  await page.mouse.down();
  await page.mouse.move(fixed.screen.x + 40 * fixed.ratio, fixed.screen.y + 30 * fixed.ratio, { steps: 6 });
  await page.mouse.up();
  const dragged = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { tip: { ...item.tails[0].tip }, bends: item.tails[0].bends.map(bend => ({ ...bend })), autoCurve: item.tails[0].auto_curve === true };
  }, fixed.id);
  const bendScreen = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const handle = visualBendPoint(item, 0, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return handle ? { x: rect.left + handle.x * ratio, y: rect.top + handle.y * ratio } : null;
  }, fixed.id);
  if (bendScreen) {
    await page.mouse.move(bendScreen.x, bendScreen.y);
    await page.mouse.down();
    await page.mouse.move(bendScreen.x + 30 * fixed.ratio, bendScreen.y - 20 * fixed.ratio, { steps: 6 });
    await page.mouse.up();
  }
  const afterBendDrag = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { bends: item.tails[0].bends.map(bend => ({ ...bend })), autoCurve: item.tails[0].auto_curve === true };
  }, fixed.id);
  // Re-arm the flag so that the removal path is covered too: removing a bend clears auto_curve.
  const removal = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    item.tails[0].auto_curve = true;
    const handle = visualBendPoint(item, 0, 0);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return handle ? { x: rect.left + handle.x * ratio, y: rect.top + handle.y * ratio } : null;
  }, fixed.id);
  if (removal) await page.mouse.dblclick(removal.x, removal.y);
  const afterBendRemove = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { count: item.tails[0].bends.length, autoCurve: item.tails[0].auto_curve === true };
  }, fixed.id);
  return { fixed, dragged, bendScreen, afterBendDrag, afterBendRemove };
}

async function tailPanel(page) {
  const setup = await page.evaluate(() => {
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 200; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [
      { tip: { x: 0.05, y: 1.18 }, bends: [{ x: 0.173, y: 1.099 }], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed", auto_curve: true },
      { tip: { x: 0.95, y: 1.18 }, bends: [], base_width: 0.4, tip_width: 0.1, taper: 3, fillet: 0.2, style: "pointed" },
    ];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    syncProperties();
    renderCanvas();
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    const handle = visualTailPoint(item, 1);
    return { id: item.id, ratio, handle: { x: rect.left + handle.x * ratio, y: rect.top + handle.y * ratio } };
  });
  const read = () => page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    const shapes = tailShapes(item, item.w, item.h);
    return {
      tailCount: item.tails.length,
      activeTail: state.tailIndex,
      summary: document.getElementById("tailSummary").textContent,
      paramsHidden: document.getElementById("tailParams").hidden,
      removeDisabled: document.getElementById("removeTail").disabled,
      selectValue: document.querySelector("#properties [data-key=\"tail\"]").value,
      baseWidth: document.querySelector("#properties [data-key=\"tail_base_width\"]").value,
      autoChecked: document.querySelector("#properties [data-key=\"tail_auto_curve\"]").checked,
      polygons: shapes.polygons.length,
      circles: shapes.circles.length,
      tails: item.tails.map(tail => ({ tip: { ...tail.tip }, base_width: tail.base_width, tip_width: tail.tip_width, style: tail.style, auto_curve: tail.auto_curve === true, bends: tail.bends.length })),
    };
  }, setup.id);
  const first = await read();
  await page.mouse.click(setup.handle.x, setup.handle.y);
  const second = await read();
  await page.fill("#properties [data-key=\"tail_base_width\"]", "0.5");
  const wide = await read();
  await page.fill("#properties [data-key=\"tail_tip_width\"]", "0.8");
  const clamped = await read();
  await page.selectOption("#properties [data-key=\"tail_style\"]", "dots");
  const dotted = await read();
  await page.check("#properties [data-key=\"tail_auto_curve\"]");
  const auto = await read();
  await page.click("#addTail");
  const added = await read();
  await page.click("#removeTail");
  const removed = await read();
  await page.focus("#properties [data-key=\"tail_base_width\"]");
  await page.keyboard.press("Control+A");
  await page.keyboard.type("0.28");
  const typed = await read();
  await page.keyboard.press("Tab");
  const committed = await read();
  const custom = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    item.tails[state.tailIndex].tip = { x: 0.4, y: 1.3 };
    syncProperties();
    const select = document.querySelector("#properties [data-key=\"tail\"]");
    const option = select.querySelector('option[value="custom"]');
    return { value: select.value, disabled: option ? option.disabled === true : false };
  }, setup.id);
  return { first, second, wide, clamped, dotted, auto, added, removed, typed, committed, custom };
}

async function renderPassFailureClearsCache(page) {
  return page.evaluate(() => {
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
    // The frame fails inside the pass: the axis helper throws while the tail overlay is drawn.
    const original = window.tailAxisPoints;
    window.tailAxisPoints = () => { throw new Error("render pass boom"); };
    let threw = false;
    let message = "";
    try { renderCanvas(); } catch (error) { threw = true; message = error.message; }
    const passAfterFailure = tailGeometryPass;
    const cacheAfterFailure = tailGeometryPassCache.size;
    window.tailAxisPoints = original;
    item.tails[0].tip = { x: 0.95, y: 1.18 };
    const stale = JSON.stringify(tailShapes(item, item.w, item.h).polygons);
    const fresh = JSON.stringify(tailShapes({ ...item, id: "fresh-tail-geometry" }, item.w, item.h).polygons);
    renderCanvas();
    const passAfterFrame = tailGeometryPass;
    const cacheAfterFrame = tailGeometryPassCache.size;
    const next = JSON.stringify(tailShapes(item, item.w, item.h).polygons);
    return {
      threw,
      message,
      passAfterFailure,
      cacheAfterFailure,
      staleMatchesFresh: stale === fresh,
      passAfterFrame,
      cacheAfterFrame,
      nextMatchesFresh: next === fresh,
    };
  });
}

async function comicModeAxisKeepsSelection(page) {
  const start = await page.evaluate(() => {
    const saved = { selection: state.selection.slice(), selected: state.selected, tailIndex: state.tailIndex, tailBendIndex: state.tailBendIndex };
    switchEditorWorkspace("comic");
    comicEditor.setActive(true, { switchWorkspace: false, recordUndo: false, fitView: false, notify: false });
    state.elements.length = 0;
    const item = defaultBubble("base-oval");
    item.x = 120; item.y = 150; item.w = 380; item.h = 245;
    item.comic_scope = "free"; item.general_comic_scope = "page";
    item.merge_overlap = false;
    item.tails = [{ tip: { x: 0.05, y: 1.8 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }];
    state.elements.push(item);
    setSelection([item.id], item.id);
    state.backgroundVisible = false;
    renderCanvas();
    const axis = tailAxisPoints(item, 0);
    const outsidePoint = axis[Math.floor(axis.length * 0.5)];
    const insidePoint = axis[Math.floor(axis.length * 0.1)];
    const outsideHit = findTailAxis(item, outsidePoint);
    const insideHit = findTailAxis(item, insidePoint);
    const rect = canvas.getBoundingClientRect();
    const ratio = rect.width / state.width;
    return {
      saved,
      id: item.id,
      ratio,
      x: item.x,
      y: item.y,
      comicMode: comicEditor.isActive(),
      axisHit: Boolean(outsideHit),
      axisOutside: outsideHit ? outsideHit.outside : null,
      axisInside: insideHit ? !insideHit.outside : null,
      outsideScreen: { x: rect.left + outsidePoint.x * ratio, y: rect.top + outsidePoint.y * ratio },
      insideScreen: { x: rect.left + insidePoint.x * ratio, y: rect.top + insidePoint.y * ratio },
      probePoint: {
        hit: findHit(outsidePoint)?.id || null,
        tailHandle: Boolean(findTailHandle(item, outsidePoint)),
        bendHandle: Boolean(findTailBendHandle(item, outsidePoint)),
      },
    };
  });
  await page.mouse.move(start.outsideScreen.x, start.outsideScreen.y);
  await page.mouse.down();
  await page.mouse.up();
  const afterClick = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { selected: state.selected === id, selection: state.selection.length, tails: item.tails.length, bends: item.tails[0].bends.length };
  }, start.id);
  await page.mouse.dblclick(start.outsideScreen.x, start.outsideScreen.y);
  const afterDoubleClick = await page.evaluate(id => {
    const item = state.elements.find(element => element.id === id);
    return { selected: state.selected === id, selection: state.selection.length, tails: item.tails.length, bends: item.tails[0].bends.length };
  }, start.id);
  await page.mouse.move(start.insideScreen.x, start.insideScreen.y);
  await page.mouse.down();
  await page.mouse.move(start.insideScreen.x + 30 * start.ratio, start.insideScreen.y + 40 * start.ratio, { steps: 6 });
  await page.mouse.up();
  const afterInsideDrag = await page.evaluate(({ id, x, y }) => {
    const item = state.elements.find(element => element.id === id);
    return { selected: state.selected === id, selection: state.selection.length, moved: Math.abs(item.x - x) + Math.abs(item.y - y), tails: item.tails.length, bends: item.tails[0].bends.length };
  }, { id: start.id, x: start.x, y: start.y });
  await page.evaluate(saved => {
    comicEditor.setActive(false, { switchWorkspace: false, recordUndo: false, fitView: false, notify: false });
    switchEditorWorkspace("single");
    setSelection(saved.selection, saved.selected);
    state.tailIndex = saved.tailIndex;
    state.tailBendIndex = saved.tailBendIndex;
    renderCanvas();
  }, start.saved);
  return { start, afterClick, afterDoubleClick, afterInsideDrag };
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

    const multi = await twoTails(page);
    assert.equal(multi.single, 26, "один хвост по умолчанию даёт 26 многоугольников");
    assert.equal(multi.both, 2 * multi.single, "два хвоста дают вдвое больше многоугольников");
    multi.probes.forEach(probe => {
      assert.equal(probe.kind, "fill", `хвост ${JSON.stringify(probe.tip)} залит`);
    });

    const dropdown = await tailDropdown(page);
    assert.equal(dropdown.before.tailCount, 0, "у нового бабла хвоста нет");
    assert.equal(dropdown.before.selectValue, "none", "список Tail показывает none");
    assert.equal(dropdown.created.tailCount, 1, "выбор стороны создаёт хвост");
    assert.deepEqual(dropdown.created.tip, { x: 0.95, y: 1.18 }, "кончик по умолчанию для bottom-right");
    assert.equal(dropdown.created.polygons, 50, "хвост из списка с авто-изгибом даёт 50 многоугольников");
    assert.equal(dropdown.created.axis, 49, "ось хвоста из списка содержит 49 точек");
    assert.deepEqual(dropdown.created.bends, [{ x: 0.896, y: 0.994 }], "хвост из списка получает авто-изгиб");
    assert.equal(dropdown.created.autoCurve, true, "новый хвост помечен авто-изгибом");
    assert.equal(dropdown.created.kind, "fill", "хвост из списка залит на холсте");
    assert.equal(dropdown.created.selectValue, "bottom-right", "список Tail показывает выбранную сторону");
    assert.equal(dropdown.cleared.tailCount, 0, "none очищает хвост");
    assert.equal(dropdown.cleared.polygons, 0, "после очистки многоугольников нет");
    assert.equal(dropdown.cleared.kind, "empty", "после очистки хвост исчез с холста");
    assert.equal(dropdown.cleared.selectValue, "none", "список Tail показывает none после очистки");

    const bend = await bendDrag(page);
    assert.ok(Math.abs(bend.after.bend.x - bend.before.x) > 0.01, "изгиб сдвинулся по X");
    assert.ok(Math.abs(bend.after.bend.y - bend.before.y) > 0.01, "изгиб сдвинулся по Y");
    assert.equal(bend.after.activeTail, 0, "активен первый хвост");
    assert.equal(bend.after.activeBend, 0, "активен перетаскиваемый изгиб");

    const tipInside = await tipInsideBody(page);
    assert.equal(tipInside.inside.inBody, false, "кончик не уходит внутрь корпуса");
    assert.ok(tipInside.inside.polygons > 0, "хвост продолжает рисоваться");
    assert.ok(Math.abs(tipInside.outside.tip.x - tipInside.before.x) > 0.01, "после выхода наружу кончик снова двигается");

    const axisClick = await axisClickKeepsSelection(page);
    assert.equal(axisClick.inBody, false, "точка пробы лежит вне корпуса");
    assert.equal(axisClick.selected, true, "нажатие по оси не снимает выделение");
    assert.equal(axisClick.selection, 1, "выделен один элемент");
    assert.equal(axisClick.tails, 1, "хвост на месте");

    const axisInside = await axisInsideBodyMovesBubble(page);
    assert.equal(axisInside.inBody, true, "точка пробы лежит внутри корпуса");
    assert.ok(axisInside.moved > 1, "нажатие по оси внутри корпуса двигает бабл");
    assert.equal(axisInside.selected, true, "нажатие внутри корпуса не снимает выделение");
    assert.equal(axisInside.tails, 1, "хвост на месте");

    const resizeOverAxis = await resizeHandleOverAxis(page);
    assert.equal(resizeOverAxis.axisHit, true, "ручка s лежит на оси хвоста");
    assert.equal(resizeOverAxis.axisOutside, true, "точка оси под ручкой лежит вне корпуса");
    assert.equal(resizeOverAxis.handle, true, "под указателем есть ручка ресайза");
    assert.ok(resizeOverAxis.grew > 1, "ручка ресайза работает поверх оси");
    assert.equal(resizeOverAxis.selected, true, "выделение сохранено");

    const rotateOverAxis = await rotateHandleOverAxis(page);
    assert.equal(rotateOverAxis.axisHit, true, "ручка поворота лежит на оси хвоста");
    assert.equal(rotateOverAxis.axisOutside, true, "точка оси под ручкой лежит вне корпуса");
    assert.equal(rotateOverAxis.rotateHandle, true, "под указателем есть ручка поворота");
    assert.ok(rotateOverAxis.turned > 0.5, "ручка поворота работает поверх оси");
    assert.equal(rotateOverAxis.selected, true, "выделение сохранено");

    const bends = await bendAddRemove(page);
    assert.equal(bends.added.count, 1, "двойной клик по оси добавляет изгиб");
    assert.equal(bends.added.autoCurve, false, "добавление изгиба выключает авто-изгиб");
    assert.equal(bends.added.activeBend, 0, "новый изгиб активен");
    assert.equal(bends.removedByDoubleClick, 0, "двойной клик по ручке удаляет изгиб");
    assert.equal(bends.readded, 1, "изгиб добавляется повторно");
    assert.equal(bends.removedByKey.count, 0, "Delete удаляет активный изгиб");
    assert.equal(bends.removedByKey.elements, 1, "Delete не удаляет бабл");

    const auto = await autoCurve(page);
    assert.deepEqual(auto.fixed.first, [{ x: 0.173, y: 1.099 }], "авто-изгиб для нижне-левого кончика");
    assert.deepEqual(auto.fixed.second, [{ x: 0.896, y: 0.994 }], "авто-изгиб следует за кончиком");
    assert.equal(auto.dragged.autoCurve, true, "перетаскивание кончика не выключает авто-изгиб");
    assert.notDeepEqual(auto.dragged.bends, auto.fixed.first, "после перетаскивания кончика изгиб пересчитан");
    assert.ok(auto.bendScreen, "ручка изгиба на месте");
    assert.equal(auto.afterBendDrag.autoCurve, false, "перетаскивание ручки изгиба выключает авто-изгиб");
    assert.notDeepEqual(auto.afterBendDrag.bends, auto.dragged.bends, "ручка изгиба сдвинулась");
    assert.equal(auto.afterBendRemove.count, 0, "двойной клик по ручке изгиба удаляет изгиб");
    assert.equal(auto.afterBendRemove.autoCurve, false, "удаление изгиба выключает авто-изгиб");

    const panel = await tailPanel(page);
    assert.equal(panel.first.tailCount, 2, "у бабла два хвоста");
    assert.equal(panel.first.summary, "Tail 1 of 2", "подпись активного хвоста");
    assert.equal(panel.first.paramsHidden, false, "поля хвоста показаны");
    assert.equal(panel.first.removeDisabled, false, "кнопка удаления доступна");
    assert.equal(panel.first.selectValue, "bottom-left", "список Tail показывает сторону первого хвоста");
    assert.equal(panel.first.baseWidth, "0.28", "поле Base Width показывает первый хвост");
    assert.equal(panel.first.autoChecked, true, "галочка авто-изгиба первого хвоста");
    assert.equal(panel.second.activeTail, 1, "нажатие по ручке кончика делает хвост активным");
    assert.equal(panel.second.summary, "Tail 2 of 2", "подпись второго хвоста");
    assert.equal(panel.second.selectValue, "bottom-right", "список Tail показывает сторону второго хвоста");
    assert.equal(panel.second.baseWidth, "0.4", "поле Base Width показывает второй хвост");
    assert.equal(panel.second.autoChecked, false, "у второго хвоста авто-изгиб выключен");
    assert.equal(panel.wide.tails[1].base_width, 0.5, "поле Base Width пишет в активный хвост");
    assert.equal(panel.wide.tails[0].base_width, 0.28, "первый хвост не тронут");
    assert.equal(panel.clamped.tails[1].tip_width, 0.5, "Tip Width зажимается до Base Width");
    assert.equal(panel.dotted.tails[1].style, "dots", "Style пишет стиль активного хвоста");
    assert.equal(panel.dotted.circles, 2, "точки рисуются");
    assert.equal(panel.auto.tails[1].auto_curve, true, "галочка включает авто-изгиб");
    assert.equal(panel.auto.tails[1].bends, 1, "авто-изгиб вычислен");
    assert.equal(panel.added.tailCount, 3, "кнопка + Tail добавляет хвост");
    assert.equal(panel.added.activeTail, 2, "новый хвост активен");
    assert.equal(panel.added.summary, "Tail 3 of 3", "подпись третьего хвоста");
    assert.deepEqual(panel.added.tails[2].tip, { x: 0.95, y: -0.18 }, "новый хвост получает свободную сторону");
    assert.equal(panel.added.tails[2].auto_curve, true, "новый хвост с авто-изгибом");
    assert.equal(panel.added.tails[2].bends, 1, "у нового хвоста вычислен изгиб");
    assert.equal(panel.removed.tailCount, 2, "кнопка − Tail удаляет активный хвост");
    assert.equal(panel.removed.activeTail, 1, "активным остаётся предыдущий хвост");
    assert.equal(panel.removed.summary, "Tail 2 of 2", "подпись после удаления");
    assert.equal(panel.typed.tails[1].tip_width, 0.5, "набор Base Width не трогает Tip Width до фиксации");
    assert.equal(panel.committed.tails[1].base_width, 0.28, "Base Width зафиксирован");
    assert.equal(panel.committed.tails[1].tip_width, 0.28, "после фиксации Tip Width зажат до Base Width");
    assert.equal(panel.custom.value, "custom", "нестандартный кончик показывается как custom");
    assert.equal(panel.custom.disabled, true, "вариант custom недоступен для выбора");

    const frame = await renderPassFailureClearsCache(page);
    assert.equal(frame.threw, true, "исключение в проходе кадра не проглочено");
    assert.equal(frame.passAfterFailure, 0, "проход кадра сброшен после исключения");
    assert.equal(frame.cacheAfterFailure, 0, "кэш кадра очищен после исключения");
    assert.equal(frame.staleMatchesFresh, true, "вне прохода геометрия соответствует изменённому хвосту");
    assert.equal(frame.passAfterFrame, 0, "следующий кадр сбрасывает проход");
    assert.equal(frame.cacheAfterFrame, 0, "следующий кадр очищает кэш");
    assert.equal(frame.nextMatchesFresh, true, "следующий кадр пересчитывает геометрию");

    const comic = await comicModeAxisKeepsSelection(page);
    assert.equal(comic.start.comicMode, true, "комик-редактор активен");
    assert.equal(comic.start.axisHit, true, "точка пробы лежит на оси хвоста");
    assert.equal(comic.start.axisOutside, true, "точка проби лежит вне корпуса");
    assert.equal(comic.start.probePoint.hit, null, "точка пробы не попадает ни в один слой");
    assert.equal(comic.start.probePoint.tailHandle, false, "точка пробы не совпадает с ручкой кончика");
    assert.equal(comic.start.probePoint.bendHandle, false, "точка пробы не совпадает с ручкой изгиба");
    assert.equal(comic.start.axisInside, true, "вторая точка пробы лежит внутри корпуса");
    assert.equal(comic.afterClick.selected, true, "нажатие по оси вне корпуса не снимает выделение");
    assert.equal(comic.afterClick.selection, 1, "выделен один элемент");
    assert.equal(comic.afterClick.tails, 1, "хвост на месте");
    assert.equal(comic.afterDoubleClick.bends, 1, "двойной клик по оси добавляет изгиб");
    assert.equal(comic.afterDoubleClick.selected, true, "двойной клик по оси сохраняет выделение");
    assert.ok(comic.afterInsideDrag.moved > 1, "нажатие по оси внутри корпуса двигает бабл");
    assert.equal(comic.afterInsideDrag.selected, true, "нажатие внутри корпуса не снимает выделение");
    assert.equal(comic.afterInsideDrag.tails, 1, "хвост на месте после перетаскивания");

    assert.deepEqual(pageErrors, []);
    console.log("bubble_tail_browser_smoke: OK");
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exit(1); });
