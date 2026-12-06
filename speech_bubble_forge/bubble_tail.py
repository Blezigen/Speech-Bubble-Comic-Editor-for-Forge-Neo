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
