# Геометрия хвостов речевых баблов — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Заменить жёсткий треугольник хвоста лентой по осевой линии: сплайн Катмулла—Рома через центр коробки, точки изгиба и кончик, ширина у базы и у кончика, профиль сужения, скругление стыка с корпусом и цепочка кружков мысли. Форма одинакова в Canvas и в Pillow-экспортёре.

**Architecture:** Геометрия живёт в двух зеркальных модулях без DOM и без Pillow: `web/project/bubble-tail-core.js` (UMD, как `bubble-merge-core.js`) и `speech_bubble_forge/bubble_tail.py`. `web/project/editor-shell.js` переводит модель на `item.tails`, спрашивает ядро через предикат «точка внутри корпуса» и заливает тело и хвосты одним путём. `speech_bubble_forge/renderer.py` повторяет то же для экспорта. Эталон `tests/bubble_tail_geometry.json` снимается с JS-ядра и проверяется обоими ядрами и обоими рендерерами.

**Tech Stack:** Vanilla JS без сборки (классические скрипты, UMD), Canvas 2D, Node 22, Playwright + Chromium для смоука, Python 3.10+ и Pillow.

## Global Constraints

- Новых зависимостей и сборки нет; paper.js не используется; модули — только в существующем UMD-стиле.
- Модель: `item.tails = [{ tip: {x, y}, bends: [{x, y}], base_width, tip_width, taper, fillet, style }]`; `style` — `"pointed"` или `"dots"`.
- Зажимы ядра: `tip` и `bends` в `[-2, 3]`; не больше 16 изгибов; `base_width` в `[0.02, 1]`; `tip_width` в `[0, base_width]`; `taper` в `[0.5, 6]`; `fillet` в `[0, 0.5]`; любое другое значение `style` — `"pointed"`. Нечисло в числовом поле — значение по умолчанию; нечисловой кончик — хвост пропускается.
- Числом считается конечный `number` или строка, которая после обрезки пробелов совпадает с десятичной записью числа (`^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$`). `null`, `undefined`, `""`, `"   "`, `true`, `false`, массивы, объекты, `"0x10"`, `"Infinity"`, `"NaN"` — не число. Правило одинаково в JS и Python.
- Ядро не бросает исключений: при негодных входных данных возвращает `{ polygons: [], circles: [], axis: [], exit: null }`.
- `speech_bubble_forge/bubble_tail.py` не импортирует `renderer`; его импортирует только `renderer.py`. Импорт `speech_bubble_forge.api` не должен подтягивать `renderer` (проверка `tests/test_audit_cleanup.py`).
- Legacy-страница `web/speech-bubble-editor.html` и `web/project/project-schema.js` не меняются. В `renderer.py` старые поля хвоста (`tail`, `tail_tip_x`, `tail_tip_y`, `tail_side`, `tail_style`, `extra_tails`) остаются запасным путём; `_tail_points`, `_thought_tail_circles`, `_all_tail_point_sets` и `DEFAULT_LAYOUT` не меняются.
- В редакторе старые поля переводятся в `tails` и удаляются: после загрузки у бабла остаётся только `tails`.
- Отступы: 4 пробела в `web/project/editor-shell.js` и в Python; новые `web/project/*.js` и `tests/*.cjs` — 2 пробела. UTF-8 без BOM, LF.
- Коммиты — точечными путями: сначала `git add -- <пути>` (новый файл иначе не попадает в коммит по путям), затем `git diff --cached --name-status`, затем `git commit -m "..." -- <пути>`. Без `git add -A`, без amend, rebase и push. Чужой файл `web/assets/shapes/comic_emerald_panel_soft.svg` уже лежит в индексе — в коммиты попадать не должен.
- Спека: `docs/superpowers/specs/2026-12-06-bubble-tails-design.md`.
- Команды в плане записаны в bash-стиле. На Windows выполнять в PowerShell. Для гейта с браузером сначала задать `$env:NODE_PATH = "$env:TEMP/sbe-browser/node_modules"` и `$env:PYTHON = "$env:TEMP/sbe-venv/Scripts/python.exe"`.
- Гейт: `python tools/validate_repo.py --browser` — `node --check` для всех `web/**/*.js`, компиляция всех `*.py`, `pytest -q`, `node tests/*_test.cjs`, `node tests/*browser_smoke.cjs` (вывод `SKIP` недопустим), `git diff --check HEAD`.
- Известное расхождение рендереров, которое план не чинит: у острого кончика (`tip_width: 0`) последние пиксели ленты тоньше одного пикселя. Canvas сглаживает такой клин и не рисует там обводку, Pillow заливает его целиком и обводит до конца. Пробы паритета ставятся вне последних 15 % длины хвоста. На стыке заплатки скругления с корпусом и с лентой Pillow может оставить один-два пикселя без заливки: обе стороны такого шва рисуются как границы многоугольников. Проверка `test_union_mask_has_no_hairline_gaps` ловит только сквозные щели в один пиксель, поэтому такой остаток ошибкой не считается.

---

### Task 1: Ядро JS — модель, зажимы и перевод старых полей

**Files:**
- Create: `web/project/bubble-tail-core.js`
- Test: `tests/bubble_tail_core_test.cjs`

**Interfaces:**
- Consumes: ничего.
- Produces: глобальный `SpeechBubbleBubbleTailCore` (в Node — `require("../web/project/bubble-tail-core.js")`) с экспортами:
  - `DEFAULT_TAIL: { base_width: 0.28, tip_width: 0, taper: 2.0, fillet: 0.09, style: "pointed" }` (заморожен);
  - `normalizeTail(tail, w, h) => { tip: {x, y}, bends: [{x, y}], baseW, tipW, taper, fillet, style } | null` — `baseW`, `tipW`, `fillet` в логических единицах (`min(w, h)`), координаты в долях коробки;
  - `tailsFromLegacyFields(fields) => tail[]` — массив в новой модели, координаты в долях коробки;
  - `defaultTipForSide(side) => { x, y }`;
  - `presetSideForTip(tip) => "none" | "top-left" | "top-right" | "bottom-left" | "bottom-right" | "left" | "right"`.

- [ ] **Step 1: Написать падающий тест**

Создать `tests/bubble_tail_core_test.cjs`:

```js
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

console.log("bubble_tail_core_test: OK");
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node tests/bubble_tail_core_test.cjs`

Expected: FAIL — `Cannot find module ../web/project/bubble-tail-core.js`.

- [ ] **Step 3: Создать модуль**

Создать `web/project/bubble-tail-core.js`:

