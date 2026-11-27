#!/usr/bin/env python3
"""Builds index.html, the single file that is the whole map.

    python3 build.py

It reads the page from src/ and the floor plan from data/, then writes
everything into one self-contained index.html. Needs only Python 3.
"""
import base64
import json
import pathlib

ROOT = pathlib.Path(__file__).parent
MAP_WIDTH = 2457   # size of data/floor.webp in pixels; booth coordinates use the same scale
MAP_HEIGHT = 2554


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def load_tags():
    """data/tags.txt holds one company per line:  Name|Field|tag;tag;tag"""
    tags = {}
    for line in read("data/tags.txt").splitlines():
        if not line.strip():
            continue
        name, field, tag_list = line.split("|")
        tags[name] = (field, [tag for tag in tag_list.split(";") if tag])
    return tags


def load_booths():
    booths = json.loads(read("data/booths.json"))
    tags = load_tags()

    names_on_floor = {booth["name"] for booth in booths}
    for name in tags:
        if name not in names_on_floor:
            print("warning: data/tags.txt has a name that is not on the floor plan:", name)

    for booth in booths:
        if booth["name"] in tags:
            booth["field"], booth["tags"] = tags[booth["name"]]
    return booths


def main():
    booths = load_booths()
    data = {
        "width": MAP_WIDTH,
        "height": MAP_HEIGHT,
        "booths": booths,
        "landmarks": json.loads(read("data/landmarks.json")),
    }
    # "<" is escaped so no booth name can close the <script> tag early.
    data_json = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    floor_image = base64.b64encode((ROOT / "data/floor.webp").read_bytes()).decode()

    page = read("src/index.html")
    replacements = {
        "<!-- BUILD:STYLES -->": "<style>\n" + read("src/styles.css") + "</style>",
        "<!-- BUILD:DATA -->": "<script>window.EXPO_DATA = " + data_json + ";</script>",
        "<!-- BUILD:SCRIPT -->": "<script>\n" + read("src/app.js") + "</script>",
        'src="FLOOR_IMAGE"': 'src="data:image/webp;base64,' + floor_image + '"',
    }
    for marker, content in replacements.items():
        if marker not in page:
            raise SystemExit(f"src/index.html is missing the marker {marker}")
        page = page.replace(marker, content)

    (ROOT / "index.html").write_text(page, encoding="utf-8")

    untagged = sorted({b["name"] for b in booths if "field" not in b and b["type"] != "hold"})
    print(f"index.html written: {len(booths)} booths, {len(untagged)} without tags")


if __name__ == "__main__":
    main()
