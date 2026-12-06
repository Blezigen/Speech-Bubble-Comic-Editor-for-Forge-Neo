import json
import math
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
        "tails": [entry["tail"]],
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


def test_two_tails_on_one_bubble():
    entry = next(case for case in CASES if case["name"] == "oval-default")
    second = {"tip": {"x": 0.95, "y": 1.18}, "bends": [], "style": "pointed"}
    element = _element(entry)
    element["tails"] = [entry["tail"], second]
    polygons, circles = renderer._tail_shapes(element, 1)
    assert circles == []
    single = renderer._tail_shapes(_element(entry), 1)[0]
    assert len(polygons) == 2 * len(single)
    assert len(_quads(polygons)) == 2 * len(_quads(single))
    overlay = _render([element])
    for tail in (entry["tail"], second):
        alone = _element(entry)
        alone["tails"] = [tail]
        quads = _quads(renderer._tail_shapes(alone, 1)[0])
        # The last wide quad lies outside the body, so its middle is inside the ribbon.
        wide = [quad for quad in quads if math.hypot(quad[1][0] - quad[2][0], quad[1][1] - quad[2][1]) >= 8]
        probe = wide[-1]
        px = int(round((probe[0][0] + probe[2][0]) / 2))
        py = int(round((probe[0][1] + probe[2][1]) / 2))
        assert _classify(overlay.getpixel((px, py))) == "fill", f"хвост {tail['tip']} не залит"


def test_auto_curve_flag_does_not_change_the_mask():
    entry = next(case for case in CASES if case["name"] == "oval-bent")
    plain = _element(entry)
    flagged = _element(entry)
    flagged["tails"] = [{**entry["tail"], "auto_curve": True}]
    assert renderer._tail_shapes(plain, 1) == renderer._tail_shapes(flagged, 1)
    assert _render([plain]).tobytes() == _render([flagged]).tobytes()