```js
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SpeechBubbleBubbleTailCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_TAIL = Object.freeze({ base_width: 0.28, tip_width: 0, taper: 2.0, fillet: 0.09, style: "pointed" });
  const TIP_MIN = -2;
  const TIP_MAX = 3;
  const MAX_BENDS = 16;
  const SIDE_ORDER = ["top-left", "top-right", "bottom-left", "bottom-right", "left", "right"];

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  // Число — конечный number или строка с десятичной записью числа.
  const NUMERIC_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  function toNumber(value, fallback) {
    if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
    if (typeof value === "string") {
      const text = value.trim();
      if (text !== "" && NUMERIC_TEXT.test(text)) {
        const parsed = Number(text);
        return Number.isFinite(parsed) ? parsed : fallback;
      }
    }
    return fallback;
  }

  function defaultTipForSide(side) {
    switch (side) {
      case "left": return { x: -0.18, y: 0.5 };
      case "right": return { x: 1.18, y: 0.5 };
      case "bottom-right": return { x: 0.95, y: 1.18 };
      case "top-left": return { x: 0.05, y: -0.18 };
      case "top-right": return { x: 0.95, y: -0.18 };
      default: return { x: 0.05, y: 1.18 };
    }
  }

  function presetSideForTip(tip) {
    const x = toNumber(tip && tip.x, null);
    const y = toNumber(tip && tip.y, null);
    if (x === null || y === null) return "none";
    let best = SIDE_ORDER[0];
    let bestDistance = Infinity;
    for (const side of SIDE_ORDER) {
      const preset = defaultTipForSide(side);
      const distance = Math.hypot(preset.x - x, preset.y - y);
      if (distance < bestDistance - 1e-9) {
        best = side;
        bestDistance = distance;
      }
    }
    return best;
  }

  function normalizeTail(tail, w, h) {
    if (!tail || typeof tail !== "object" || Array.isArray(tail)) return null;
    const size = Math.max(1, Math.min(w, h));
    const tipX = toNumber(tail.tip && tail.tip.x, null);
    const tipY = toNumber(tail.tip && tail.tip.y, null);
    if (tipX === null || tipY === null) return null;
    const baseRatio = clamp(toNumber(tail.base_width, DEFAULT_TAIL.base_width), 0.02, 1);
    const tipRatio = clamp(toNumber(tail.tip_width, DEFAULT_TAIL.tip_width), 0, baseRatio);
    const bends = [];
    for (const bend of Array.isArray(tail.bends) ? tail.bends : []) {
      if (bends.length >= MAX_BENDS) break;
      const x = toNumber(bend && bend.x, null);
      const y = toNumber(bend && bend.y, null);
      if (x === null || y === null) continue;
      bends.push({ x: clamp(x, TIP_MIN, TIP_MAX), y: clamp(y, TIP_MIN, TIP_MAX) });
    }
    return {
      tip: { x: clamp(tipX, TIP_MIN, TIP_MAX), y: clamp(tipY, TIP_MIN, TIP_MAX) },
      bends,
      baseW: baseRatio * size,
      tipW: tipRatio * size,
      taper: clamp(toNumber(tail.taper, DEFAULT_TAIL.taper), 0.5, 6),
      fillet: clamp(toNumber(tail.fillet, DEFAULT_TAIL.fillet), 0, 0.5) * size,
      style: tail.style === "dots" ? "dots" : "pointed",
    };
  }

  function tailsFromLegacyFields(fields) {
    const source = fields && typeof fields === "object" ? fields : {};
    const side = source.tail;
    if (side === undefined || side === null || side === "none") return [];
    const style = source.tail_style === "dots" ? "dots" : "pointed";
    const make = (tailSide, tip) => ({
      tip: tip || defaultTipForSide(tailSide),
      bends: [],
      base_width: DEFAULT_TAIL.base_width,
      tip_width: DEFAULT_TAIL.tip_width,
      taper: DEFAULT_TAIL.taper,
      fillet: DEFAULT_TAIL.fillet,
      style,
    });
    const tipX = toNumber(source.tail_tip_x, null);
    const tipY = toNumber(source.tail_tip_y, null);
    const tails = [make(side, tipX !== null && tipY !== null ? { x: tipX, y: tipY } : null)];
    for (const extra of Array.isArray(source.extra_tails) ? source.extra_tails : []) {
      if (extra === "none") continue;
      tails.push(make(extra));
    }
    return tails;
  }

  return Object.freeze({ DEFAULT_TAIL, normalizeTail, tailsFromLegacyFields, defaultTipForSide, presetSideForTip });
});
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `node tests/bubble_tail_core_test.cjs`

Expected: PASS — `bubble_tail_core_test: OK`.

- [ ] **Step 5: Коммит**

```bash
git add -- web/project/bubble-tail-core.js tests/bubble_tail_core_test.cjs
git diff --cached --name-status
git commit -m "Add bubble tail core model and legacy field conversion" -- web/project/bubble-tail-core.js tests/bubble_tail_core_test.cjs
```

### Task 2: Ядро JS — `buildTail` и геометрия ленты

**Files:**
- Modify: `web/project/bubble-tail-core.js` — добавить `buildTail` и внутренние функции, расширить экспорт
- Test: `tests/bubble_tail_core_test.cjs` — добавить блок геометрии

**Interfaces:**
- Consumes: `DEFAULT_TAIL`, `normalizeTail` из Task 1.
- Produces: `buildTail(tail, w, h, inside) => { polygons: [[x, y], ...][], circles: [[x, y, r], ...], axis: [[x, y], ...], exit: [x, y] | null }`. `inside(x, y)` — «точка внутри корпуса» в логических единицах коробки. Негодный вход даёт `{ polygons: [], circles: [], axis: [], exit: null }`.

- [ ] **Step 1: Дописать падающий тест**

В `tests/bubble_tail_core_test.cjs` вставить перед строкой `console.log("bubble_tail_core_test: OK");`:

```js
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
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node tests/bubble_tail_core_test.cjs`

Expected: FAIL — `core.buildTail is not a function`.

- [ ] **Step 3: Добавить геометрию в модуль**

В `web/project/bubble-tail-core.js` вставить перед строкой `return Object.freeze({ DEFAULT_TAIL, normalizeTail, tailsFromLegacyFields, defaultTipForSide, presetSideForTip });`:

```js
  const AXIS_STEPS = 24;
  const EMPTY_RESULT = () => ({ polygons: [], circles: [], axis: [], exit: null });

  const lerpPoint = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const pointDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // Точка на границе между inner (внутри корпуса) и outer (снаружи): iterations делений пополам, возвращается наружная точка.
  const bisectToContour = (inner, outer, inside, iterations) => {
    let innerPoint = inner, outerPoint = outer;
    for (let step = 0; step < iterations; step += 1) {
      const middle = [(innerPoint[0] + outerPoint[0]) / 2, (innerPoint[1] + outerPoint[1]) / 2];
      if (inside(middle[0], middle[1])) innerPoint = middle; else outerPoint = middle;
    }
    return outerPoint;
  };

  function wrapAngle(angle) {
    let value = angle;
    while (value > Math.PI) value -= 2 * Math.PI;
    while (value < -Math.PI) value += 2 * Math.PI;
    return value;
  }

  function catmullRom(points, steps) {
    const first = [2 * points[0][0] - points[1][0], 2 * points[0][1] - points[1][1]];
    const last = [2 * points[points.length - 1][0] - points[points.length - 2][0], 2 * points[points.length - 1][1] - points[points.length - 2][1]];
    const padded = [first, ...points, last];
    const samples = [];
    for (let index = 1; index < padded.length - 2; index += 1) {
      const p0 = padded[index - 1], p1 = padded[index], p2 = padded[index + 1], p3 = padded[index + 2];
      const t0 = 0;
      const t1 = t0 + Math.max(1e-6, Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) ** 0.5;
      const t2 = t1 + Math.max(1e-6, Math.hypot(p2[0] - p1[0], p2[1] - p1[1])) ** 0.5;
      const t3 = t2 + Math.max(1e-6, Math.hypot(p3[0] - p2[0], p3[1] - p2[1])) ** 0.5;
      for (let step = 0; step < steps; step += 1) {
        const t = t1 + ((t2 - t1) * step) / steps;
        const a1 = lerpPoint(p0, p1, (t - t0) / (t1 - t0));
        const a2 = lerpPoint(p1, p2, (t - t1) / (t2 - t1));
        const a3 = lerpPoint(p2, p3, (t - t2) / (t3 - t2));
        const b1 = lerpPoint(a1, a2, (t - t0) / (t2 - t0));
        const b2 = lerpPoint(a2, a3, (t - t1) / (t3 - t1));
        samples.push(lerpPoint(b1, b2, (t - t1) / (t2 - t1)));
      }
    }
    samples.push(points[points.length - 1]);
    return samples;
  }

  function runningWindow(values, radius, reducer) {
    return values.map((_, index) => reducer(values.slice(Math.max(0, index - radius), Math.min(values.length, index + radius + 1))));
  }

  const windowMax = list => list.reduce((best, value) => Math.max(best, value), -Infinity);
  const windowMean = list => list.reduce((sum, value) => sum + value, 0) / list.length;

  function buildTailGeometry(params, w, h, inside) {
    const size = Math.max(1, Math.min(w, h));
    const control = [[w / 2, h / 2], ...params.bends.map(bend => [bend.x * w, bend.y * h]), [params.tip.x * w, params.tip.y * h]];
    const axis = catmullRom(control, AXIS_STEPS);
    const count = axis.length;
    const lengths = [0];
    for (let index = 1; index < count; index += 1) lengths.push(lengths[index - 1] + pointDistance(axis[index], axis[index - 1]));
    const total = lengths[count - 1];
    const start = axis.findIndex(point => inside(point[0], point[1]));
    if (start < 0) return null;
    let exitIndex = -1;
    for (let index = start + 1; index < count; index += 1) {
      if (inside(axis[index - 1][0], axis[index - 1][1]) && !inside(axis[index][0], axis[index][1])) { exitIndex = index; break; }
    }
    if (exitIndex < 0) return null;
    const exit = bisectToContour(axis[exitIndex - 1], axis[exitIndex], inside, 40);
    const exitLength = lengths[exitIndex - 1] + pointDistance(exit, axis[exitIndex - 1]);

    const widths = [], thetas = [];
    for (let index = 0; index < count; index += 1) {
      const before = axis[Math.max(0, index - 1)], after = axis[Math.min(count - 1, index + 1)];
      thetas.push(Math.atan2(after[1] - before[1], after[0] - before[0]));
      const u = Math.min(1, Math.max(0, (lengths[index] - exitLength) / Math.max(1e-6, total - exitLength)));
      widths.push(params.tipW + (params.baseW - params.tipW) * (1 - u) ** params.taper);
    }

    const curvature = [];
    for (let index = 0; index < count; index += 1) {
      const low = Math.max(0, index - 1), high = Math.min(count - 1, index + 1);
      const turn = wrapAngle(thetas[high] - thetas[low]);
      const span = lengths[high] - lengths[low];
      curvature.push(span > 1e-9 ? turn / span : 0);
    }

    const delta = [];
    for (let index = 0; index < count; index += 1) {
      const bend = Math.abs(curvature[index]), half = widths[index] / 2;
      delta.push(bend > 1e-6 ? Math.max(0, half - 0.9 / bend) : 0);
    }
    const runningMax = runningWindow(delta, 3, windowMax);
    const runningMean = runningWindow(runningMax, 3, windowMean);
    const smooth = delta.map((value, index) => Math.max(value, Math.min(runningMax[index], runningMean[index])));

    const left = [], right = [], normals = [];
    for (let index = 0; index < count; index += 1) {
      const normal = [-Math.sin(thetas[index]), Math.cos(thetas[index])];
      const half = widths[index] / 2;
      const leftOffset = curvature[index] > 0 ? half - smooth[index] : half;
      const rightOffset = curvature[index] > 0 ? half : half - smooth[index];
      left.push([axis[index][0] + normal[0] * leftOffset, axis[index][1] + normal[1] * leftOffset]);
      right.push([axis[index][0] - normal[0] * rightOffset, axis[index][1] - normal[1] * rightOffset]);
      normals.push(normal);
    }

    const polygons = [];
    if (params.style !== "dots") {
      for (let index = start; index < count - 1; index += 1) polygons.push([left[index], left[index + 1], right[index + 1], right[index]]);
    }

    const anchor = inside(w / 2, h / 2) ? [w / 2, h / 2] : axis[exitIndex - 1];
    const exitNormal = normals[exitIndex];
    const radius = params.fillet;

    const project = (point, origin) => {
      const dx = point[0] - origin[0], dy = point[1] - origin[1];
      const distance = Math.hypot(dx, dy) || 1;
      const ux = dx / distance, uy = dy / distance;
      let innerPoint, outerPoint;
      if (inside(point[0], point[1])) {
        innerPoint = point;
        outerPoint = null;
        let step = 2;
        for (let attempt = 0; attempt < 80; attempt += 1) {
          const candidate = [innerPoint[0] + ux * step, innerPoint[1] + uy * step];
          if (!inside(candidate[0], candidate[1])) { outerPoint = candidate; break; }
          innerPoint = candidate;
          step *= 1.5;
        }
        if (!outerPoint) return point;
      } else {
        outerPoint = point;
        innerPoint = origin;
      }
      return bisectToContour(innerPoint, outerPoint, inside, 40);
    };

    const crossings = (cx, cy, eps = 1.5, samples = 64) => {
      const found = [];
      let previous = inside(cx + eps, cy);
      for (let step = 1; step <= samples; step += 1) {
        const angle = (2 * Math.PI * step) / samples;
        const current = inside(cx + eps * Math.cos(angle), cy + eps * Math.sin(angle));
        if (current !== previous) {
          let low = (2 * Math.PI * (step - 1)) / samples, high = angle;
          for (let iteration = 0; iteration < 30; iteration += 1) {
            const middle = (low + high) / 2;
            if (inside(cx + eps * Math.cos(middle), cy + eps * Math.sin(middle)) === previous) low = middle; else high = middle;
          }
          const middle = (low + high) / 2;
          found.push([cx + eps * Math.cos(middle), cy + eps * Math.sin(middle)]);
        }
        previous = current;
      }
      return found;
    };

    const contourTangent = point => {
      const found = crossings(point[0], point[1]);
      if (found.length < 2) return null;
      const dx = found[found.length - 1][0] - found[0][0], dy = found[found.length - 1][1] - found[0][1];
      const length = Math.hypot(dx, dy) || 1;
      return [dx / length, dy / length];
    };

    const filletPatch = (edge, sign) => {
      let crossingIndex = -1;
      for (let index = start + 1; index < edge.length; index += 1) {
        if (inside(edge[index - 1][0], edge[index - 1][1]) && !inside(edge[index][0], edge[index][1])) { crossingIndex = index; break; }
      }
      if (crossingIndex < 0) return null;
      const junction = bisectToContour(edge[crossingIndex - 1], edge[crossingIndex], inside, 40);
      let far = junction;
      for (let index = crossingIndex; index < edge.length; index += 1) {
        if (pointDistance(edge[index], junction) >= 6) { far = edge[index]; break; }
      }
      let ex = far[0] - junction[0], ey = far[1] - junction[1];
      const edgeLength = Math.hypot(ex, ey);
      if (edgeLength < 1e-6) return null;
      ex /= edgeLength;
      ey /= edgeLength;
      let tangent = contourTangent(junction);
      if (!tangent) return null;
      if (tangent[0] * exitNormal[0] * sign + tangent[1] * exitNormal[1] * sign < 0) tangent = [-tangent[0], -tangent[1]];
      const alpha = Math.acos(Math.max(-1, Math.min(1, tangent[0] * ex + tangent[1] * ey)));
      if (alpha > Math.PI - 0.06 || alpha < 0.06) return null;
      let distance = radius / Math.tan(alpha / 2);
      let remaining = pointDistance(edge[crossingIndex], junction);
      for (let index = crossingIndex + 1; index < edge.length; index += 1) remaining += pointDistance(edge[index], edge[index - 1]);
      distance = Math.min(distance, 0.6 * remaining, 2.5 * params.baseW);
      const effectiveRadius = distance * Math.tan(alpha / 2);
      let bx = tangent[0] + ex, by = tangent[1] + ey;
      const bisectorLength = Math.hypot(bx, by) || 1;
      bx /= bisectorLength;
      by /= bisectorLength;
      const centre = [junction[0] + (bx * effectiveRadius) / Math.sin(alpha / 2), junction[1] + (by * effectiveRadius) / Math.sin(alpha / 2)];
      const contourPoints = [];
      let cursor = junction;
      for (let step = 0; step < 8; step += 1) {
        const projected = project([cursor[0] + (tangent[0] * distance) / 8, cursor[1] + (tangent[1] * distance) / 8], anchor);
        const nextTangent = contourTangent(projected);
        if (nextTangent) tangent = nextTangent[0] * tangent[0] + nextTangent[1] * tangent[1] < 0 ? [-nextTangent[0], -nextTangent[1]] : nextTangent;
        cursor = projected;
        contourPoints.push(projected);
      }
      const edgePoints = [];
      let travelled = 0, previousPoint = junction, reached = false;
      for (let index = crossingIndex; index < edge.length; index += 1) {
        const segment = pointDistance(edge[index], previousPoint);
        if (travelled + segment >= distance) {
          const ratio = segment > 0 ? (distance - travelled) / segment : 0;
          edgePoints.push([previousPoint[0] + (edge[index][0] - previousPoint[0]) * ratio, previousPoint[1] + (edge[index][1] - previousPoint[1]) * ratio]);
          reached = true;
          break;
        }
        edgePoints.push(edge[index]);
        travelled += segment;
        previousPoint = edge[index];
      }
      if (!reached || !edgePoints.length) return null;
      const first = contourPoints[contourPoints.length - 1], second = edgePoints[edgePoints.length - 1];
      const angle1 = Math.atan2(first[1] - centre[1], first[0] - centre[0]);
      const angle2 = Math.atan2(second[1] - centre[1], second[0] - centre[0]);
      const turn = wrapAngle(angle2 - angle1);
      const radius1 = pointDistance(first, centre), radius2 = pointDistance(second, centre);
      const arc = [];
      for (let step = 0; step < 13; step += 1) {
        const t = step / 12;
        const angle = angle1 + turn * t;
        const r = radius1 + (radius2 - radius1) * t;
        arc.push([centre[0] + r * Math.cos(angle), centre[1] + r * Math.sin(angle)]);
      }
      return [junction, ...contourPoints, ...arc.slice(1), ...edgePoints.slice(0, -1).reverse()];
    };

    if (radius >= 0.5 && params.style !== "dots") {
      const leftPatch = filletPatch(left, 1);
      if (leftPatch) polygons.push(leftPatch);
      const rightPatch = filletPatch(right, -1);
      if (rightPatch) polygons.push(rightPatch);
    }

    const circles = [];
    if (params.style === "dots") {
      for (const [fraction, ratio] of [[0.43, 0.072], [0.88, 0.038]]) {
        const target = exitLength + fraction * (total - exitLength);
        let index = 0;
        for (let candidate = 0; candidate < count; candidate += 1) if (lengths[candidate] <= target) index = candidate;
        index = Math.min(index, count - 2);
        const segment = lengths[index + 1] - lengths[index];
        const point = lerpPoint(axis[index], axis[index + 1], segment > 0 ? (target - lengths[index]) / segment : 0);
        circles.push([point[0], point[1], ratio * size]);
      }
    }

    return { polygons, circles, axis, exit };
  }

  function buildTail(tail, w, h, inside) {
    const width = toNumber(w, null), height = toNumber(h, null);
    if (width === null || height === null || width <= 0 || height <= 0) return EMPTY_RESULT();
    if (typeof inside !== "function") return EMPTY_RESULT();
    const params = normalizeTail(tail, width, height);
    if (!params) return EMPTY_RESULT();
    try {
      return buildTailGeometry(params, width, height, inside) || EMPTY_RESULT();
    } catch {
      return EMPTY_RESULT();
    }
  }
```

и заменить эту строку на:

```js
  return Object.freeze({ DEFAULT_TAIL, normalizeTail, buildTail, tailsFromLegacyFields, defaultTipForSide, presetSideForTip });
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run:

```bash
node --check web/project/bubble-tail-core.js
node tests/bubble_tail_core_test.cjs
```

Expected: PASS — `bubble_tail_core_test: OK`.

- [ ] **Step 5: Коммит**

```bash
git add -- web/project/bubble-tail-core.js tests/bubble_tail_core_test.cjs
git diff --cached --name-status
git commit -m "Add bubble tail ribbon geometry to the core" -- web/project/bubble-tail-core.js tests/bubble_tail_core_test.cjs
```

### Task 3: Python-зеркало ядра, эталон геометрии и предикат «внутри корпуса»

**Files:**
- Create: `speech_bubble_forge/bubble_tail.py`
- Create: `tests/bubble_tail_geometry.json`
- Create: `tests/test_bubble_tail_renderer.py`
- Modify: `speech_bubble_forge/renderer.py` — добавить предикаты корпуса после `_draw_bubble_body`; в `_draw_bubble_body` заменить только цикл сэмплирования пути вызовом `_sample_path_points` — остальное тело функции не меняется
- Modify: `tests/bubble_tail_core_test.cjs` — добавить сверку с эталоном и режим `--write`

**Interfaces:**
- Consumes: `buildTail` из Task 2; `_fixed_thought_cloud_path_points` и `_cloud_path_points` из `renderer.py`.
- Produces:
  - `bubble_tail.DEFAULT_TAIL`, `bubble_tail.normalize_tail(tail, w, h) -> dict | None` (ключи `tip`, `bends`, `base_w`, `tip_w`, `taper`, `fillet`, `style`), `bubble_tail.build_tail(tail, w, h, inside) -> {"polygons": [...], "circles": [...], "axis": [...], "exit": [x, y] | None}`;
  - `renderer._bubble_body_contains(element, x, y, w, h) -> bool` — логические единицы коробки, без отражений и поворота;
  - `tests/bubble_tail_geometry.json` — массив случаев `{ name, w, h, x, y, stroke_width, body, preset_id, user_modified_path, path_points, tail, flip_x, flip_y, expected, probes }`.

- [ ] **Step 1: Написать падающие тесты и эталон без значений**

Создать `tests/bubble_tail_geometry.json`:

