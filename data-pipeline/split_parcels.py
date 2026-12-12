#!/usr/bin/env python3
"""Split a parcel FeatureCollection into static county GeoJSON files."""

from __future__ import annotations

import argparse
import json
import re
from collections.abc import Iterator
from json import JSONDecodeError, JSONDecoder
from pathlib import Path
from typing import Any, TextIO

from shapely.geometry import shape

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT = PROJECT_ROOT / "data-pipeline" / "output" / "parcels.geojson"
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "web" / "public" / "data" / "parcels"
FEATURES_ARRAY = re.compile(r'"features"\s*:\s*\[')


def iter_features(input_path: Path) -> Iterator[dict[str, Any]]:
    decoder = JSONDecoder()
    buffer = ""
    started = False

    with input_path.open("r", encoding="utf-8") as source:
        while True:
            chunk = source.read(1024 * 1024)
            if chunk:
                buffer += chunk
            elif not buffer:
                break

            if not started:
                match = FEATURES_ARRAY.search(buffer)
                if match is None:
                    if not chunk:
                        raise ValueError(f"{input_path} has no features array.")
                    buffer = buffer[-64:]
                    continue
                buffer = buffer[match.end() :]
                started = True

            while True:
                buffer = buffer.lstrip()
                if buffer.startswith(","):
                    buffer = buffer[1:]
                    continue
                if buffer.startswith("]"):
                    return
                try:
                    feature, end = decoder.raw_decode(buffer)
                except JSONDecodeError:
                    if not chunk:
                        raise ValueError(f"{input_path} has an incomplete feature.")
                    break
                if not isinstance(feature, dict):
                    raise ValueError(f"{input_path} contains a non-object feature.")
                yield feature
                buffer = buffer[end:]


def county_slug(county: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", county.lower()).strip("-")


def split_parcels(input_path: Path, output_dir: Path) -> int:
    output_dir.mkdir(parents=True, exist_ok=True)
    streams: dict[str, TextIO] = {}
    temporary_paths: dict[str, Path] = {}
    entries: dict[str, dict[str, Any]] = {}

    try:
        for feature in iter_features(input_path):
            properties = feature.get("properties")
            geometry = feature.get("geometry")
            if not isinstance(properties, dict) or not isinstance(geometry, dict):
                raise ValueError("Each parcel feature needs properties and geometry.")
            county_value = properties.get("county")
            if not isinstance(county_value, str) or not county_value.strip():
                raise ValueError("Parcel feature is missing a county name.")
            county = county_value.strip()
            slug = county_slug(county)
            if not slug:
                raise ValueError(f"Cannot create a file name for county {county!r}.")

            if slug not in streams:
                temporary_path = output_dir / f"{slug}.geojson.tmp"
                temporary_paths[slug] = temporary_path
                streams[slug] = temporary_path.open(
                    "w", encoding="utf-8", newline=""
                )
                streams[slug].write('{"type":"FeatureCollection","features":[')
                entries[slug] = {
                    "county": county,
                    "file": f"/data/parcels/{slug}.geojson",
                    "bounds": None,
                    "feature_count": 0,
                }
            elif entries[slug]["county"] != county:
                raise ValueError(f"County slug collision for {county!r}.")

            stream = streams[slug]
            entry = entries[slug]
            if entry["feature_count"]:
                stream.write(",")
            json.dump(
                feature,
                stream,
                ensure_ascii=False,
                separators=(",", ":"),
            )
            entry["feature_count"] += 1

            west, south, east, north = shape(geometry).bounds
            bounds = entry["bounds"]
            if bounds is None:
                entry["bounds"] = [west, south, east, north]
            else:
                bounds[0] = min(bounds[0], west)
                bounds[1] = min(bounds[1], south)
                bounds[2] = max(bounds[2], east)
                bounds[3] = max(bounds[3], north)

        if not streams:
            raise ValueError(f"No parcel features were found in {input_path}.")

        for stream in streams.values():
            stream.write("]}\n")
            stream.close()
        streams.clear()

        for slug, temporary_path in temporary_paths.items():
            temporary_path.replace(output_dir / f"{slug}.geojson")

        index_path = output_dir / "index.json"
        temporary_index = output_dir / "index.json.tmp"
        temporary_index.write_text(
            json.dumps(
                {"counties": list(entries.values())},
                ensure_ascii=False,
                separators=(",", ":"),
            )
            + "\n",
            encoding="utf-8",
        )
        temporary_index.replace(index_path)
        return sum(entry["feature_count"] for entry in entries.values())
    finally:
        for stream in streams.values():
            stream.close()
        for temporary_path in temporary_paths.values():
            if temporary_path.exists():
                temporary_path.unlink()
        temporary_index = output_dir / "index.json.tmp"
        if temporary_index.exists():
            temporary_index.unlink()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    args = parser.parse_args()

    output_dir = args.output_dir.expanduser().resolve()
    count = split_parcels(args.input.expanduser().resolve(), output_dir)
    print(f"Split {count} parcel features into {output_dir}")


if __name__ == "__main__":
    main()
