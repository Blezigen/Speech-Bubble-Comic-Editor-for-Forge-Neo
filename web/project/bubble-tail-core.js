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