```json
[
  {
    "name": "oval-default",
    "w": 380,
    "h": 245,
    "x": 100,
    "y": 100,
    "stroke_width": 8,
    "body": "oval",
    "preset_id": "base-oval",
    "user_modified_path": false,
    "path_points": null,
    "tail": { "tip": { "x": 0.05, "y": 1.18 }, "bends": [] },
    "flip_x": false,
    "flip_y": false,
    "expected": null,
    "probes": [
      { "name": "axis-mid", "x": 152.1, "y": 356.9, "expect": "fill" },
      { "name": "side-stroke", "x": 165.1, "y": 365.1, "expect": "stroke" },
      { "name": "side-empty", "x": 172.7, "y": 373.0, "expect": "empty" },
      { "name": "fillet0-out", "x": 150.8, "y": 314.7, "expect": "stroke" },
      { "name": "fillet0-in", "x": 158.2, "y": 311.6, "expect": "fill" },
      { "name": "fillet1-out", "x": 223.6, "y": 343.5, "expect": "stroke" },
      { "name": "fillet1-in", "x": 221.5, "y": 335.7, "expect": "fill" }
    ]
  },
  {
    "name": "oval-bent",
    "w": 380,
    "h": 245,
    "x": 100,
    "y": 100,
    "stroke_width": 8,
    "body": "oval",
    "preset_id": "base-oval",
    "user_modified_path": false,
    "path_points": null,
    "tail": { "tip": { "x": 0.98, "y": 1.2 }, "bends": [{ "x": 0.35, "y": 1.12 }, { "x": 0.7, "y": 1.32 }] },
    "flip_x": false,
    "flip_y": false,
    "expected": null,
    "probes": [
      { "name": "axis-mid", "x": 330.8, "y": 419.6, "expect": "fill" },
      { "name": "side-stroke", "x": 327.2, "y": 432.9, "expect": "stroke" },
      { "name": "side-empty", "x": 325.4, "y": 443.8, "expect": "empty" },
      { "name": "fillet0-out", "x": 193.3, "y": 336.0, "expect": "stroke" },
      { "name": "fillet0-in", "x": 200.0, "y": 331.7, "expect": "fill" },
      { "name": "fillet1-out", "x": 272.8, "y": 351.2, "expect": "stroke" },
      { "name": "fillet1-in", "x": 268.7, "y": 344.3, "expect": "fill" }
    ]
  },
  {
    "name": "oval-blunt",
    "w": 380,
    "h": 245,
    "x": 100,
    "y": 100,
    "stroke_width": 8,
    "body": "oval",
    "preset_id": "base-oval",
    "user_modified_path": false,
    "path_points": null,
    "tail": { "tip": { "x": 0.05, "y": 1.18 }, "bends": [], "tip_width": 0.08, "taper": 1.0, "fillet": 0 },
    "flip_x": false,
    "flip_y": false,
    "expected": null,
    "probes": [
      { "name": "axis-mid", "x": 152.1, "y": 356.9, "expect": "fill" },
      { "name": "side-stroke", "x": 174.2, "y": 374.4, "expect": "stroke" },
      { "name": "side-empty", "x": 181.8, "y": 382.3, "expect": "empty" }
    ]
  },
  {
    "name": "thought-dots",
    "w": 385,
    "h": 270,
    "x": 100,
    "y": 100,
    "stroke_width": 8,
    "body": "path_points",
    "preset_id": "base-thought",
    "user_modified_path": false,
    "path_points": [
      { "x": 0.15, "y": 0.37142857, "in_x": 0.082, "in_y": 0.42285714, "out_x": 0.112, "out_y": 0.3 },
      { "x": 0.225, "y": 0.19285714, "in_x": 0.145, "in_y": 0.20714286, "out_x": 0.27, "out_y": 0.13142857 },
      { "x": 0.39, "y": 0.18, "in_x": 0.34, "in_y": 0.12285714, "out_x": 0.43, "out_y": 0.08285714 },
      { "x": 0.585, "y": 0.16, "in_x": 0.525, "in_y": 0.06, "out_x": 0.64, "out_y": 0.1 },
      { "x": 0.77, "y": 0.2, "in_x": 0.735, "in_y": 0.10857143, "out_x": 0.85, "out_y": 0.17142857 },
      { "x": 0.855, "y": 0.35714286, "in_x": 0.9, "in_y": 0.26, "out_x": 0.93, "out_y": 0.40285714 },
      { "x": 0.865, "y": 0.54571429, "in_x": 0.936, "in_y": 0.50714286, "out_x": 0.92, "out_y": 0.63142857 },
      { "x": 0.785, "y": 0.70428571, "in_x": 0.87, "in_y": 0.73571429, "out_x": 0.765, "out_y": 0.8 },
      { "x": 0.615, "y": 0.77142857, "in_x": 0.68, "in_y": 0.83285714, "out_x": 0.565, "out_y": 0.86714286 },
      { "x": 0.43, "y": 0.79285714, "in_x": 0.475, "in_y": 0.87428571, "out_x": 0.365, "out_y": 0.84857143 },
      { "x": 0.285, "y": 0.70714286, "in_x": 0.28, "in_y": 0.8, "out_x": 0.205, "out_y": 0.73714286 },
      { "x": 0.157, "y": 0.57428571, "in_x": 0.13, "in_y": 0.66, "out_x": 0.083, "out_y": 0.53142857 }
    ],
    "tail": { "tip": { "x": 0.05, "y": 1.18 }, "bends": [], "style": "dots" },
    "flip_x": false,
    "flip_y": false,
    "expected": null,
    "probes": [
      { "name": "dot0", "x": 176.3, "y": 358.2, "expect": "fill" },
      { "name": "dot1", "x": 131.3, "y": 405.9, "expect": "fill" },
      { "name": "beyond-dots", "x": 110.5, "y": 427.9, "expect": "empty" },
      { "name": "between-dots", "x": 150.8, "y": 385.1, "expect": "empty" }
    ]
  },
  {
    "name": "oval-flipped",
    "w": 380,
    "h": 245,
    "x": 100,
    "y": 100,
    "stroke_width": 8,
    "body": "oval",
    "preset_id": "base-oval",
    "user_modified_path": false,
    "path_points": null,
    "tail": { "tip": { "x": 0.05, "y": 1.18 }, "bends": [] },
    "flip_x": true,
    "flip_y": true,
    "expected": null,
    "probes": [
      { "name": "axis-mid", "x": 427.9, "y": 88.1, "expect": "fill" },
      { "name": "side-stroke", "x": 414.9, "y": 79.9, "expect": "stroke" },
      { "name": "side-empty", "x": 407.3, "y": 72.0, "expect": "empty" },
      { "name": "fillet0-out", "x": 429.2, "y": 130.3, "expect": "stroke" },
      { "name": "fillet0-in", "x": 421.8, "y": 133.4, "expect": "fill" },
      { "name": "fillet1-out", "x": 356.4, "y": 101.5, "expect": "stroke" },
      { "name": "fillet1-in", "x": 358.5, "y": 109.3, "expect": "fill" }
    ]
  }
]
```

В `tests/bubble_tail_core_test.cjs` вставить перед строкой `console.log("bubble_tail_core_test: OK");`:

```js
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
```

Создать `tests/test_bubble_tail_renderer.py`:

```python
import json
import sys
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
SPEC = spec_from_file_location(
    "speech_bubble_renderer",
    ROOT / "speech_bubble_forge" / "renderer.py",
)
renderer = module_from_spec(SPEC)
SPEC.loader.exec_module(renderer)

from speech_bubble_forge import bubble_tail

CASES = json.loads((ROOT / "tests" / "bubble_tail_geometry.json").read_text(encoding="utf-8"))
TOLERANCE = 1e-6


def _element(entry):
    element = {
        "type": "bubble",
        "shape": "oval" if entry["body"] == "oval" else "custom",
        "x": entry["x"],
        "y": entry["y"],
        "w": entry["w"],
        "h": entry["h"],
        "rotation": 0,
        "opacity": 1,
        "fill": "#ffffff",
        "stroke": "#111111",
        "stroke_width": entry["stroke_width"],
        "stroke_style": "solid",
        "decoration_style": "none",
        "shadow_enabled": False,
        "preset_id": entry["preset_id"],
        "user_modified_path": entry["user_modified_path"],
        "flip_x": entry["flip_x"],
        "flip_y": entry["flip_y"],
        "visible": True,
    }
    if entry.get("path_points"):
        element["path_points"] = entry["path_points"]
    return element


def _inside(entry):
    element = _element(entry)
    return lambda x, y: renderer._bubble_body_contains(element, x, y, entry["w"], entry["h"])


def _close(value, target):
    return abs(value - target) <= TOLERANCE


def test_python_core_matches_the_reference():
    for entry in CASES:
        expected = entry["expected"]
        assert expected is not None, f"{entry['name']}: эталон не снят"
        result = bubble_tail.build_tail(entry["tail"], entry["w"], entry["h"], _inside(entry))
        assert len(result["polygons"]) == len(expected["polygons"]), entry["name"]
        for polygon, reference in zip(result["polygons"], expected["polygons"]):
            assert len(polygon) == len(reference), entry["name"]
            for point, target in zip(polygon, reference):
                assert len(point) == 2 and len(target) == 2
                assert _close(point[0], target[0]) and _close(point[1], target[1]), entry["name"]
        assert len(result["circles"]) == len(expected["circles"]), entry["name"]
        for circle, reference in zip(result["circles"], expected["circles"]):
            assert len(circle) == 3 and len(reference) == 3
            assert all(_close(part, target) for part, target in zip(circle, reference)), entry["name"]
        assert len(result["axis"]) == len(expected["axis"]), entry["name"]
        for point, target in zip(result["axis"], expected["axis"]):
            assert _close(point[0], target[0]) and _close(point[1], target[1]), entry["name"]
        assert result["exit"] is not None and expected["exit"] is not None, entry["name"]
        assert _close(result["exit"][0], expected["exit"][0]), entry["name"]
        assert _close(result["exit"][1], expected["exit"][1]), entry["name"]


def test_reference_case_shapes():
    by_name = {entry["name"]: entry for entry in CASES}
    assert len(by_name["oval-default"]["expected"]["axis"]) == 25
    assert len(by_name["oval-default"]["expected"]["polygons"]) == 26
    assert len(by_name["oval-bent"]["expected"]["axis"]) == 73
    assert len(by_name["oval-bent"]["expected"]["polygons"]) == 74
    assert len(by_name["oval-blunt"]["expected"]["polygons"]) == 24
    assert by_name["thought-dots"]["expected"]["polygons"] == []
    assert len(by_name["thought-dots"]["expected"]["circles"]) == 2
    assert len(by_name["oval-flipped"]["expected"]["polygons"]) == 26


def test_bubble_tail_module_does_not_import_renderer():
    source = (ROOT / "speech_bubble_forge" / "bubble_tail.py").read_text(encoding="utf-8")
    assert "renderer" not in source


def test_numeric_rule_matches_javascript():
    assert bubble_tail.normalize_tail({"tip": {"x": "0.5", "y": 1.18}}, 100, 100)["tip"] == {"x": 0.5, "y": 1.18}
    assert bubble_tail.normalize_tail({"tip": {"x": "0x10", "y": 1}}, 100, 100) is None
    assert bubble_tail.normalize_tail({"tip": {"x": True, "y": 1}}, 100, 100) is None
    assert bubble_tail.normalize_tail({"tip": {"x": 0.5, "y": 1.18}, "base_width": None}, 100, 100)["base_w"] == 0.28 * 100
    assert bubble_tail.normalize_tail(None, 100, 100) is None
    assert bubble_tail.build_tail({"tip": {"x": 0.5, "y": 0.5}}, 100, 100, lambda x, y: True) == {
        "polygons": [],
        "circles": [],
        "axis": [],
        "exit": None,
    }


def test_huge_integers_do_not_raise():
    huge = json.loads('{"x": 1' + "0" * 400 + "}")
    assert isinstance(huge["x"], int)
    assert bubble_tail._to_number(huge["x"], None) is None
    assert bubble_tail.normalize_tail({"tip": {"x": huge["x"], "y": 1}}, 100, 100) is None
    assert bubble_tail.normalize_tail({"tip": {"x": "1e999", "y": 1}}, 100, 100) is None
    assert bubble_tail.build_tail({"tip": {"x": huge["x"], "y": 1}}, 100, 100, lambda x, y: True) == {
        "polygons": [],
        "circles": [],
        "axis": [],
        "exit": None,
    }
    assert bubble_tail.build_tail({"tip": {"x": 0.5, "y": 1.18}}, 10**400, 100, lambda x, y: True) == {
        "polygons": [],
        "circles": [],
        "axis": [],
        "exit": None,
    }
```

- [ ] **Step 2: Запустить тесты и убедиться, что они падают**

Run:

```bash
node tests/bubble_tail_core_test.cjs
python -m pytest tests/test_bubble_tail_renderer.py -q
```

Expected: Node-тест падает с `эталон не снят`; pytest падает на `ModuleNotFoundError: No module named speech_bubble_forge.bubble_tail`.

- [ ] **Step 3: Создать модуль и предикаты**

Создать `speech_bubble_forge/bubble_tail.py`:

