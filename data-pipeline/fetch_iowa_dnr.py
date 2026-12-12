#!/usr/bin/env python3
"""Download Iowa DNR hunting, fishing, and lake-depth data as GeoJSON."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Mapping
from urllib.parse import urlencode
from urllib.request import Request, urlopen


PROJECT_ROOT = Path(__file__).resolve().parent.parent
SERVICE_ROOT = (
    "https://programs.iowadnr.gov/geospatial/rest/services/"
    "Recreation/Recreation/MapServer"
)
FISHING_SERVICE_ROOT = (
    "https://programs.iowadnr.gov/geospatial/rest/services/"
    "Recreation/Fishing/MapServer"
)
PAGE_SIZE = 2000
TIMEOUT_SECONDS = 60

LAYERS = (
    {
        "id": 9,
        "name": "public-hunting-areas",
        "order_field": "OBJECTID_1",
        "properties": {
            "name": "AREA_NAME",
            "public_id": "Hunt_ID",
            "county": "County",
            "acres": "Acres",
            "managing_entity": "MANAGE",
            "owner": "OWNER",
            "habitat": "HABITAT",
            "directions": "Directions",
            "contact": "Contact",
            "contact_phone": "Contact_Number",
            "regulations_url": "Hunt_Atlas_Link",
            "details_url": "More_Info",
            "deer": "DEER",
            "turkey": "TURKEY",
            "pheasant": "PHEASANT",
            "waterfowl": "WATERFOWL",
            "rabbit": "RABBIT",
            "squirrel": "SQUIRREL",
            "quail": "QUAIL",
        },
    },
    {
        "id": 2,
        "name": "trout-streams",
        "order_field": "OBJECTID",
        "properties": {
            "name": "NAME",
            "type": "TYPE",
            "summer_status": "SUMMER_ST",
            "camping": "CAMPING",
            "annual_stocking": "STOCK_ANN",
            "special_regulations": "SPECIAL_RE",
            "catchable_trout": "STOCK_CATC",
            "fingerling_stocking": "STOCK_FING",
            "regulations": "SR_INFO",
            "lake_code": "lakeCode",
            "details_url": "More_Info",
            "wild_trout": "wild_trt",
        },
    },
    {
        "id": 3,
        "name": "bathymetry-contours",
        "order_field": "OBJECTID",
        "max_allowable_offset": 0.00001,
        "properties": {
            "lake_name": "Lake_Name",
            "county": "County",
            "depth_ft": "CONTOUR",
        },
    },
    {
        "id": 3,
        "service_root": FISHING_SERVICE_ROOT,
        "where": "RecAssType='Boat Ramp'",
        "name": "public-boat-ramps",
        "order_field": "OBJECTID",
        "properties": {
            "name": "Name",
            "type": "Type",
            "county": "County",
            "ramp_type": "RecAssType",
        },
    },
    {
        "id": 3,
        "service_root": FISHING_SERVICE_ROOT,
        "where": "RecAssType <> 'Boat Ramp'",
        "name": "fishing-atlas-spots",
        "order_field": "OBJECTID",
        "properties": {
            "dnr_object_id": "OBJECTID",
            "name": "Name",
            "type": "Type",
            "utm_x": "UTM_X",
            "utm_y": "UTM_Y",
            "latitude": "lat",
            "longitude": "long",
            "county": "County",
            "water_area_id": "WA_id",
            "fish_attractor_id": "FishAC_id",
            "admin_boundary_id": "idAdminB",
            "edit_by": "Edit_by",
            "edit_date": "Edit_date",
            "recreation_asset_id": "RecAss_id",
            "state_park_id": "StPark_id",
            "county_recreation_land_id": "CRL_id",
            "recreation_asset_type": "RecAssType",
        },
    },
)


def fetch_page(
    layer: Mapping[str, Any], offset: int, page_size: int
) -> tuple[list[dict[str, Any]], bool]:
    """Fetch one GeoJSON page, requesting server-side reprojection to WGS 84."""
    query_parameters = {
        "where": layer.get("where", "1=1"),
        "outFields": "*",
        "returnGeometry": "true",
        "outSR": "4326",
        "f": "geojson",
        "resultOffset": str(offset),
        "resultRecordCount": str(page_size),
        "orderByFields": f"{layer['order_field']} ASC",
    }
    if "max_allowable_offset" in layer:
        query_parameters["maxAllowableOffset"] = str(
            layer["max_allowable_offset"]
        )
    query = urlencode(query_parameters)
    request = Request(
        f"{layer.get('service_root', SERVICE_ROOT)}/{layer['id']}/query?{query}",
        headers={"User-Agent": "OpenAcre-data-pipeline/1.0"},
    )
    with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        payload = json.load(response)

    if not isinstance(payload, dict):
        raise RuntimeError(f"Layer {layer['id']} returned an invalid response.")
    if "error" in payload:
        raise RuntimeError(f"Layer {layer['id']} ArcGIS error: {payload['error']}")

    features = payload.get("features")
    if not isinstance(features, list):
        raise RuntimeError(f"Layer {layer['id']} response has no feature list.")

    exceeded = payload.get("exceededTransferLimit")
    if exceeded is None:
        exceeded = payload.get("properties", {}).get("exceededTransferLimit", False)
    return features, bool(exceeded)


def clean_feature(
    feature: Mapping[str, Any], property_fields: Mapping[str, str], layer_name: str
) -> dict[str, Any]:
    properties = feature.get("properties")
    geometry = feature.get("geometry")
    if not isinstance(properties, dict) or geometry is None:
        raise RuntimeError(f"Layer {layer_name} contains a feature without data or geometry.")

    cleaned_properties: dict[str, Any] = {}
    for output_name, source_name in property_fields.items():
        value = properties.get(source_name)
        if isinstance(value, str):
            value = value.strip()
            if layer_name == "fishing-atlas-spots" and output_name == "type":
                value = value.title()
            if output_name.endswith("_url"):
                value = value.split()[0] if value else None
            else:
                value = value or None
        cleaned_properties[output_name] = value

    cleaned: dict[str, Any] = {
        "type": "Feature",
        "geometry": geometry,
        "properties": cleaned_properties,
    }
    if "id" in feature:
        cleaned["id"] = feature["id"]
    return cleaned


def has_line_coordinates(geometry: Mapping[str, Any]) -> bool:
    coordinates = geometry.get("coordinates")
    if not isinstance(coordinates, list):
        return False
    if geometry.get("type") == "LineString":
        return len(coordinates) >= 2
    if geometry.get("type") == "MultiLineString":
        return any(isinstance(line, list) and len(line) >= 2 for line in coordinates)
    return False


def download_layer(layer: Mapping[str, Any]) -> dict[str, Any]:
    features: list[dict[str, Any]] = []
    offset = 0
    while True:
        page, has_more = fetch_page(layer, offset, PAGE_SIZE)
        for feature in page:
            cleaned = clean_feature(feature, layer["properties"], layer["name"])
            if layer["name"] == "bathymetry-contours" and not has_line_coordinates(
                cleaned["geometry"]
            ):
                continue
            features.append(cleaned)
        if not has_more:
            break
        offset += PAGE_SIZE

    return {
        "type": "FeatureCollection",
        "name": layer["name"],
        "features": features,
    }


def write_geojson(output_path: Path, collection: Mapping[str, Any]) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = output_path.with_name(output_path.name + ".tmp")
    try:
        temporary_path.write_text(
            json.dumps(collection, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
        temporary_path.replace(output_path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=PROJECT_ROOT / "web" / "public" / "data",
        help="directory for generated GeoJSON (default: web/public/data)",
    )
    args = parser.parse_args()
    output_dir = args.output_dir.expanduser()

    collections = [(layer, download_layer(layer)) for layer in LAYERS]
    for layer, collection in collections:
        output_path = output_dir / f"{layer['name']}.geojson"
        write_geojson(output_path, collection)
        print(f"Wrote {len(collection['features'])} features to {output_path}")


if __name__ == "__main__":
    main()
