const assert = require("node:assert/strict");
const core = require("../web/project/bubble-tail-core.js");

// 1. Значения по умолчанию и зажимы.
assert.deepEqual(core.DEFAULT_TAIL, { base_width: 0.28, tip_width: 0, taper: 2.0, fillet: 0.09, style: "pointed" });
{
  const tail = core.normalizeTail({ tip: { x: 0.05, y: 1.18 } }, 380, 245);
  assert.deepEqual(tail, {
    tip: { x: 0.05, y: 1.18 },
    bends: [],
    baseW: 0.28 * 245,
    tipW: 0,
    taper: 2,
    fillet: 0.09 * 245,
    style: "pointed",
  });
}
{
  const tail = core.normalizeTail({
    tip: { x: -5, y: 9 },
    bends: [{ x: 4, y: -4 }, { x: "0.5", y: 0.5 }, { x: null, y: 1 }, "junk", { x: 0.2, y: 0.2 }],
    base_width: 5,
    tip_width: 9,
    taper: 0.1,
    fillet: 7,
    style: "curly",
  }, 400, 200);
  assert.deepEqual(tail.tip, { x: -2, y: 3 });
  assert.deepEqual(tail.bends, [{ x: 3, y: -2 }, { x: 0.5, y: 0.5 }, { x: 0.2, y: 0.2 }]);
  assert.equal(tail.baseW, 1 * 200);
  assert.equal(tail.tipW, 1 * 200);
  assert.equal(tail.taper, 0.5);
  assert.equal(tail.fillet, 0.5 * 200);
  assert.equal(tail.style, "pointed");
}

// 2. Нечисловые значения и лимит изгибов.
assert.equal(core.normalizeTail({ tip: { x: "abc", y: 1 } }, 100, 100), null);
assert.equal(core.normalizeTail({ tip: { x: "0x10", y: 1 } }, 100, 100), null);
assert.equal(core.normalizeTail({ tip: { x: 0.5, y: null } }, 100, 100), null);
assert.equal(core.normalizeTail(null, 100, 100), null);
assert.equal(core.normalizeTail({ tip: { x: 0.5, y: 0.5 }, base_width: null, taper: "", fillet: true }, 100, 100).baseW, 0.28 * 100);
{
  const bends = Array.from({ length: 20 }, (_, index) => ({ x: index / 100, y: 0.5 }));
  assert.equal(core.normalizeTail({ tip: { x: 0.5, y: 1.2 }, bends }, 100, 100).bends.length, 16);
}

// 3. Кончики по умолчанию и выбор стороны списка Tail.
assert.deepEqual(core.defaultTipForSide("bottom-left"), { x: 0.05, y: 1.18 });
assert.deepEqual(core.defaultTipForSide("bottom-right"), { x: 0.95, y: 1.18 });
assert.deepEqual(core.defaultTipForSide("top-left"), { x: 0.05, y: -0.18 });
assert.deepEqual(core.defaultTipForSide("top-right"), { x: 0.95, y: -0.18 });
assert.deepEqual(core.defaultTipForSide("left"), { x: -0.18, y: 0.5 });
assert.deepEqual(core.defaultTipForSide("right"), { x: 1.18, y: 0.5 });
assert.deepEqual(core.defaultTipForSide("nonsense"), { x: 0.05, y: 1.18 });
assert.equal(core.presetSideForTip({ x: 0.04, y: 1.2 }), "bottom-left");
assert.equal(core.presetSideForTip({ x: -0.2, y: 0.45 }), "left");
assert.equal(core.presetSideForTip({ x: 0.5, y: 0.5 }), "left");
assert.equal(core.presetSideForTip({ x: "x", y: 1 }), "none");
assert.equal(core.presetSideForTip({ x: 0.5, y: 1.18 }), "bottom-left");
assert.equal(core.presetSideForTip({ x: 0.5, y: -0.18 }), "top-left");