```python
"""Геометрия хвостов речевых баблов: зеркало web/project/bubble-tail-core.js."""

import math
import re

DEFAULT_TAIL = {
    "base_width": 0.28,
    "tip_width": 0,
    "taper": 2.0,
    "fillet": 0.09,
    "style": "pointed",
}
TIP_MIN = -2.0
TIP_MAX = 3.0
MAX_BENDS = 16
AXIS_STEPS = 24
NUMERIC_TEXT = re.compile(r"^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$", re.ASCII)


def _clamp(value, low, high):
    return max(low, min(high, value))


def _to_number(value, fallback):
    if isinstance(value, bool):
        return fallback
    if isinstance(value, (int, float)):
        try:
            number = float(value)
        except OverflowError:
            return fallback
        return number if math.isfinite(number) else fallback
    if isinstance(value, str):
        text = value.strip()
        if text and NUMERIC_TEXT.match(text):
            try:
                number = float(text)
            except ValueError:
                return fallback
            return number if math.isfinite(number) else fallback
    return fallback


def _empty_result():
    return {"polygons": [], "circles": [], "axis": [], "exit": None}


def normalize_tail(tail, w, h):
    if not isinstance(tail, dict):
        return None
    size = max(1.0, min(float(w), float(h)))
    tip = tail.get("tip") if isinstance(tail.get("tip"), dict) else None
    tip_x = _to_number(tip.get("x") if tip else None, None)
    tip_y = _to_number(tip.get("y") if tip else None, None)
    if tip_x is None or tip_y is None:
        return None
    base_ratio = _clamp(_to_number(tail.get("base_width"), DEFAULT_TAIL["base_width"]), 0.02, 1.0)
    tip_ratio = _clamp(_to_number(tail.get("tip_width"), DEFAULT_TAIL["tip_width"]), 0.0, base_ratio)
    bends = []
    source = tail.get("bends") if isinstance(tail.get("bends"), list) else []
    for bend in source:
        if len(bends) >= MAX_BENDS:
            break
        if not isinstance(bend, dict):
            continue
        x = _to_number(bend.get("x"), None)
        y = _to_number(bend.get("y"), None)
        if x is None or y is None:
            continue
        bends.append({"x": _clamp(x, TIP_MIN, TIP_MAX), "y": _clamp(y, TIP_MIN, TIP_MAX)})
    return {
        "tip": {"x": _clamp(tip_x, TIP_MIN, TIP_MAX), "y": _clamp(tip_y, TIP_MIN, TIP_MAX)},
        "bends": bends,
        "base_w": base_ratio * size,
        "tip_w": tip_ratio * size,
        "taper": _clamp(_to_number(tail.get("taper"), DEFAULT_TAIL["taper"]), 0.5, 6.0),
        "fillet": _clamp(_to_number(tail.get("fillet"), DEFAULT_TAIL["fillet"]), 0.0, 0.5) * size,
        "style": "dots" if tail.get("style") == "dots" else "pointed",
    }


def _lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def _distance(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


# Точка на границе между inner (внутри корпуса) и outer (снаружи): iterations делений пополам, возвращается наружная точка.
def _bisect_to_contour(inner, outer, inside, iterations):
    inner_point = inner
    outer_point = outer
    for _ in range(iterations):
        middle = ((inner_point[0] + outer_point[0]) / 2, (inner_point[1] + outer_point[1]) / 2)
        if inside(middle[0], middle[1]):
            inner_point = middle
        else:
            outer_point = middle
    return outer_point


def _wrap_angle(angle):
    value = angle
    while value > math.pi:
        value -= 2 * math.pi
    while value < -math.pi:
        value += 2 * math.pi
    return value


def _catmull_rom(points, steps=AXIS_STEPS):
    first = (2 * points[0][0] - points[1][0], 2 * points[0][1] - points[1][1])
    last = (2 * points[-1][0] - points[-2][0], 2 * points[-1][1] - points[-2][1])
    padded = [first] + list(points) + [last]
    samples = []
    for index in range(1, len(padded) - 2):
        p0, p1, p2, p3 = padded[index - 1], padded[index], padded[index + 1], padded[index + 2]
        t0 = 0.0
        t1 = t0 + max(1e-6, math.hypot(p1[0] - p0[0], p1[1] - p0[1])) ** 0.5
        t2 = t1 + max(1e-6, math.hypot(p2[0] - p1[0], p2[1] - p1[1])) ** 0.5
        t3 = t2 + max(1e-6, math.hypot(p3[0] - p2[0], p3[1] - p2[1])) ** 0.5
        for step in range(steps):
            t = t1 + (t2 - t1) * step / steps
            a1 = _lerp(p0, p1, (t - t0) / (t1 - t0))
            a2 = _lerp(p1, p2, (t - t1) / (t2 - t1))
            a3 = _lerp(p2, p3, (t - t2) / (t3 - t2))
            b1 = _lerp(a1, a2, (t - t0) / (t2 - t0))
            b2 = _lerp(a2, a3, (t - t1) / (t3 - t1))
            samples.append(_lerp(b1, b2, (t - t1) / (t2 - t1)))
    samples.append(points[-1])
    return samples


def _window(values, radius, reducer):
    return [reducer(values[max(0, index - radius):min(len(values), index + radius + 1)]) for index in range(len(values))]


def _build_tail_geometry(params, w, h, inside):
    size = max(1.0, min(w, h))
    control = [(w / 2, h / 2)] + [(bend["x"] * w, bend["y"] * h) for bend in params["bends"]] + [(params["tip"]["x"] * w, params["tip"]["y"] * h)]
    axis = _catmull_rom(control, AXIS_STEPS)
    count = len(axis)
    lengths = [0.0]
    for index in range(1, count):
        lengths.append(lengths[index - 1] + _distance(axis[index], axis[index - 1]))
    total = lengths[count - 1]
    start = next((index for index in range(count) if inside(axis[index][0], axis[index][1])), None)
    if start is None:
        return None
    exit_index = next(
        (index for index in range(start + 1, count)
         if inside(axis[index - 1][0], axis[index - 1][1]) and not inside(axis[index][0], axis[index][1])),
        None,
    )
    if exit_index is None:
        return None
    exit_point = _bisect_to_contour(axis[exit_index - 1], axis[exit_index], inside, 40)
    exit_length = lengths[exit_index - 1] + _distance(exit_point, axis[exit_index - 1])

    widths = []
    thetas = []
    for index in range(count):
        before = axis[max(0, index - 1)]
        after = axis[min(count - 1, index + 1)]
        thetas.append(math.atan2(after[1] - before[1], after[0] - before[0]))
        u = min(1.0, max(0.0, (lengths[index] - exit_length) / max(1e-6, total - exit_length)))
        widths.append(params["tip_w"] + (params["base_w"] - params["tip_w"]) * (1 - u) ** params["taper"])

    curvature = []
    for index in range(count):
        low = max(0, index - 1)
        high = min(count - 1, index + 1)
        turn = _wrap_angle(thetas[high] - thetas[low])
        span = lengths[high] - lengths[low]
        curvature.append(turn / span if span > 1e-9 else 0.0)

    deltas = []
    for index in range(count):
        bend = abs(curvature[index])
        half = widths[index] / 2
        deltas.append(max(0.0, half - 0.9 / bend) if bend > 1e-6 else 0.0)
    running_max = _window(deltas, 3, max)
    running_mean = _window(running_max, 3, lambda values: sum(values) / len(values))
    smooth = [max(deltas[index], min(running_max[index], running_mean[index])) for index in range(count)]

    left = []
    right = []
    normals = []
    for index in range(count):
        normal = (-math.sin(thetas[index]), math.cos(thetas[index]))
        half = widths[index] / 2
        left_offset = half - smooth[index] if curvature[index] > 0 else half
        right_offset = half if curvature[index] > 0 else half - smooth[index]
        left.append((axis[index][0] + normal[0] * left_offset, axis[index][1] + normal[1] * left_offset))
        right.append((axis[index][0] - normal[0] * right_offset, axis[index][1] - normal[1] * right_offset))
        normals.append(normal)

    polygons = []
    if params["style"] != "dots":
        for index in range(start, count - 1):
            polygons.append([left[index], left[index + 1], right[index + 1], right[index]])

    anchor = (w / 2, h / 2) if inside(w / 2, h / 2) else axis[exit_index - 1]
    exit_normal = normals[exit_index]
    radius = params["fillet"]

    def project(point, origin):
        dx = point[0] - origin[0]
        dy = point[1] - origin[1]
        distance = math.hypot(dx, dy) or 1.0
        ux = dx / distance
        uy = dy / distance
        if inside(point[0], point[1]):
            inner_point = point
            outer_point = None
            step = 2.0
            for _ in range(80):
                candidate = (inner_point[0] + ux * step, inner_point[1] + uy * step)
                if not inside(candidate[0], candidate[1]):
                    outer_point = candidate
                    break
                inner_point = candidate
                step *= 1.5
            if outer_point is None:
                return point
        else:
            outer_point = point
            inner_point = origin
        return _bisect_to_contour(inner_point, outer_point, inside, 40)

    def crossings(cx, cy, eps=1.5, samples=64):
        found = []
        previous = inside(cx + eps, cy)
        for step in range(1, samples + 1):
            angle = 2 * math.pi * step / samples
            current = inside(cx + eps * math.cos(angle), cy + eps * math.sin(angle))
            if current != previous:
                low = 2 * math.pi * (step - 1) / samples
                high = angle
                for _ in range(30):
                    middle = (low + high) / 2
                    if inside(cx + eps * math.cos(middle), cy + eps * math.sin(middle)) == previous:
                        low = middle
                    else:
                        high = middle
                middle = (low + high) / 2
                found.append((cx + eps * math.cos(middle), cy + eps * math.sin(middle)))
            previous = current
        return found

    def contour_tangent(point):
        found = crossings(point[0], point[1])
        if len(found) < 2:
            return None
        dx = found[-1][0] - found[0][0]
        dy = found[-1][1] - found[0][1]
        length = math.hypot(dx, dy) or 1.0
        return (dx / length, dy / length)

    def fillet_patch(edge, sign):
        crossing_index = None
        for index in range(start + 1, len(edge)):
            if inside(edge[index - 1][0], edge[index - 1][1]) and not inside(edge[index][0], edge[index][1]):
                crossing_index = index
                break
        if crossing_index is None:
            return None
        junction = _bisect_to_contour(edge[crossing_index - 1], edge[crossing_index], inside, 40)
        far = junction
        for index in range(crossing_index, len(edge)):
            if _distance(edge[index], junction) >= 6.0:
                far = edge[index]
                break
        ex = far[0] - junction[0]
        ey = far[1] - junction[1]
        edge_length = math.hypot(ex, ey)
        if edge_length < 1e-6:
            return None
        ex /= edge_length
        ey /= edge_length
        tangent = contour_tangent(junction)
        if tangent is None:
            return None
        if tangent[0] * exit_normal[0] * sign + tangent[1] * exit_normal[1] * sign < 0:
            tangent = (-tangent[0], -tangent[1])
        alpha = math.acos(max(-1.0, min(1.0, tangent[0] * ex + tangent[1] * ey)))
        if alpha > math.pi - 0.06 or alpha < 0.06:
            return None
        distance = radius / math.tan(alpha / 2)
        remaining = _distance(edge[crossing_index], junction)
        for index in range(crossing_index + 1, len(edge)):
            remaining += _distance(edge[index], edge[index - 1])
        distance = min(distance, 0.6 * remaining, 2.5 * params["base_w"])
        effective_radius = distance * math.tan(alpha / 2)
        bx = tangent[0] + ex
        by = tangent[1] + ey
        bisector_length = math.hypot(bx, by) or 1.0
        bx /= bisector_length
        by /= bisector_length
        centre = (
            junction[0] + bx * effective_radius / math.sin(alpha / 2),
            junction[1] + by * effective_radius / math.sin(alpha / 2),
        )
        contour_points = []
        cursor = junction
        for _ in range(8):
            projected = project((cursor[0] + tangent[0] * distance / 8, cursor[1] + tangent[1] * distance / 8), anchor)
            next_tangent = contour_tangent(projected)
            if next_tangent is not None:
                if next_tangent[0] * tangent[0] + next_tangent[1] * tangent[1] < 0:
                    next_tangent = (-next_tangent[0], -next_tangent[1])
                tangent = next_tangent
            cursor = projected
            contour_points.append(projected)
        edge_points = []
        travelled = 0.0
        previous_point = junction
        reached = False
        for index in range(crossing_index, len(edge)):
            segment = _distance(edge[index], previous_point)
            if travelled + segment >= distance:
                ratio = (distance - travelled) / segment if segment > 0 else 0.0
                edge_points.append((
                    previous_point[0] + (edge[index][0] - previous_point[0]) * ratio,
                    previous_point[1] + (edge[index][1] - previous_point[1]) * ratio,
                ))
                reached = True
                break
            edge_points.append(edge[index])
            travelled += segment
            previous_point = edge[index]
        if not reached or not edge_points:
            return None
        first = contour_points[-1]
        second = edge_points[-1]
        angle1 = math.atan2(first[1] - centre[1], first[0] - centre[0])
        angle2 = math.atan2(second[1] - centre[1], second[0] - centre[0])
        turn = _wrap_angle(angle2 - angle1)
        radius1 = _distance(first, centre)
        radius2 = _distance(second, centre)
        arc = []
        for step in range(13):
            t = step / 12.0
            angle = angle1 + turn * t
            r = radius1 + (radius2 - radius1) * t
            arc.append((centre[0] + r * math.cos(angle), centre[1] + r * math.sin(angle)))
        return [junction] + contour_points + arc[1:] + list(reversed(edge_points[:-1]))

    if radius >= 0.5 and params["style"] != "dots":
        left_patch = fillet_patch(left, 1)
        if left_patch is not None:
            polygons.append(left_patch)
        right_patch = fillet_patch(right, -1)
        if right_patch is not None:
            polygons.append(right_patch)

    circles = []
    if params["style"] == "dots":
        for fraction, ratio in ((0.43, 0.072), (0.88, 0.038)):
            target = exit_length + fraction * (total - exit_length)
            index = 0
            for candidate in range(count):
                if lengths[candidate] <= target:
                    index = candidate
            index = min(index, count - 2)
            segment = lengths[index + 1] - lengths[index]
            point = _lerp(axis[index], axis[index + 1], (target - lengths[index]) / segment if segment > 0 else 0.0)
            circles.append((point[0], point[1], ratio * size))

    return {"polygons": polygons, "circles": circles, "axis": axis, "exit": exit_point}


def build_tail(tail, w, h, inside):
    width = _to_number(w, None)
    height = _to_number(h, None)
    if width is None or height is None or width <= 0 or height <= 0:
        return _empty_result()
    if not callable(inside):
        return _empty_result()
    params = normalize_tail(tail, width, height)
    if params is None:
        return _empty_result()
    try:
        result = _build_tail_geometry(params, width, height, inside)
    except Exception:
        return _empty_result()
    return result if result is not None else _empty_result()
```

В `speech_bubble_forge/renderer.py` вставить сразу после функции `_draw_bubble_body`:

