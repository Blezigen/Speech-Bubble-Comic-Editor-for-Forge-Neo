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
