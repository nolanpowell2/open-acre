#!/usr/bin/env python3
"""Download Iowa county boundaries from the U.S. Census TIGERweb service."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import requests
from shapely.geometry import shape

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT = PROJECT_ROOT / "web" / "public" / "data" / "iowa-counties.geojson"
COUNTY_QUERY_URL = (
    "https://tigerweb.geo.census.gov/arcgis/rest/services/"
    "TIGERweb/State_County/MapServer/3/query"
)


def fetch_counties() -> dict[str, Any]:
    response = requests.get(
        COUNTY_QUERY_URL,
        params={
            "where": "STATE='19'",
            "outFields": "NAME,STATE,COUNTY",
            "returnGeometry": "true",
            "outSR": "4326",
            "f": "geojson",
        },
        headers={"User-Agent": "OpenAcre-county-boundaries/1.0"},
        timeout=120,
    )
    response.raise_for_status()
    collection = response.json()
    if collection.get("type") != "FeatureCollection":
        raise ValueError("Census TIGERweb did not return a GeoJSON FeatureCollection.")

    features = collection.get("features")
    if not isinstance(features, list) or len(features) != 99:
        raise ValueError(
            f"Expected 99 Iowa counties, received "
            f"{len(features) if isinstance(features, list) else 'invalid data'}."
        )

    normalized_features = []
    seen_counties: set[str] = set()
    for feature in features:
        if not isinstance(feature, dict) or not isinstance(feature.get("geometry"), dict):
            raise ValueError("Census TIGERweb returned a county without polygon geometry.")
        properties = feature.get("properties")
        if not isinstance(properties, dict) or properties.get("STATE") != "19":
            raise ValueError("Census TIGERweb returned a feature outside Iowa.")
        county_name = properties.get("NAME")
        county_code = properties.get("COUNTY")
        if not isinstance(county_name, str) or not county_name.endswith(" County"):
            raise ValueError(f"Unexpected Census county name: {county_name!r}")
        if not isinstance(county_code, str) or len(county_code) != 3:
            raise ValueError(f"Unexpected Census county code: {county_code!r}")

        county = county_name.removesuffix(" County")
        if county in seen_counties:
            raise ValueError(f"Duplicate Iowa county returned: {county}")
        seen_counties.add(county)
        geometry = shape(feature["geometry"])
        if geometry.geom_type not in {"Polygon", "MultiPolygon"} or geometry.is_empty:
            raise ValueError(f"Invalid boundary geometry returned for {county}.")
        normalized_features.append(
            {
                "type": "Feature",
                "properties": {
                    "county": county,
                    "geoid": f"19{county_code}",
                },
                "geometry": feature["geometry"],
            }
        )

    return {"type": "FeatureCollection", "features": normalized_features}


def write_collection(collection: dict[str, Any], output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = output_path.with_name(f"{output_path.name}.tmp")
    try:
        with temporary_path.open("w", encoding="utf-8", newline="") as output_file:
            json.dump(collection, output_file, ensure_ascii=False, separators=(",", ":"))
            output_file.write("\n")
        temporary_path.replace(output_path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    output_path = args.output.expanduser().resolve()
    collection = fetch_counties()
    write_collection(collection, output_path)
    print(f"Wrote {len(collection['features'])} Iowa county boundaries to {output_path}")


if __name__ == "__main__":
    main()
