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

  const AXIS_STEPS = 24;
  const EMPTY_RESULT = () => ({ polygons: [], circles: [], axis: [], exit: null });

  const lerpPoint = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const pointDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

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
    let inner = axis[exitIndex - 1], outer = axis[exitIndex];
    for (let step = 0; step < 40; step += 1) {
      const middle = [(inner[0] + outer[0]) / 2, (inner[1] + outer[1]) / 2];
      if (inside(middle[0], middle[1])) inner = middle; else outer = middle;
    }
    const exit = outer;
    const exitLength = lengths[exitIndex - 1] + pointDistance(outer, axis[exitIndex - 1]);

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
      for (let step = 0; step < 40; step += 1) {
        const middle = [(outerPoint[0] + innerPoint[0]) / 2, (outerPoint[1] + innerPoint[1]) / 2];
        if (inside(middle[0], middle[1])) innerPoint = middle; else outerPoint = middle;
      }
      return outerPoint;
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
      let innerEdge = edge[crossingIndex - 1], outerEdge = edge[crossingIndex];
      for (let step = 0; step < 40; step += 1) {
        const middle = [(innerEdge[0] + outerEdge[0]) / 2, (innerEdge[1] + outerEdge[1]) / 2];
        if (inside(middle[0], middle[1])) innerEdge = middle; else outerEdge = middle;
      }
      const junction = outerEdge;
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

  return Object.freeze({ DEFAULT_TAIL, normalizeTail, buildTail, tailsFromLegacyFields, defaultTipForSide, presetSideForTip });
});