```python
def _sample_path_points(path_points):
    sampled = []
    for index, current in enumerate(path_points):
        following = path_points[(index + 1) % len(path_points)]
        p0 = (float(current.get("x", 0)), float(current.get("y", 0)))
        p1 = (float(current.get("out_x", p0[0])), float(current.get("out_y", p0[1])))
        p3 = (float(following.get("x", 0)), float(following.get("y", 0)))
        p2 = (float(following.get("in_x", p3[0])), float(following.get("in_y", p3[1])))
        for step in range(16):
            t = step / 16.0
            inverse = 1.0 - t
            px = inverse**3 * p0[0] + 3 * inverse**2 * t * p1[0] + 3 * inverse * t**2 * p2[0] + t**3 * p3[0]
            py = inverse**3 * p0[1] + 3 * inverse**2 * t * p1[1] + 3 * inverse * t**2 * p2[1] + t**3 * p3[1]
            sampled.append((px, py))
    return sampled


def _resolved_bubble_path_points(element):
    path_points = element.get("path_points")
    if str(element.get("preset_id") or "") == "base-thought" and element.get("user_modified_path") is not True:
        return _fixed_thought_cloud_path_points()
    if (not isinstance(path_points, list) or len(path_points) < 3) and str(element.get("shape") or "") in ("cloud", "double_cloud"):
        return _cloud_path_points(str(element.get("shape")) == "double_cloud")
    if isinstance(path_points, list) and len(path_points) >= 3:
        return path_points
    return None


def _bubble_body_polygon(element, w, h):
    path_points = _resolved_bubble_path_points(element)
    if not path_points:
        return None
    return [(px * w, py * h) for px, py in _sample_path_points(path_points)]


def _point_in_polygon(polygon, x, y):
    inside = False
    previous = len(polygon) - 1
    for index in range(len(polygon)):
        xi, yi = polygon[index]
        xj, yj = polygon[previous]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        previous = index
    return inside


def _rounded_rect_contains(x, y, w, h, radius):
    r = max(0.0, min(radius, w / 2, h / 2))
    if x < 0 or y < 0 or x > w or y > h:
        return False
    cx = max(r, min(w - r, x))
    cy = max(r, min(h - r, y))
    return math.hypot(x - cx, y - cy) <= r


def _ellipse_contains(x, y, cx, cy, rx, ry):
    if rx <= 0 or ry <= 0:
        return False
    dx = (x - cx) / rx
    dy = (y - cy) / ry
    return dx * dx + dy * dy <= 1.0


def _bubble_body_contains(element, x, y, w, h):
    polygon = _bubble_body_polygon(element, w, h)
    if polygon:
        return _point_in_polygon(polygon, x, y)
    shape = str(element.get("shape") or "oval")
    if shape == "rounded_rect":
        return _rounded_rect_contains(x, y, w, h, min(w, h) * 0.18)
    if shape == "cloud":
        if _rounded_rect_contains(x, y, w, h, min(w, h) * 0.35):
            return True
        for cx, cy, rx, ry in (
            (w * 0.18, h * 0.45, w * 0.24, h * 0.30),
            (w * 0.40, h * 0.28, w * 0.27, h * 0.36),
            (w * 0.66, h * 0.32, w * 0.30, h * 0.38),
            (w * 0.84, h * 0.52, w * 0.22, h * 0.28),
        ):
            if _ellipse_contains(x, y, cx, cy, rx, ry):
                return True
        return False
    if shape == "spike":
        points = []
        count = 24
        for index in range(count * 2):
            angle = -math.pi / 2 + index * math.pi / count
            outer = index % 2 == 0
            rx = w * (0.56 if outer else 0.46)
            ry = h * (0.56 if outer else 0.46)
            points.append((w / 2 + math.cos(angle) * rx, h / 2 + math.sin(angle) * ry))
        return _point_in_polygon(points, x, y)
    return _ellipse_contains(x, y, w / 2, h / 2, w / 2, h / 2)
```

В `speech_bubble_forge/renderer.py` в `_draw_bubble_body` заменить цикл сэмплирования пути вызовом `_sample_path_points`: отражения и смещение остаются на месте, порядок арифметики не меняется.

```python
    if isinstance(path_points, list) and len(path_points) >= 3:
        sampled = []
        for px, py in _sample_path_points(path_points):
            if element.get("flip_x"):
                px = 1.0 - px
            if element.get("flip_y"):
                py = 1.0 - py
            sampled.append((x + px * w, y + py * h))
        draw.polygon(sampled, fill=255)
```

- [ ] **Step 4: Снять эталон и прогнать тесты**

Run:

```bash
node tests/bubble_tail_core_test.cjs --write
node tests/bubble_tail_core_test.cjs
python -m pytest tests/test_bubble_tail_renderer.py -q
```

Expected: `--write` печатает `bubble_tail_geometry.json: обновлён` и заполняет `expected`; затем оба теста проходят. Пересъёмка выполняется только этой командой: обычный запуск ничего не пишет.

- [ ] **Step 5: Коммит**

```bash
git add -- speech_bubble_forge/bubble_tail.py speech_bubble_forge/renderer.py tests/bubble_tail_geometry.json tests/bubble_tail_core_test.cjs tests/test_bubble_tail_renderer.py
git diff --cached --name-status
git commit -m "Add Python tail core mirror and geometry reference" -- speech_bubble_forge/bubble_tail.py speech_bubble_forge/renderer.py tests/bubble_tail_geometry.json tests/bubble_tail_core_test.cjs tests/test_bubble_tail_renderer.py
```

### Task 4: Интеграция в Canvas — модель, панель, ручка, отрисовка, миниатюры

**Files:**
- Modify: `web/project-editor.html` — тег скрипта рядом с `bubble-merge-core.js`
- Modify: `web/project/editor-shell.js` — модель `tails`, панель свойств, ручка, отрисовка, миниатюры
- Create: `tests/bubble_tail_browser_smoke.cjs`
- Modify: `tests/bubble_merge_browser_smoke.cjs` — перенастроить хвостовые проверки

**Interfaces:**
- Consumes: `SpeechBubbleBubbleTailCore` (Task 1–2), эталон `tests/bubble_tail_geometry.json` (Task 3).
- Produces: `bubbleBodyContains(item, w, h, x, y)`, `tailShapes(item, w, h) -> { polygons, circles }`, `polygonWinding(points)`, `tracePolygon(target, points)`, `fillBubbleShape(target, item, w, h)`, `tailPropertyValue(item)`, `applyTailSide(item, side)`. У бабла остаётся только `item.tails`; поля `tail`, `extra_tails`, `tail_style`, `tail_tip_x`, `tail_tip_y`, `tail_side` в редакторе не пишутся.

- [ ] **Step 1: Написать падающий браузерный тест**

Создать `tests/bubble_tail_browser_smoke.cjs`:

```js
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
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node tests/bubble_tail_browser_smoke.cjs`

Expected: FAIL — `page.waitForFunction` не дожидается `BubbleTailCore` (модуль не подключён).

- [ ] **Step 3: Подключить модуль и перевести модель**

1. `web/project-editor.html`. Заменить:

```html
  <script src="./project/bubble-merge-core.js?v=1.2.0"></script>
```

на:

```html
  <script src="./project/bubble-merge-core.js?v=1.2.0"></script>
  <script src="./project/bubble-tail-core.js?v=1.2.0"></script>
```

2. `web/project/editor-shell.js`, шапка файла. Заменить:

```js
    const BubbleMergeCore = globalThis.SpeechBubbleBubbleMergeCore || null;
```

на:

```js
    const BubbleMergeCore = globalThis.SpeechBubbleBubbleMergeCore || null;
    const BubbleTailCore = globalThis.SpeechBubbleBubbleTailCore || null;
```

3. `web/project/editor-shell.js`, `applyDialoguePresetDefaults`. Заменить:

```js
item.tail="none";item.extra_tails=[];item.tail_style="none";
```

на:

```js
item.tails=[];delete item.tail;delete item.extra_tails;delete item.tail_style;delete item.tail_tip_x;delete item.tail_tip_y;delete item.tail_side;
```

4. `web/project/editor-shell.js`, `defaultBubble`. Заменить:

```js
tail:preset.tail||"none",extra_tails:[...(preset.extra_tails||[])],tail_style:preset.tail_style||"pointed",
```

на:

```js
tails:BubbleTailCore?BubbleTailCore.tailsFromLegacyFields(preset):[],
```

5. `web/project/editor-shell.js`, `normalizeLoadedElement`. Заменить:

```js
if(!item.tail_style)item.tail_style="pointed";
```

на:

```js
if(!Array.isArray(item.tails))item.tails=BubbleTailCore?BubbleTailCore.tailsFromLegacyFields(item):[];delete item.tail;delete item.extra_tails;delete item.tail_style;delete item.tail_tip_x;delete item.tail_tip_y;delete item.tail_side;
```

6. `web/project/editor-shell.js`, `applyPresetToItem`. Заменить:

```js
item.tail=preset.tail||"none";item.extra_tails=[...(preset.extra_tails||[])];item.tail_style=preset.tail_style||"pointed";
```

на:

```js
item.tails=BubbleTailCore?BubbleTailCore.tailsFromLegacyFields(preset):[];
```

и в той же функции заменить:

```js
delete item.tail_tip_x;delete item.tail_tip_y;delete item.tail_side;
```

на:

```js
delete item.tail;delete item.extra_tails;delete item.tail_style;delete item.tail_tip_x;delete item.tail_tip_y;delete item.tail_side;
```

- [ ] **Step 4: Перевести ручку, панель, отрисовку и миниатюры**

1. `web/project/editor-shell.js`. Заменить три функции `tailTip`, `tailSide`, `visualTailPoint`:

```js
    function tailTip(item){if(Number.isFinite(Number(item.tail_tip_x))&&Number.isFinite(Number(item.tail_tip_y)))return{x:Number(item.tail_tip_x),y:Number(item.tail_tip_y)};if(item.tail==="left")return{x:-.18,y:.5};if(item.tail==="right")return{x:1.18,y:.5};if(item.tail==="bottom-right")return{x:.95,y:1.18};if(item.tail==="top-left")return{x:.05,y:-.18};if(item.tail==="top-right")return{x:.95,y:-.18};return{x:.05,y:1.18};}
    function tailSide(x,y){const distances={left:Math.abs(x),right:Math.abs(1-x),top:Math.abs(y),bottom:Math.abs(1-y)};return Object.entries(distances).sort((a,b)=>a[1]-b[1])[0][0];}
    function visualTailPoint(item){const tip=tailTip(item),nx=item.flip_x?1-tip.x:tip.x,ny=item.flip_y?1-tip.y:tip.y;return itemPoint(item,item.x+item.w*nx,item.y+item.h*ny);}
```

на:

```js
    function visualTailPoint(item){const tail=Array.isArray(item.tails)?item.tails[0]:null,params=tail&&BubbleTailCore?BubbleTailCore.normalizeTail(tail,item.w,item.h):null;if(!params)return null;const tip=params.tip,nx=item.flip_x?1-tip.x:tip.x,ny=item.flip_y?1-tip.y:tip.y;return itemPoint(item,item.x+item.w*nx,item.y+item.h*ny);}
```

2. `web/project/editor-shell.js`. Заменить три функции `tailGeometry`, `allTailGeometries`, `thoughtTailCircles`:

```js
    function tailGeometry(item,w,h){const tail=item.tail||"none",tip=tailTip(item);if(tail==="none")return null;const center={x:w/2,y:h/2},target={x:w*tip.x,y:h*tip.y},dx=target.x-center.x,dy=target.y-center.y,length=Math.max(1,Math.hypot(dx,dy)),perpendicular={x:-dy/length,y:dx/length},halfWidth=Math.min(w,h)*.14;return[[center.x+perpendicular.x*halfWidth,center.y+perpendicular.y*halfWidth],[center.x-perpendicular.x*halfWidth,center.y-perpendicular.y*halfWidth],[target.x,target.y]];}
    function allTailGeometries(item,w,h){const tails=[];if(item.tail_style==="dots")return tails;const main=tailGeometry(item,w,h);if(main)tails.push(main);for(const tail of item.extra_tails||[]){const extra={...item,tail};delete extra.tail_tip_x;delete extra.tail_tip_y;delete extra.tail_side;const points=tailGeometry(extra,w,h);if(points)tails.push(points);}return tails;}
    function thoughtTailCircles(item,w,h){if((item.tail||"none")==="none")return[];const tip=tailTip(item),side=item.tail_side||tailSide(tip.x,tip.y),base=side==="top"?{x:Math.max(.2,Math.min(.8,tip.x)),y:.08}:side==="left"?{x:.08,y:Math.max(.2,Math.min(.8,tip.y))}:side==="right"?{x:.92,y:Math.max(.2,Math.min(.8,tip.y))}:{x:Math.max(.2,Math.min(.8,tip.x)),y:.92};return[.43,.88].map((t,index)=>({x:w*(base.x+(tip.x-base.x)*t),y:h*(base.y+(tip.y-base.y)*t),r:Math.min(w,h)*[.072,.038][index]}));}
```

на:

```js
    function pointInPolygon(points,x,y){let inside=false;for(let index=0,previous=points.length-1;index<points.length;previous=index++){const current=points[index],other=points[previous];if((current[1]>y)!==(other[1]>y)&&x<(other[0]-current[0])*(y-current[1])/(other[1]-current[1])+current[0])inside=!inside;}return inside;}
    function roundedRectContains(x,y,w,h,radius){const r=Math.max(0,Math.min(radius,w/2,h/2));if(x<0||y<0||x>w||y>h)return false;const cx=Math.max(r,Math.min(w-r,x)),cy=Math.max(r,Math.min(h-r,y));return Math.hypot(x-cx,y-cy)<=r;}
    function ellipseContains(x,y,cx,cy,rx,ry){if(rx<=0||ry<=0)return false;const dx=(x-cx)/rx,dy=(y-cy)/ry;return dx*dx+dy*dy<=1;}
    function spikeBodyPoints(w,h){const points=[];for(let index=0;index<48;index++){const angle=-Math.PI/2+index*Math.PI/24,radius=index%2===0?1:.82;points.push([(w/2)+Math.cos(angle)*w*.56*radius,(h/2)+Math.sin(angle)*h*.56*radius]);}return points;}
    function bubbleBodyContains(item,w,h,x,y){
      if(Array.isArray(item.path_points)&&item.path_points.length>=3)return pointInPolygon(sampleBubblePoints(item,w,h,16).map(point=>[point.x,point.y]),x,y);
      if(item.shape==="rounded_rect")return roundedRectContains(x,y,w,h,Math.min(w,h)*.18);
      if(item.shape==="cloud")return roundedRectContains(x,y,w,h,Math.min(w,h)*.3)||ellipseContains(x,y,w*.2,h*.45,w*.24,h*.3)||ellipseContains(x,y,w*.43,h*.3,w*.28,h*.35)||ellipseContains(x,y,w*.7,h*.35,w*.28,h*.36);
      if(item.shape==="spike")return pointInPolygon(spikeBodyPoints(w,h),x,y);
      return ellipseContains(x,y,w/2,h/2,w/2,h/2);
    }
    function tailShapes(item,w,h){
      const shapes={polygons:[],circles:[]};
      if(!BubbleTailCore||!Array.isArray(item?.tails))return shapes;
      for(const tail of item.tails){const result=BubbleTailCore.buildTail(tail,w,h,(x,y)=>bubbleBodyContains(item,w,h,x,y));shapes.polygons.push(...result.polygons);shapes.circles.push(...result.circles);}
      return shapes;
    }
    function polygonWinding(points){let area=0;for(let index=0;index<points.length;index++){const current=points[index],next=points[(index+1)%points.length];area+=current[0]*next[1]-next[0]*current[1];}return area>=0?1:-1;}
    function tracePolygon(target,points){target.moveTo(points[0][0],points[0][1]);for(let index=1;index<points.length;index++)target.lineTo(points[index][0],points[index][1]);target.closePath();}
    function fillBubbleShape(target,item,w,h){
      const winding=polygonWinding(sampleBubblePoints(item,w,h,16).map(point=>[point.x,point.y])),shapes=tailShapes(item,w,h);
      traceBubbleBody(target,item,w,h);
      for(const polygon of shapes.polygons)tracePolygon(target,polygonWinding(polygon)===winding?polygon:polygon.slice().reverse());
      for(const circle of shapes.circles){target.moveTo(circle[0]+circle[2],circle[1]);target.arc(circle[0],circle[1],circle[2],0,Math.PI*2);}
      target.fill("nonzero");
    }
```