// 4. Перевод старых полей.
assert.deepEqual(core.tailsFromLegacyFields({}), []);
assert.deepEqual(core.tailsFromLegacyFields({ tail: "none" }), []);
assert.deepEqual(core.tailsFromLegacyFields({ tail: "none", extra_tails: ["left"] }), []);
{
  const tails = core.tailsFromLegacyFields({ tail: "bottom-right", tail_style: "dots", extra_tails: ["left", "none", "top-right"] });
  assert.deepEqual(tails, [
    { tip: { x: 0.95, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "dots" },
    { tip: { x: -0.18, y: 0.5 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "dots" },
    { tip: { x: 0.95, y: -0.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "dots" },
  ]);
}
assert.deepEqual(core.tailsFromLegacyFields({ tail: "left", tail_tip_x: -0.4, tail_tip_y: 0.3 })[0].tip, { x: -0.4, y: 0.3 });
assert.deepEqual(core.tailsFromLegacyFields({ tail: "left", tail_tip_x: -0.4 })[0].tip, { x: -0.18, y: 0.5 });

// --- Геометрия ленты (Task 2) ---
const ovalInside = (w, h) => (x, y) => ((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2 <= 1;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lineDistance = (point, a, b) => Math.abs((b[0] - a[0]) * (a[1] - point[1]) - (a[0] - point[0]) * (b[1] - a[1])) / distance(a, b);
const near = (a, b, tolerance = 1e-6) => Math.abs(a[0] - b[0]) <= tolerance && Math.abs(a[1] - b[1]) <= tolerance;
const EMPTY = { polygons: [], circles: [], axis: [], exit: null };

// 5. Прямой хвост с taper: 1 и fillet: 0 — треугольник с базой на контуре корпуса.
{
  const w = 380, h = 245, inside = ovalInside(w, h);
  const result = core.buildTail({ tip: { x: 0.05, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 1, fillet: 0 }, w, h, inside);
  assert.equal(result.axis.length, 25);
  assert.equal(result.polygons.length, 24);
  assert.equal(result.circles.length, 0);
  assert.ok(result.exit, "у хвоста есть точка выхода");
  const tip = [0.05 * w, 1.18 * h];
  const direction = [tip[0] - w / 2, tip[1] - h / 2];
  const length = Math.hypot(direction[0], direction[1]);
  const normal = [-direction[1] / length, direction[0] / length];
  const exitT = 1 / Math.hypot(direction[0] / (w / 2), direction[1] / (h / 2));
  const expectedExit = [w / 2 + direction[0] * exitT, h / 2 + direction[1] * exitT];
  assert.ok(near(result.exit, expectedExit), "точка выхода — пересечение оси с контуром корпуса");
  const half = 0.28 * Math.min(w, h) / 2;
  const leftBase = [result.exit[0] + normal[0] * half, result.exit[1] + normal[1] * half];
  const rightBase = [result.exit[0] - normal[0] * half, result.exit[1] - normal[1] * half];
  const start = result.axis.findIndex(point => inside(point[0], point[1]));
  result.polygons.forEach((quad, index) => {
    assert.equal(quad.length, 4);
    const axisPoint = result.axis[start + index];
    if (inside(axisPoint[0], axisPoint[1])) return;
    assert.ok(lineDistance(quad[0], leftBase, tip) < 1e-6, `левая кромка на стороне треугольника (${index})`);
    assert.ok(lineDistance(quad[3], rightBase, tip) < 1e-6, `правая кромка на стороне треугольника (${index})`);
  });
  assert.ok(near(result.polygons[23][1], tip), "левый край сходится в кончик");
  assert.ok(near(result.polygons[23][2], tip), "правый край сходится в кончик");
}

// 6. Хвост по умолчанию: 24 четырёхугольника и две заплатки скругления, ширина убывает, лента симметрична.
{
  const w = 380, h = 245, inside = ovalInside(w, h);
  const result = core.buildTail({ tip: { x: 0.05, y: 1.18 } }, w, h, inside);
  assert.equal(result.axis.length, 25);
  assert.equal(result.polygons.length, 26);
  assert.equal(result.polygons[24].length, 23);
  assert.equal(result.polygons[25].length, 23);
  assert.equal(result.circles.length, 0);
  const tip = [0.05 * w, 1.18 * h];
  const centre = [w / 2, h / 2];
  let previousWidth = Infinity;
  result.polygons.slice(0, 24).forEach((quad, index) => {
    const width = distance(quad[0], quad[3]);
    assert.ok(width <= previousWidth + 1e-9, `ширина не растёт (${index})`);
    previousWidth = width;
    const middle = [(quad[0][0] + quad[3][0]) / 2, (quad[0][1] + quad[3][1]) / 2];
    assert.ok(lineDistance(middle, centre, tip) < 1e-6, `ось проходит через середину ленты (${index})`);
  });
}

// 7. Изогнутый хвост: ось из 73 точек, 74 многоугольника, кромки не заламываются.
{
  const w = 380, h = 245, inside = ovalInside(w, h);
  const result = core.buildTail({ tip: { x: 0.98, y: 1.2 }, bends: [{ x: 0.35, y: 1.12 }, { x: 0.7, y: 1.32 }] }, w, h, inside);
  assert.equal(result.axis.length, 73);
  assert.equal(result.polygons.length, 74);
  assert.deepEqual([result.polygons[72].length, result.polygons[73].length].sort((a, b) => a - b), [23, 24]);
  const quads = result.polygons.slice(0, 72);
  const start = result.axis.findIndex(point => inside(point[0], point[1]));
  let minimumProjection = Infinity;
  quads.forEach((quad, index) => {
    const from = result.axis[start + index], to = result.axis[start + index + 1];
    const step = distance(from, to) || 1;
    for (const [edgeFrom, edgeTo] of [[quad[0], quad[1]], [quad[3], quad[2]]]) {
      const projection = ((edgeTo[0] - edgeFrom[0]) * (to[0] - from[0]) + (edgeTo[1] - edgeFrom[1]) * (to[1] - from[1])) / step;
      minimumProjection = Math.min(minimumProjection, projection);
    }
  });
  assert.ok(minimumProjection > 0.4, `шаги кромок идут вдоль оси (${minimumProjection})`);
}

// 8. Скругление стыка: точка касания не дальше 60 % оставшейся длины края и 2.5 ширины базы.
{
  const w = 380, h = 245, inside = ovalInside(w, h);
  const result = core.buildTail({ tip: { x: 0.05, y: 1.18 }, fillet: 0.3 }, w, h, inside);
  const quads = result.polygons.slice(0, result.polygons.length - 2);
  const patches = result.polygons.slice(result.polygons.length - 2);
  assert.equal(patches.length, 2, "скругление построено на обеих кромках");
  const edges = [
    [...quads.map(quad => quad[0]), quads[quads.length - 1][1]],
    [...quads.map(quad => quad[3]), quads[quads.length - 1][2]],
  ];
  const polylineLength = points => points.reduce((sum, point, position, list) => (position ? sum + distance(list[position - 1], point) : 0), 0);
  patches.forEach((patch, index) => {
    const junction = patch[0];
    const touch = patch[20];
    const walk = patch.slice(21).reverse();
    assert.ok(walk.length > 0, `заплатка содержит точки кромки (${index})`);
    const used = polylineLength([junction, ...walk, touch]);
    const edge = edges.map(points => ({ points, index: points.findIndex(point => distance(point, walk[0]) < 1e-9) })).find(entry => entry.index >= 0);
    assert.ok(edge, `точка заплатки лежит на кромке (${index})`);
    const remaining = distance(junction, edge.points[edge.index]) + polylineLength(edge.points.slice(edge.index));
    assert.ok(used <= 0.6 * remaining + 1e-6, `касательная точка не дальше 60 % края (${index})`);
    assert.ok(used <= 2.5 * 0.28 * Math.min(w, h) + 1e-6, `касательная точка не дальше 2.5 ширины базы (${index})`);
  });
}

// 9. Кружки мысли.
{
  const w = 385, h = 270;
  const result = core.buildTail({ tip: { x: 0.05, y: 1.18 }, style: "dots" }, w, h, ovalInside(w, h));
  assert.deepEqual(result.polygons, []);
  assert.equal(result.circles.length, 2);
  assert.ok(Math.abs(result.circles[0][2] - 0.072 * 270) < 1e-9);
  assert.ok(Math.abs(result.circles[1][2] - 0.038 * 270) < 1e-9);
  assert.ok(result.circles[0][2] > result.circles[1][2], "первый кружок больше второго");
}

// 10. Вырожденные случаи не дают исключений.
{
  const w = 380, h = 245, inside = ovalInside(w, h);
  assert.deepEqual(core.buildTail({ tip: { x: 0.5, y: 0.5 } }, w, h, inside), EMPTY);
  assert.deepEqual(core.buildTail({ tip: { x: 0.05, y: 1.18 } }, w, h, () => false), EMPTY);
  assert.deepEqual(core.buildTail(null, w, h, inside), EMPTY);
  assert.deepEqual(core.buildTail({ tip: { x: 0.05, y: 1.18 } }, 0, 0, inside), EMPTY);
  assert.deepEqual(core.buildTail({ tip: { x: 0.05, y: 1.18 } }, w, h, null), EMPTY);
  assert.deepEqual(core.buildTail({ tip: { x: 0.05, y: 1.18 } }, w, h, () => { throw new Error("boom"); }), EMPTY);
  assert.equal(core.buildTail({ tip: { x: 0.05, y: 1.18 }, bends: "junk" }, w, h, inside).polygons.length, 26);
  assert.equal(core.buildTail({ tip: { x: 0.05, y: 1.18 }, fillet: 0 }, w, h, inside).polygons.length, 24);
}

// --- Эталон геометрии (Task 3) ---
const fs = require("node:fs");
const path = require("node:path");
const GEOMETRY_PATH = path.join(__dirname, "bubble_tail_geometry.json");
const writeReference = process.argv.includes("--write");
const geometryCases = JSON.parse(fs.readFileSync(GEOMETRY_PATH, "utf8"));

const samplePathPoints = (points, w, h, steps = 16) => {
  const out = [];
  points.forEach((current, index) => {
    const next = points[(index + 1) % points.length];
    const p0 = [current.x, current.y], p1 = [current.out_x ?? current.x, current.out_y ?? current.y];
    const p3 = [next.x, next.y], p2 = [next.in_x ?? next.x, next.in_y ?? next.y];
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps, u = 1 - t;
      out.push([
        (u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0]) * w,
        (u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]) * h,
      ]);
    }
  });
  return out;
};

const pointInPolygon = (polygon, x, y) => {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const current = polygon[index], other = polygon[previous];
    if ((current[1] > y) !== (other[1] > y) && x < ((other[0] - current[0]) * (y - current[1])) / (other[1] - current[1]) + current[0]) inside = !inside;
  }
  return inside;
};

const insideForCase = entry => {
  if (entry.body === "path_points") {
    const polygon = samplePathPoints(entry.path_points, entry.w, entry.h);
    return (x, y) => pointInPolygon(polygon, x, y);
  }
  return (x, y) => ((x - entry.w / 2) / (entry.w / 2)) ** 2 + ((y - entry.h / 2) / (entry.h / 2)) ** 2 <= 1;
};

const closeTo = (value, target) => Math.abs(value - target) <= 1e-6;

if (writeReference) {
  geometryCases.forEach(entry => {
    entry.expected = core.buildTail(entry.tail, entry.w, entry.h, insideForCase(entry));
  });
  fs.writeFileSync(GEOMETRY_PATH, JSON.stringify(geometryCases, null, 2) + "\n", "utf8");
  console.log("bubble_tail_geometry.json: обновлён");
} else {
  geometryCases.forEach(entry => {
    const expected = entry.expected;
    assert.ok(expected, `${entry.name}: эталон не снят — запустите node tests/bubble_tail_core_test.cjs --write`);
    const result = core.buildTail(entry.tail, entry.w, entry.h, insideForCase(entry));
    assert.equal(result.polygons.length, expected.polygons.length, `${entry.name}: число многоугольников`);
    result.polygons.forEach((polygon, index) => {
      const reference = expected.polygons[index];
      assert.equal(polygon.length, reference.length, `${entry.name}: вершины многоугольника ${index}`);
      polygon.forEach((point, vertex) => {
        assert.ok(closeTo(point[0], reference[vertex][0]) && closeTo(point[1], reference[vertex][1]), `${entry.name}: вершина ${index}/${vertex}`);
      });
    });
    assert.equal(result.circles.length, expected.circles.length, `${entry.name}: число кружков`);
    result.circles.forEach((circle, index) => {
      const reference = expected.circles[index];
      for (let part = 0; part < 3; part += 1) assert.ok(closeTo(circle[part], reference[part]), `${entry.name}: кружок ${index}`);
    });
    assert.equal(result.axis.length, expected.axis.length, `${entry.name}: длина оси`);
    result.axis.forEach((point, index) => {
      assert.ok(closeTo(point[0], expected.axis[index][0]) && closeTo(point[1], expected.axis[index][1]), `${entry.name}: ось ${index}`);
    });
    assert.ok(result.exit && expected.exit, `${entry.name}: точка выхода`);
    assert.ok(closeTo(result.exit[0], expected.exit[0]) && closeTo(result.exit[1], expected.exit[1]), `${entry.name}: точка выхода`);
  });
}

console.log("bubble_tail_core_test: OK");
