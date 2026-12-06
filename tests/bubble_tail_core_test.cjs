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