3. `web/project/editor-shell.js`, `bubbleUnionMask`. Заменить строку сборки фигур:

```js
      const shapes=members.map(member=>{const w=Math.max(1,Number(member.w)||1),h=Math.max(1,Number(member.h)||1),tails=allTailGeometries(member,w,h),dots=member.tail_style==="dots"?thoughtTailCircles(member,w,h):[],local=[...sampleBubblePoints(member,w,h,28).map(point=>[point.x,point.y]),...tails.flat(),...dots.flatMap(circle=>[[circle.x-circle.r,circle.y-circle.r],[circle.x+circle.r,circle.y+circle.r]])];return {member,w,h,tails,dots,points:local.map(([lx,ly])=>bubbleLocalToDocument(member,lx,ly,w,h))};});
```

на:

```js
      const shapes=members.map(member=>{const w=Math.max(1,Number(member.w)||1),h=Math.max(1,Number(member.h)||1),tail=tailShapes(member,w,h),local=[...sampleBubblePoints(member,w,h,28).map(point=>[point.x,point.y]),...tail.polygons.flat(),...tail.circles.flatMap(circle=>[[circle[0]-circle[2],circle[1]-circle[2]],[circle[0]+circle[2],circle[1]+circle[2]]])];return {member,w,h,points:local.map(([lx,ly])=>bubbleLocalToDocument(member,lx,ly,w,h))};});
```

и в той же функции заменить заливку хвостов, кружков и корпуса:

```js
for(const points of shape.tails){target.beginPath();target.moveTo(...points[0]);points.slice(1).forEach(point=>target.lineTo(...point));target.closePath();target.fill();}for(const circle of shape.dots){target.beginPath();target.arc(circle.x,circle.y,circle.r,0,Math.PI*2);target.fill();}traceBubbleBody(target,member,w,h);target.fill();target.restore();}
```

на:

```js
fillBubbleShape(target,member,w,h);target.restore();}
```

4. `web/project/editor-shell.js`, `drawShape`. Заменить расчёт хвостов и рамки:

```js
tailSets=allTailGeometries(item,w,h),tailPoints=tailSets.flat(),dotCircles=item.tail_style==="dots"?thoughtTailCircles(item,w,h):[],bodyPoints=sampleBubblePoints(item,w,h,28),xs=[0,w,...bodyPoints.map(point=>point.x),...tailPoints.map(point=>point[0]),...dotCircles.flatMap(circle=>[circle.x-circle.r,circle.x+circle.r])],ys=[0,h,...bodyPoints.map(point=>point.y),...tailPoints.map(point=>point[1]),...dotCircles.flatMap(circle=>[circle.y-circle.r,circle.y+circle.r])],
```

на:

```js
tailShapeSet=tailShapes(item,w,h),tailPoints=tailShapeSet.polygons.flat(),dotCircles=tailShapeSet.circles,bodyPoints=sampleBubblePoints(item,w,h,28),xs=[0,w,...bodyPoints.map(point=>point.x),...tailPoints.map(point=>point[0]),...dotCircles.flatMap(circle=>[circle[0]-circle[2],circle[0]+circle[2]])],ys=[0,h,...bodyPoints.map(point=>point.y),...tailPoints.map(point=>point[1]),...dotCircles.flatMap(circle=>[circle[1]-circle[2],circle[1]+circle[2]])],
```

и заменить заливку маски:

```js
for(const points of tailSets){maskContext.beginPath();maskContext.moveTo(...points[0]);points.slice(1).forEach(point=>maskContext.lineTo(...point));maskContext.closePath();maskContext.fill();}for(const circle of dotCircles){maskContext.beginPath();maskContext.arc(circle.x,circle.y,circle.r,0,Math.PI*2);maskContext.fill();}traceBubbleBody(maskContext,item,w,h);maskContext.fill();
```

на:

```js
fillBubbleShape(maskContext,item,w,h);
```

5. `web/project/editor-shell.js`, `drawPresetThumbnail`. Заменить сборку элемента:

```js
item={shape:preset.shape,path_points:Array.isArray(preset.path_points)?clonePath(preset.path_points):presetPath(preset.path),tail:preset.tail||"none",extra_tails:[...(preset.extra_tails||[])],tail_style:preset.tail_style||"pointed",stroke_style:preset.stroke_style==="double"?"double":"solid",decoration_style:preset.decoration_style||"none",stroke_width:(preset.stroke_width??1.5)*scale,shape_seed:1,fill:"#fff",stroke:"#111"},tailSets=allTailGeometries(item,w,h),circles=item.tail_style==="dots"?thoughtTailCircles(item,w,h):[];
```

на:

```js
item={shape:preset.shape,path_points:Array.isArray(preset.path_points)?clonePath(preset.path_points):presetPath(preset.path),tails:BubbleTailCore?BubbleTailCore.tailsFromLegacyFields(preset):[],stroke_style:preset.stroke_style==="double"?"double":"solid",decoration_style:preset.decoration_style||"none",stroke_width:(preset.stroke_width??1.5)*scale,shape_seed:1,fill:"#fff",stroke:"#111"};
```

и заменить отрисовку миниатюры:

```js
canvasElement.width=68*scale;canvasElement.height=40*scale;target.save();target.translate(x,y);target.fillStyle="#fff";target.strokeStyle="#111";target.lineWidth=1.6*scale;target.lineJoin="round";traceBubbleBody(target,item,w,h);target.fill();if(item.stroke_style==="double"){target.lineWidth=3.4*scale;target.stroke();target.strokeStyle="#fff";target.lineWidth=1.6*scale;target.stroke();target.strokeStyle="#111";target.lineWidth=.7*scale;target.stroke();}else target.stroke();for(const points of tailSets){target.beginPath();target.moveTo(...points[0]);target.lineTo(...points[2]);target.lineTo(...points[1]);target.fill();target.beginPath();target.moveTo(...points[0]);target.lineTo(...points[2]);target.lineTo(...points[1]);target.stroke();}for(const circle of circles){target.beginPath();target.arc(circle.x,circle.y,circle.r,0,Math.PI*2);target.fill();target.stroke();}drawBubbleDecoration(target,item,w,h);target.restore();}
```

на:

```js
canvasElement.width=68*scale;canvasElement.height=40*scale;const mask=document.createElement("canvas");mask.width=68*scale;mask.height=40*scale;const maskContext=mask.getContext("2d");maskContext.translate(x,y);maskContext.fillStyle="#fff";fillBubbleShape(maskContext,item,w,h);const outlineLayers=item.stroke_style==="double"?[dilatedLayer(mask,1.7*scale,"#111"),dilatedLayer(mask,.8*scale,"#fff"),dilatedLayer(mask,.35*scale,"#111")]:[dilatedLayer(mask,1.6*scale,"#111")];target.save();outlineLayers.forEach(layer=>target.drawImage(layer,0,0));target.drawImage(dilatedLayer(mask,0,"#fff"),0,0);target.translate(x,y);drawBubbleDecoration(target,item,w,h);target.restore();}
```

6. `web/project/editor-shell.js`, `makeUserPresetCard`. Заменить:

```js
drawPresetThumbnail(preview,{shape:shapeData.shape||"custom",path_points:shapeData.path_points||defaultVectorPath("oval"),tail:"none"});
```

на:

```js
drawPresetThumbnail(preview,{shape:shapeData.shape||"custom",path_points:shapeData.path_points||defaultVectorPath("oval"),tails:[]});
```

7. `web/project/editor-shell.js`, `findTailHandle`. Заменить:

```js
    function findTailHandle(item,point){if(item.type!=="bubble"||item.tail==="none")return null;const handle=visualTailPoint(item),radius=28/state.zoom;return Math.hypot(point.x-handle.x,point.y-handle.y)<=radius?handle:null;}
```

на:

```js
    function findTailHandle(item,point){if(item.type!=="bubble"||!Array.isArray(item.tails)||!item.tails.length)return null;const handle=visualTailPoint(item);if(!handle)return null;const radius=28/state.zoom;return Math.hypot(point.x-handle.x,point.y-handle.y)<=radius?handle:null;}
```

8. `web/project/editor-shell.js`, подсветка ручки. Заменить:

```js
      if(items.length===1&&selected&&!selected.locked&&selected.type==="bubble"&&selected.tail!=="none"&&!state.vectorEditId){const tip=visualTailPoint(selected);ctx.save();ctx.beginPath();ctx.arc(tip.x,tip.y,10/state.zoom,0,Math.PI*2);ctx.fillStyle="#ffd34d";ctx.fill();ctx.strokeStyle="#332600";ctx.lineWidth=2/state.zoom;ctx.stroke();ctx.restore();}
```

на:

```js
      if(items.length===1&&selected&&!selected.locked&&selected.type==="bubble"&&Array.isArray(selected.tails)&&selected.tails.length&&!state.vectorEditId){const tip=visualTailPoint(selected);if(tip){ctx.save();ctx.beginPath();ctx.arc(tip.x,tip.y,10/state.zoom,0,Math.PI*2);ctx.fillStyle="#ffd34d";ctx.fill();ctx.strokeStyle="#332600";ctx.lineWidth=2/state.zoom;ctx.stroke();ctx.restore();}}
```

9. `web/project/editor-shell.js`, перетаскивание кончика. Заменить:

```js
      else if(d.mode==="tail"){const local=visualToLocal(d.item,p);d.item.tail_tip_x=Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000));d.item.tail_tip_y=Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000));d.item.tail_side=tailSide(d.item.tail_tip_x,d.item.tail_tip_y);}
```

на:

```js
      else if(d.mode==="tail"){const local=visualToLocal(d.item,p),tail=Array.isArray(d.item.tails)?d.item.tails[0]:null;if(tail){tail.tip={x:Math.max(-2,Math.min(3,Math.round(local.x*1000)/1000)),y:Math.max(-2,Math.min(3,Math.round(local.y*1000)/1000))};}}
```

10. `web/project/editor-shell.js`, перед `syncProperties` добавить:

```js
    function tailPropertyValue(item){const tails=Array.isArray(item?.tails)?item.tails:[];if(!tails.length||!BubbleTailCore)return "none";return BubbleTailCore.presetSideForTip(tails[0].tip);}
```

и в цикле `panel.querySelectorAll("[data-key]")` заменить:

```js
value=bulkValues?bulkValues[0]:(key==="sfx_scale"&&item.type==="sfx"?sfxScalePercent(item):values?.[key]);
```

на:

```js
value=bulkValues?bulkValues[0]:(key==="sfx_scale"&&item.type==="sfx"?sfxScalePercent(item):key==="tail"?tailPropertyValue(item):values?.[key]);
```

11. `web/project/editor-shell.js`, перед `applyPropertyControl` добавить:

```js
    function applyTailSide(item,side){if(!BubbleTailCore)return;if(side==="none"){item.tails=[];return;}const tip=BubbleTailCore.defaultTipForSide(side),preset=PRESET_BY_ID.get(item.preset_id),style=preset?.tail_style==="dots"?"dots":"pointed",tails=Array.isArray(item.tails)?item.tails:[];if(tails.length){tails[0]={...tails[0],tip};item.tails=tails;return;}item.tails=[{tip,bends:[],base_width:BubbleTailCore.DEFAULT_TAIL.base_width,tip_width:BubbleTailCore.DEFAULT_TAIL.tip_width,taper:BubbleTailCore.DEFAULT_TAIL.taper,fillet:BubbleTailCore.DEFAULT_TAIL.fillet,style}];}
```

и в `applyPropertyControl` заменить:

```js
if(key==="preset_id")applyPresetToItem(item,input.value);
```

на:

```js
if(key==="preset_id")applyPresetToItem(item,input.value);else if(key==="tail"&&item.type==="bubble")applyTailSide(item,input.value);
```

- [ ] **Step 5: Перенастроить старый смоук**

В `tests/bubble_merge_browser_smoke.cjs`:

1. Во всём файле заменить все вхождения `.tail = "none";` на `.tails = [];` — после перехода модели старые поля хвост не отключают.

2. В функции `tailsAndDots` заменить:

```js
    const parent = makeBubble({ x: 100, y: 100, w: 380, h: 245, fill: "#ff0000" });
    const child = makeBubble({ x: 300, y: 140, w: 380, h: 245, fill: "#00ff00", tail: "bottom-right" });
```

на:

```js
    const parent = makeBubble({ x: 100, y: 100, w: 380, h: 245, fill: "#ff0000", tails: [] });
    const child = makeBubble({ x: 300, y: 140, w: 380, h: 245, fill: "#00ff00", tails: [{ tip: { x: 0.95, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "pointed" }] });
```

3. В той же функции заменить:

```js
    const tip = tailTip(child);
    const tipX = Math.round(child.x + tip.x * child.w);
    const tipY = Math.round(child.y + tip.y * child.h);
    // A point on the tail axis, close to the tip but covered by the fill.
    const axisX = Math.round(child.x + tip.x * child.w * 0.8 + (child.w / 2) * 0.2);
    const axisY = Math.round(child.y + tip.y * child.h * 0.8 + (child.h / 2) * 0.2);
```

на:

```js
    const tip = visualTailPoint(child);
    const tipX = Math.round(tip.x);
    const tipY = Math.round(tip.y);
    const quads = tailShapes(child, child.w, child.h).polygons.filter(polygon => polygon.length === 4);
    if (quads.length !== 24) throw new Error(`tail quads: expected 24, got ${quads.length}`);
    // Последний четырёхугольник с дальней кромкой не уже 8 px лежит уже за корпусом:
    // средний четырёхугольник находится внутри тела и ничего не проверяет.
    const probe = quads.filter(quad => Math.hypot(quad[1][0] - quad[2][0], quad[1][1] - quad[2][1]) >= 8).pop();
    const axisX = Math.round(child.x + (probe[0][0] + probe[2][0]) / 2);
    const axisY = Math.round(child.y + (probe[0][1] + probe[2][1]) / 2);
```

4. В той же функции заменить:

```js
    const dotted = makeBubble({ x: 300, y: 140, w: 380, h: 245, fill: "#00ff00", tail: "bottom-right", tail_style: "dots" });
```

на:

```js
    const dotted = makeBubble({ x: 300, y: 140, w: 380, h: 245, fill: "#00ff00", tails: [{ tip: { x: 0.95, y: 1.18 }, bends: [], base_width: 0.28, tip_width: 0, taper: 2, fillet: 0.09, style: "dots" }] });
```

5. В той же функции заменить:

```js
    const dots = thoughtTailCircles(dotted, dotted.w, dotted.h)
      .map(circle => pixel(Math.round(dotted.x + circle.x), Math.round(dotted.y + circle.y)));
```

на:

```js
    const dots = tailShapes(dotted, dotted.w, dotted.h).circles
      .map(circle => pixel(Math.round(dotted.x + circle[0]), Math.round(dotted.y + circle[1])));
```

Утверждения этого смоука не меняются: хвост и кружки по-прежнему входят в объединённую маску и берут заливку родителя.

- [ ] **Step 6: Запустить оба смоука**

Run:

```bash
node --check web/project/editor-shell.js
node tests/bubble_tail_browser_smoke.cjs
node tests/bubble_merge_browser_smoke.cjs
```

Expected: PASS — `bubble_tail_browser_smoke: OK` и `bubble_merge_browser_smoke: OK`, без `SKIP`.

- [ ] **Step 7: Коммит**

```bash
git add -- web/project-editor.html web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs tests/bubble_merge_browser_smoke.cjs
git diff --cached --name-status
git commit -m "Render bubble tails from the ribbon core in the canvas editor" -- web/project-editor.html web/project/editor-shell.js tests/bubble_tail_browser_smoke.cjs tests/bubble_merge_browser_smoke.cjs
```

**Поправка после финального обзора (решение человека).**

- `tailShapes(item, w, h)` строит многоугольник корпуса один раз на вызов и передаёт в `buildTail` замыкание по нему; `bubbleBodyContains` сохраняет подпись и поведение для остальных вызовов. Геометрия не меняется: тот же сэмплированный многоугольник, тот же порядок обхода, те же пиксели.
- Один результат `tailShapes` на фигуру за кадр: `drawShape` передаёт уже посчитанный `tailShapeSet` в `fillBubbleShape`, а `bubbleUnionMask` — результат, посчитанный для участника; `fillBubbleShape` получает фигуры параметром.
- Если `BubbleTailCore` недоступен, `normalizeLoadedElement`, `applyDialoguePresetDefaults` и `applyPresetToItem` не мигрируют и не удаляют старые поля хвоста (`tail`, `extra_tails`, `tail_style`, `tail_tip_x`, `tail_tip_y`, `tail_side`). При доступном ядре поведение прежнее: у бабла остаётся только `tails`.
- Тесты: по одному случаю с двумя хвостами в `tests/bubble_tail_browser_smoke.cjs` и `tests/test_bubble_tail_renderer.py`; сквозной смоук выпадающего списка стороны (`data-key="tail"`) — создание хвоста и очистка через `none`; в `tests/test_bubble_tail_renderer.py` убирается пустая строка в конце файла.
- Проверка после правки: `node tests/bubble_tail_browser_smoke.cjs` (28 проб), `python -m pytest tests/test_bubble_tail_renderer.py tests/test_bubble_merge_renderer.py -q`, полный гейт и повторная съёмка четырёх скриншотов из Task 6 — все четыре PNG должны совпасть с описанием в Task 6.

### Task 5: Интеграция в Pillow — `_tail_shapes`, маска и паритет отрисовки

**Files:**
- Modify: `speech_bubble_forge/renderer.py` — импорт `bubble_tail`, новая `_tail_shapes` перед `_bubble_shape_masks`, переписанная `_bubble_shape_masks`
- Modify: `tests/test_bubble_tail_renderer.py` — пробы паритета, швы ленты, старый путь, приоритет `tails`, кружки
- Modify: `tests/test_bubble_merge_renderer.py` — два хвостовых теста переводятся на `tails`

**Interfaces:**
- Consumes: `bubble_tail.build_tail(tail, w, h, inside)` из Task 3; `renderer._bubble_body_contains(element, x, y, w, h)`, `_bubble_body_polygon(element, w, h)`, `_point_in_polygon(polygon, x, y)` из Task 3; старые `_all_tail_point_sets` и `_thought_tail_circles`.
- Produces: `renderer._tail_shapes(element, scale) -> (polygons, circles)`: многоугольники — списки точек `(x, y)` в координатах документа, кружки — кортежи `(x, y, radius)`.

Хвост в `element["tails"]` использует те же поля, что и JS-модель: `tip`, `bends`, `base_width`, `tip_width`, `taper`, `fillet`, `style`. `bubble_tail.normalize_tail` переводит `base_width` и `tip_width` в `base_w` и `tip_w` в логических единицах, поэтому в `build_tail` передаются логические размеры коробки (без `scale`), а перевод в координаты документа делает `_tail_shapes`.

Многоугольники хвоста рисуются обычной заливкой `fill=255`, как и старый треугольник. `outline=255` в том же вызове Pillow 12.3 пропускает: `ImageDraw.polygon` не рисует обводку, когда её цвет равен цвету заливки. Отдельный проход контура увеличивает хвост примерно на пиксель и ломает пробу `fillet1-out` случая `oval-flipped`. Внутренние швы ленты заливка закрывает сама.

- [ ] **Step 1: Написать падающие тесты**

В `tests/test_bubble_tail_renderer.py` заменить:

```python
import json
import sys
from importlib.util import module_from_spec, spec_from_file_location
```

на:

```python
import json
import math
import sys
from importlib.util import module_from_spec, spec_from_file_location
```

В той же функции `_element` заменить:

```python
        "flip_y": entry["flip_y"],
        "visible": True,
    }
```

на:

```python
        "flip_y": entry["flip_y"],
        "visible": True,
        "tails": [entry["tail"]],
    }
```

В конец файла добавить:

```python
def _classify(pixel):
    red, green, blue, alpha = pixel
    if alpha < 40:
        return "empty"
    if red < 80 and green < 80 and blue < 80:
        return "stroke"
    if red > 200 and green > 200 and blue > 200:
        return "fill"
    return "mixed"


def _render(elements, width=800, height=500):
    layout = {"version": 1, "elements": elements}
    overlay, _layout = renderer.render_overlay(width, height, json.dumps(layout), supersample=1)
    return overlay


def _probe_pixel(probe):
    # Как Math.round в браузерном смоуке: .5 округляется вверх, а не банковским правилом.
    return int(math.floor(probe["x"] + 0.5)), int(math.floor(probe["y"] + 0.5))


def _tail_bounds(polygons, circles, margin=2):
    xs = [point[0] for polygon in polygons for point in polygon]
    ys = [point[1] for polygon in polygons for point in polygon]
    for center_x, center_y, radius in circles:
        xs += [center_x - radius, center_x + radius]
        ys += [center_y - radius, center_y + radius]
    return (
        int(math.floor(min(xs))) - margin,
        int(math.floor(min(ys))) - margin,
        int(math.ceil(max(xs))) + margin,
        int(math.ceil(max(ys))) + margin,
    )


def _quads(polygons):
    return [polygon for polygon in polygons if len(polygon) == 4]


def test_pillow_matches_the_canvas_probe_classes():
    assert sum(len(entry["probes"]) for entry in CASES) == 28
    for entry in CASES:
        overlay = _render([_element(entry)])
        for probe in entry["probes"]:
            px, py = _probe_pixel(probe)
            allowed = {"empty"} if probe["expect"] == "empty" else {probe["expect"], "mixed"}
            assert _classify(overlay.getpixel((px, py))) == probe["expect"], f"{entry['name']}: {probe['name']} — центр пробы"
            for dx in range(-2, 3):
                for dy in range(-2, 3):
                    kind = _classify(overlay.getpixel((px + dx, py + dy)))
                    assert kind in allowed, f"{entry['name']}: {probe['name']} — окно 5×5"


def test_union_mask_has_no_hairline_gaps():
    for entry in CASES:
        element = _element(entry)
        polygons, circles = renderer._tail_shapes(element, 1)
        mask, _body_mask = renderer._bubble_shape_masks((800, 500), element, 1)
        pixels = mask.load()
        width, height = mask.size
        left, top, right, bottom = _tail_bounds(polygons, circles)
        hairlines = 0
        for y in range(max(1, top), min(height - 1, bottom)):
            for x in range(max(1, left), min(width - 1, right)):
                if pixels[x, y] == 0 and (
                    (pixels[x - 1, y] == 255 and pixels[x + 1, y] == 255)
                    or (pixels[x, y - 1] == 255 and pixels[x, y + 1] == 255)
                ):
                    hairlines += 1
        assert hairlines == 0, f"{entry['name']}: {hairlines} однопиксельных щелей в области хвоста"


def test_wide_tail_seams_are_closed():
    for entry in CASES:
        element = _element(entry)
        polygons, _circles = renderer._tail_shapes(element, 1)
        quads = _quads(polygons)
        if len(quads) < 2:
            continue
        mask, _body_mask = renderer._bubble_shape_masks((800, 500), element, 1)
        pixels = mask.load()
        for index in range(len(quads) - 1):
            first, second = quads[index], quads[index + 1]
            start, end = first[1], first[2]
            if math.hypot(end[0] - start[0], end[1] - start[1]) < 8:
                continue  # у острого кончика лента уже пикселя
            assert (second[0], second[3]) == (start, end), f"{entry['name']}: кромка {index} не совпадает с соседом"
            for step in range(40, 361):
                ratio = step / 400.0
                x = int(round(start[0] + (end[0] - start[0]) * ratio))
                y = int(round(start[1] + (end[1] - start[1]) * ratio))
                assert pixels[x, y] == 255, f"{entry['name']}: щель на поперечной кромке {index}"


def test_legacy_tail_fields_still_render_the_triangle():
    element = {
        "type": "bubble",
        "shape": "oval",
        "x": 100,
        "y": 100,
        "w": 380,
        "h": 245,
        "rotation": 0,
        "opacity": 1,
        "fill": "#ffffff",
        "stroke": "#111111",
        "stroke_width": 5,
        "stroke_style": "solid",
        "visible": True,
        "tail": "bottom-right",
        "tail_style": "pointed",
    }
    polygons, circles = renderer._tail_shapes(element, 1)
    assert circles == []
    assert len(polygons) == 1 and len(polygons[0]) == 3
    base_x = (polygons[0][0][0] + polygons[0][1][0]) / 2
    base_y = (polygons[0][0][1] + polygons[0][1][1]) / 2
    tip_x, tip_y = polygons[0][2]
    probe = (int(round(base_x + (tip_x - base_x) * 0.8)), int(round(base_y + (tip_y - base_y) * 0.8)))
    assert _classify(_render([element]).getpixel(probe)) == "fill"


def test_tails_take_priority_over_legacy_fields():
    element = _element(next(entry for entry in CASES if entry["name"] == "oval-default"))
    element["tail"] = "top-right"
    element["tail_style"] = "pointed"
    element["tail_tip_x"] = 0.95
    element["tail_tip_y"] = -0.18
    polygons, circles = renderer._tail_shapes(element, 1)
    assert circles == []
    assert len(_quads(polygons)) == 24
    ys = [point[1] for polygon in polygons for point in polygon]
    # Кончик новой модели — внизу слева; старый кончик был бы на y ≈ 55.9.
    assert max(ys) > 380
    assert min(ys) > 100


def test_thought_dots_render_from_tails():
    entry = next(case for case in CASES if case["name"] == "thought-dots")
    element = _element(entry)
    element["tail"] = "top-right"
    element["tail_style"] = "pointed"
    polygons, circles = renderer._tail_shapes(element, 1)
    assert polygons == []
    assert len(circles) == 2
    assert abs(circles[0][2] - 0.072 * 270) < 1e-6
    assert abs(circles[1][2] - 0.038 * 270) < 1e-6
    overlay = _render([element])
    for center_x, center_y, _radius in circles:
        assert _classify(overlay.getpixel(_probe_pixel({"x": center_x, "y": center_y}))) == "fill"


def test_ribbon_tail_on_a_path_body():
    entry = next(case for case in CASES if case["name"] == "thought-dots")
    element = _element(entry)
    element["tails"] = [{"tip": {"x": 0.05, "y": 1.18}, "bends": [], "style": "pointed"}]
    polygons, circles = renderer._tail_shapes(element, 1)
    assert circles == []
    assert len(_quads(polygons)) > 1
    lowest = max((point for polygon in polygons for point in polygon), key=lambda point: point[1])
    assert abs(lowest[0] - (entry["x"] + entry["w"] * 0.05)) < 0.5
    assert abs(lowest[1] - (entry["y"] + entry["h"] * 1.18)) < 0.5
```

В `tests/test_bubble_merge_renderer.py` заменить функцию `test_tails_and_thought_dots_join_the_union_mask` целиком на:

```python
def test_tails_and_thought_dots_join_the_union_mask():
    parent = _bubble(100, 100, True, fill="#ff0000")
    child = _bubble(
        300,
        140,
        True,
        fill="#00ff00",
        tails=[{"tip": {"x": 0.95, "y": 1.18}, "bends": [], "base_width": 0.28, "tip_width": 0, "taper": 2, "fillet": 0.09, "style": "pointed"}],
    )
    overlay = _render([parent, child])
    polygons, _circles = renderer._tail_shapes(child, 1)
    quads = [polygon for polygon in polygons if len(polygon) == 4]
    assert len(quads) == 24
    # Последний четырёхугольник с дальней кромкой не уже 8 px лежит уже за корпусом:
    # средний четырёхугольник находится внутри тела и ничего не проверяет.
    wide = [quad for quad in quads if (quad[1][0] - quad[2][0]) ** 2 + (quad[1][1] - quad[2][1]) ** 2 >= 64]
    probe = wide[-1]
    axis_x = int(round((probe[0][0] + probe[2][0]) / 2))
    axis_y = int(round((probe[0][1] + probe[2][1]) / 2))
    tip_x = int(300 + 0.95 * 380)
    tip_y = int(140 + 1.18 * 245)
    # The tail belongs to the merged figure and is filled with the parent colour.
    assert overlay.getpixel((axis_x, axis_y)) == (255, 0, 0, 255)
    # The union outline wraps around the tail tip.
    assert _dark_pixels(overlay, (tip_x - 12, tip_y - 8, tip_x + 6, tip_y + 6)) > 0
    # The colour of the child is never drawn.
    assert _count_pixels(overlay, lambda r, g, b: g > 180 and r < 90 and b < 90) == 0
    # The thought dots belong to the union mask and take the parent colour.
    dotted = _bubble(
        300,
        140,
        True,
        fill="#00ff00",
        tails=[{"tip": {"x": 0.95, "y": 1.18}, "bends": [], "base_width": 0.28, "tip_width": 0, "taper": 2, "fillet": 0.09, "style": "dots"}],
    )
    overlay = _render([parent, dotted])
    _polygons, circles = renderer._tail_shapes(dotted, 1)
    assert len(circles) == 2
    for center_x, center_y, _radius in circles:
        assert overlay.getpixel((int(center_x), int(center_y))) == (255, 0, 0, 255)
```

В том же файле заменить функцию `test_tails_do_not_take_part_in_the_overlap_test` целиком на:

```python
def test_tails_do_not_take_part_in_the_overlap_test():
    parent = _bubble(100, 100, True, fill="#ff0000")
    # The body of the child is far away, but its long tail reaches into the parent body.
    child = _bubble(
        560,
        300,
        True,
        fill="#00ff00",
        tails=[{"tip": {"x": -0.5526, "y": 0.0}, "bends": [], "base_width": 0.28, "tip_width": 0.08, "taper": 1.0, "fillet": 0, "style": "pointed"}],
    )
    assert renderer._bubble_merge_groups([parent, child], 1, "single") == {}
    overlay = _render([parent, child])
    polygons, _circles = renderer._tail_shapes(child, 1)
    quads = [polygon for polygon in polygons if len(polygon) == 4]
    assert len(polygons) == 24 and len(quads) == 24
    wide = [quad for quad in quads if (quad[1][0] - quad[2][0]) ** 2 + (quad[1][1] - quad[2][1]) ** 2 >= 64]
    probe = wide[-1]
    tail_x = int(round((probe[0][0] + probe[2][0]) / 2))
    tail_y = int(round((probe[0][1] + probe[2][1]) / 2))
    # The tail crosses the body of the parent...
    assert overlay.getpixel((tail_x, tail_y))[:3] == (0, 255, 0)
    # ...but the bodies do not intersect, so the child keeps its own outline.
    assert _dark_pixels(overlay, (743, 293, 757, 300)) > 0
```

У тупого кончика (`tip_width: 0.08`) ширина у кончика — 19.6 px, поэтому середина диагонали последнего четырёхугольника лежит внутри заливки. У острого кончика пиксель в самом кончике тоньше пикселя.

- [ ] **Step 2: Запустить тесты и убедиться, что они падают**

Run:

```bash
python -m pytest tests/test_bubble_tail_renderer.py tests/test_bubble_merge_renderer.py -q
```

Expected: FAIL — `AttributeError: module 'speech_bubble_renderer' has no attribute '_tail_shapes'`, а `test_pillow_matches_the_canvas_probe_classes` падает на пробах, потому что хвост из `tails` ещё не нарисован.

- [ ] **Step 3: Подключить ядро к рендереру**

В `speech_bubble_forge/renderer.py` заменить:

```python
from speech_bubble_forge import asset_catalog
from speech_bubble_forge.user_assets import resolve_user_asset_path
```

на:

```python
from speech_bubble_forge import asset_catalog
from speech_bubble_forge import bubble_tail
from speech_bubble_forge.user_assets import resolve_user_asset_path
```

Заменить функцию `_bubble_shape_masks` целиком на:

```python
def _tail_shapes(element, scale):
    """Tail polygons and thought circles in document coordinates.

    A list in element["tails"] uses the tail core; anything else keeps the legacy
    triangle and thought circles for the old editor page.
    """
    tails = element.get("tails")
    if not isinstance(tails, list):
        circles = _thought_tail_circles(element, scale) if str(element.get("tail_style") or "pointed") == "dots" else []
        return _all_tail_point_sets(element, scale), circles
    x = float(element.get("x", 0)) * scale
    y = float(element.get("y", 0)) * scale
    w = max(1.0, float(element.get("w", 1)) * scale)
    h = max(1.0, float(element.get("h", 1)) * scale)
    # The core works in logical box units, so the flips use the unscaled box while
    # the offsets and the sizes are already scaled.
    logical_w = max(1.0, float(element.get("w", 1)))
    logical_h = max(1.0, float(element.get("h", 1)))
    flip_x = bool(element.get("flip_x"))
    flip_y = bool(element.get("flip_y"))
    body_polygon = _bubble_body_polygon(element, logical_w, logical_h)

    def to_document(point):
        px, py = point
        return (
            x + w * (1.0 - px / logical_w if flip_x else px / logical_w),
            y + h * (1.0 - py / logical_h if flip_y else py / logical_h),
        )

    def inside(px, py):
        if body_polygon:
            return _point_in_polygon(body_polygon, px, py)
        return _bubble_body_contains(element, px, py, logical_w, logical_h)

    polygons = []
    circles = []
    for tail in tails:
        result = bubble_tail.build_tail(tail, logical_w, logical_h, inside)
        for polygon in result["polygons"]:
            polygons.append([to_document(point) for point in polygon])
        for center_x, center_y, radius in result["circles"]:
            center = to_document((center_x, center_y))
            circles.append((center[0], center[1], radius * scale))
    return polygons, circles


def _bubble_shape_masks(layer_size, element, scale):
    x = float(element.get("x", 0)) * scale
    y = float(element.get("y", 0)) * scale
    w = max(1.0, float(element.get("w", 1)) * scale)
    h = max(1.0, float(element.get("h", 1)) * scale)
    mask = Image.new("L", layer_size, 0)
    draw = ImageDraw.Draw(mask)
    polygons, circles = _tail_shapes(element, scale)
    for tail_points in polygons:
        draw.polygon(tail_points, fill=255)
    for cx, cy, radius in circles:
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=255)
    body_mask = Image.new("L", layer_size, 0)
    _draw_bubble_body(ImageDraw.Draw(body_mask), element, scale, x, y, w, h)
    return ImageChops.lighter(mask, body_mask), body_mask
```

- [ ] **Step 4: Запустить тесты и убедиться, что они проходят**

Run:

```bash
python -m pytest tests/test_bubble_tail_renderer.py tests/test_bubble_merge_renderer.py -q
```

Expected: PASS — все тесты обоих файлов зелёные.

- [ ] **Step 5: Коммит**

```bash
git add -- speech_bubble_forge/renderer.py tests/test_bubble_tail_renderer.py tests/test_bubble_merge_renderer.py
git diff --cached --name-status
git commit -m "Draw ribbon tails in the Pillow exporter" -- speech_bubble_forge/renderer.py tests/test_bubble_tail_renderer.py tests/test_bubble_merge_renderer.py
```

### Task 6: Уведомление о стороннем коде, полный гейт и визуальная проверка

**Files:**
- Modify: `THIRD-PARTY-NOTICES.md` — раздел `Bubble tails` в конце файла
- Временные файлы вне репозитория: `%TEMP%\sbe-tail-shots\shots.cjs` и четыре PNG в той же папке

**Interfaces:**
- Consumes: результат Task 1–5 и гейт `tools/validate_repo.py`.
- Produces: раздел `Bubble tails` в `THIRD-PARTY-NOTICES.md`; скриншоты редактора для визуальной проверки.

- [ ] **Step 1: Добавить раздел в THIRD-PARTY-NOTICES.md**

Добавить в конец файла:

```markdown
## Bubble tails

The tail geometry ideas — an axis spline through the bubble centre, a base on the body contour with its own width, a taper towards the tip, a fillet where the tail meets the body, and a chain of thought dots — are derived from [comical-js](https://github.com/BloomBooks/comical-js) (`src/arcTail.ts`, `src/tail.ts`, `src/curveTail.ts`, `src/thoughtTail.ts`, `src/lineTail.ts`, `src/bubbleSpec.ts`). No library code is copied: the geometry is written from scratch for this project and mirrored in Python, paper.js is not used, and no new dependency is bundled.

The license for the derived ideas follows.

The MIT License (MIT)

Copyright (c) 2019 SIL International

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- [ ] **Step 2: Прогнать полный гейт**

Run:

```bash
python tools/validate_repo.py --browser
```

Expected: последняя строка — JSON-сводка с `"browser_skipped": 0`; в выводе нет `SKIP`; `node --check`, `pytest`, тесты ядра и все смоуки зелёные.

На этой машине (PowerShell):

```powershell
$env:NODE_PATH = Join-Path $env:TEMP 'sbe-browser\node_modules'
$env:PYTHON = Join-Path $env:TEMP 'sbe-venv\Scripts\python.exe'
& $env:PYTHON tools/validate_repo.py --browser
```

- [ ] **Step 3: Визуальная проверка**

Создать файл `%TEMP%\sbe-tail-shots\shots.cjs` (вне репозитория):

```js
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { chromium } = require("playwright");

const ROOT = process.cwd();
const OUT = path.join(process.env.TEMP || ".", "sbe-tail-shots");
const PROJECT_ID = "project:44444444-4444-4444-8444-444444444444";
const CASES = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "bubble_tail_geometry.json"), "utf8"));
const bent = CASES.find(entry => entry.name === "oval-bent");
const dots = CASES.find(entry => entry.name === "thought-dots");

const save = (name, dataUrl) => {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log(file);
};

(async () => {
  const server = spawn(process.env.PYTHON || "python", ["-u", "tests/serve_browser_test.py"], { cwd: ROOT });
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
    await page.goto(`http://127.0.0.1:${port}/speech-bubble-forge/static/project-editor.html?host=forge-project&projectId=${PROJECT_ID}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof renderCanvas === "function" && typeof defaultBubble === "function" && typeof loadState === "function");
    await page.evaluate(() => {
      window.__capture = () => {
        const sheet = document.createElement("canvas");
        sheet.width = 520;
        sheet.height = 460;
        sheet.getContext("2d").drawImage(canvas, 40, 20, 520, 460, 0, 0, 520, 460);
        return sheet.toDataURL("image/png");
      };
    });

    save("default-tail.png", await page.evaluate(() => {
      state.elements.length = 0;
      const item = defaultBubble("base-oval");
      item.x = 100; item.y = 100; item.w = 380; item.h = 245;
      item.comic_scope = "free"; item.general_comic_scope = "page"; item.merge_overlap = false;
      state.elements.push(item);
      setSelection([]);
      state.backgroundVisible = false;
      renderCanvas();
      return window.__capture();
    }));

    save("bent-tail.png", await page.evaluate(entry => {
      const layout = {
        canvas: { width: 1024, height: 1024 },
        elements: [{
          id: "bent-bubble", type: "bubble", shape: "oval", preset_id: entry.preset_id,
          x: entry.x, y: entry.y, w: entry.w, h: entry.h, rotation: 0, opacity: 1,
          fill: "#ffffff", stroke: "#111111", stroke_width: entry.stroke_width,
          tails: [entry.tail],
        }],
      };
      loadState(JSON.stringify(layout), { strict: true });
      state.backgroundVisible = false;
      renderCanvas();
      return window.__capture();
    }, bent));

    save("thought-dots.png", await page.evaluate(entry => {
      const layout = {
        canvas: { width: 1024, height: 1024 },
        elements: [{
          id: "dots-bubble", type: "bubble", shape: "custom", preset_id: entry.preset_id,
          x: entry.x, y: entry.y, w: entry.w, h: entry.h, rotation: 0, opacity: 1,
          fill: "#ffffff", stroke: "#111111", stroke_width: entry.stroke_width,
          user_modified_path: entry.user_modified_path, path_points: entry.path_points,
          tails: [entry.tail],
        }],
      };
      loadState(JSON.stringify(layout), { strict: true });
      state.backgroundVisible = false;
      renderCanvas();
      return window.__capture();
    }, dots));

    save("preset-thumbnails.png", await page.evaluate(() => {
      const cards = [...document.querySelectorAll("#builtinPresetSection .shape-card")].filter(card => !card.disabled).slice(0, 12);
      const sheet = document.createElement("canvas");
      sheet.width = 4 * 136;
      sheet.height = 3 * 80;
      const target = sheet.getContext("2d");
      target.fillStyle = "#ffffff";
      target.fillRect(0, 0, sheet.width, sheet.height);
      cards.forEach((card, index) => {
        target.drawImage(card.querySelector("canvas"), (index % 4) * 136, Math.floor(index / 4) * 80);
      });
      return sheet.toDataURL("image/png");
    }));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exit(1); });
```

Запустить из корня репозитория:

```powershell
$env:NODE_PATH = Join-Path $env:TEMP 'sbe-browser\node_modules'
$env:PYTHON = Join-Path $env:TEMP 'sbe-venv\Scripts\python.exe'
node "$env:TEMP\sbe-tail-shots\shots.cjs"
```

Expected: скрипт печатает четыре пути к PNG в `%TEMP%\sbe-tail-shots\` и завершается без ошибки.

Открыть каждый PNG и проверить:

1. `default-tail.png` — хвост по умолчанию прикреплён к корпусу без щели, кончик острый, у стыка видно скругление.
2. `bent-tail.png` — лента идёт по изгибам из JSON, внутренний край не заламывается.
3. `thought-dots.png` — два кружка вдоль оси, первый заметно ближе к корпусу, чем был.
4. `preset-thumbnails.png` — у миниатюр пресетов хвосты на месте, пустых карточек нет.

Если картинка не сходится с описанием, вернуться к Task 4 или Task 5 и исправить причину; скриншоты в репозиторий не коммитить.

- [ ] **Step 4: Коммит**

```bash
git add -- THIRD-PARTY-NOTICES.md
git diff --cached --name-status
git commit -m "Document the bubble tail geometry origin" -- THIRD-PARTY-NOTICES.md
```
