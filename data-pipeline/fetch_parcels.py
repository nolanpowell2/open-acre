#!/usr/bin/env python3
"""Merge configured Iowa county parcel sources into simplified EPSG:4326 GeoJSON."""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
from collections import Counter
from collections.abc import Iterable
from numbers import Real
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
import requests


PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = Path(__file__).with_name("parcels.sources.json")
DEFAULT_OUTPUT = PROJECT_ROOT / "data-pipeline" / "output" / "parcels.geojson"
OUTPUT_CRS = "EPSG:4326"
AREA_CRS = "EPSG:5070"
ACRES_PER_SQUARE_METER = 4046.8564224
EARTH_RADIUS_METERS = 6_371_008.8
REQUEST_TIMEOUT_SECONDS = 60
OBJECT_ID_BATCH_SIZE = 1000
PARCEL_LAYER_NAME = re.compile(r"parcel|cadastral|property|tax[\s_-]*lot", re.IGNORECASE)
FIELD_CANDIDATES = {
    "owner_name": (
        "ownername",
        "ownername1",
        "owner",
        "owner1",
        "primaryowner",
        "primowner",
        "deedholder",
        "deedholder1",
        "deedholder2",
        "deedhold",
        "deedhold1",
        "deedhold2",
        "titleowner",
        "deedhldr_n",
    ),
    "parcel_id": (
        "parcelid",
        "parcelpin",
        "parcelnumber",
        "formattedparcelnumber",
        "pin",
        "pinnum",
        "taxpin",
        "stateparid",
        "unparcelid",
        "parcelnumb",
        "objectid",
    ),
    "acres": (
        "acres",
        "acresgis",
        "calcacres",
        "deededacres",
        "netacres",
        "grossacres",
        "totalacres",
        "parcelacres",
        "landacres",
    ),
    "county": (
        "county",
        "countyname",
        "county_name",
        "county_nm",
    ),
}


def load_config(config_path: Path) -> list[dict[str, Any]]:
    config = json.loads(config_path.read_text(encoding="utf-8"))
    sources = config.get("sources")
    if sources:
        if not isinstance(sources, list):
            raise ValueError(f"{config_path} must contain a 'sources' array.")
        return sources

    registry_path_value = config.get("county_source_registry")
    fallback_config = config.get("historical_fallback")
    if not isinstance(registry_path_value, str) or not isinstance(
        fallback_config, dict
    ):
        raise ValueError(
            f"{config_path} must contain non-empty 'sources' or a "
            "'county_source_registry' and 'historical_fallback'."
        )

    registry_path = Path(registry_path_value).expanduser()
    if not registry_path.is_absolute():
        registry_path = (config_path.parent / registry_path).resolve()
    if not registry_path.exists():
        raise FileNotFoundError(f"County source registry not found: {registry_path}")

    fallback_endpoint = fallback_config.get("endpoint")
    county_field = fallback_config.get("county_field")
    field_map = fallback_config.get("field_map", {})
    county_name_aliases = fallback_config.get("county_name_aliases", {})
    if not isinstance(fallback_endpoint, str) or not isinstance(county_field, str):
        raise ValueError(
            "'historical_fallback' needs string 'endpoint' and 'county_field' values."
        )
    if not isinstance(field_map, dict):
        raise ValueError("'historical_fallback.field_map' must be an object.")
    if not isinstance(county_name_aliases, dict) or any(
        not isinstance(county, str) or not isinstance(alias, str)
        for county, alias in county_name_aliases.items()
    ):
        raise ValueError("'historical_fallback.county_name_aliases' must be a string map.")

    with registry_path.open(encoding="utf-8-sig", newline="") as registry_file:
        rows = list(csv.DictReader(registry_file))
    if not rows or not {"county", "parcels"}.issubset(rows[0]):
        raise ValueError(
            f"{registry_path} must contain 'county' and 'parcels' columns."
        )

    counties = [row["county"].strip() for row in rows if row.get("county", "").strip()]
    if len(counties) != 99 or len(set(counties)) != 99:
        raise ValueError(
            f"{registry_path} must list each of Iowa's 99 counties exactly once."
        )

    current_urls = [
        row.get("parcels", "").strip().rstrip("/")
        for row in rows
        if row.get("parcels", "").strip() and ";" not in row.get("parcels", "")
    ]
    duplicate_urls = {
        url for url, count in Counter(current_urls).items() if count > 1
    }
    resolved_sources: list[dict[str, Any]] = []
    for row in rows:
        county = row["county"].strip()
        query_county = county_name_aliases.get(county, county)
        sql_county = query_county.upper().replace("'", "''")
        fallback_source = {
            "county": county,
            "endpoint": fallback_endpoint,
            "where": f"UPPER({county_field}) = '{sql_county}'",
            "field_map": field_map,
            "source_vintage": fallback_config.get(
                "source_vintage", "Historical statewide parcel data (2017-11-02)"
            ),
        }
        county_endpoint = row.get("parcels", "").strip()
        if county_endpoint and ";" not in county_endpoint:
            resolved_sources.append(
                {
                    "county": county,
                    "endpoint": county_endpoint,
                    "where": (
                        "auto_county"
                        if county_endpoint.rstrip("/") in duplicate_urls
                        else "1=1"
                    ),
                    "source_vintage": "County GIS source; update date not verified",
                    "fallback_source": fallback_source,
                }
            )
        else:
            if county_endpoint:
                print(
                    f"WARNING: {county} has multiple catalog parcel URLs; "
                    "using the historical statewide source."
                )
            resolved_sources.append(fallback_source)
    return resolved_sources


def normalized_field_name(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def resolve_arcgis_layer(endpoint: str) -> tuple[str, list[dict[str, Any]]]:
    if endpoint.endswith("/query"):
        endpoint = endpoint[:-len("/query")]
    endpoint = endpoint.rstrip("/")
    response = requests.get(
        endpoint,
        params={"f": "json"},
        headers={"User-Agent": "OpenAcre-parcel-pipeline/1.0"},
        timeout=REQUEST_TIMEOUT_SECONDS,
    )
    response.raise_for_status()
    metadata = response.json()
    if "error" in metadata:
        raise RuntimeError(f"ArcGIS layer metadata failed: {metadata['error']}")

    if metadata.get("geometryType"):
        layer_metadata = metadata
        layer_endpoint = endpoint
        candidates = [(layer_metadata, layer_endpoint)]
    else:
        candidates = []
        layers = metadata.get("layers", [])
        if not isinstance(layers, list):
            layers = []
        for layer in layers:
            if not isinstance(layer, dict) or not PARCEL_LAYER_NAME.search(
                str(layer.get("name", ""))
            ):
                continue
            layer_id = layer.get("id")
            if layer_id is None:
                continue
            layer_endpoint = f"{endpoint}/{layer_id}"
            layer_response = requests.get(
                layer_endpoint,
                params={"f": "json"},
                headers={"User-Agent": "OpenAcre-parcel-pipeline/1.0"},
                timeout=REQUEST_TIMEOUT_SECONDS,
            )
            layer_response.raise_for_status()
            layer_metadata = layer_response.json()
            if "error" in layer_metadata:
                continue
            candidates.append((layer_metadata, layer_endpoint))

    parcel_layers = [
        (layer_metadata, layer_endpoint)
        for layer_metadata, layer_endpoint in candidates
        if layer_metadata.get("geometryType") == "esriGeometryPolygon"
        and PARCEL_LAYER_NAME.search(str(layer_metadata.get("name", "")))
    ]
    if len(parcel_layers) == 1:
        layer_metadata, layer_endpoint = parcel_layers[0]
        fields = layer_metadata.get("fields", [])
        return layer_endpoint, fields if isinstance(fields, list) else []
    if not parcel_layers:
        raise RuntimeError(
            f"ArcGIS endpoint has no polygon parcel layer: {endpoint}"
        )
    raise RuntimeError(
        f"ArcGIS endpoint has multiple polygon parcel layers: {endpoint}; "
        "configure a specific layer endpoint."
    )


def fetch_arcgis_source(source: dict[str, Any]) -> gpd.GeoDataFrame:
    endpoint = source.get("endpoint")
    if not isinstance(endpoint, str) or not endpoint.startswith(("https://", "http://")):
        raise ValueError("Each ArcGIS source needs an HTTP(S) 'endpoint' URL.")

    endpoint, fields = resolve_arcgis_layer(endpoint)
    where = source.get("where", "1=1")
    if where == "auto_county":
        county_field_map = source.get("field_map", {})
        configured_county_field = (
            county_field_map.get("county")
            if isinstance(county_field_map, dict)
            else None
        )
        county_fields = [
            field["name"]
            for field in fields
            if isinstance(field, dict)
            and isinstance(field.get("name"), str)
            and normalized_field_name(field["name"])
            in {
                normalized_field_name(candidate)
                for candidate in FIELD_CANDIDATES["county"]
            }
        ]
        if configured_county_field in {
            field["name"] for field in fields if isinstance(field, dict)
        }:
            county_fields.insert(0, configured_county_field)
        county_field = county_fields[0] if county_fields else None
        county = source.get("county")
        if not county_field or not isinstance(county, str):
            raise RuntimeError(
                f"Cannot safely filter shared parcel endpoint for "
                f"{source.get('county', 'unknown county')} by county."
            )
        escaped_county = county.upper().replace("'", "''")
        where = f"UPPER({county_field}) = '{escaped_county}'"
    query_url = endpoint if endpoint.endswith("/query") else f"{endpoint}/query"
    response = requests.post(
        query_url,
        data={
            "where": where,
            "returnIdsOnly": "true",
            "f": "json",
        },
        headers={"User-Agent": "OpenAcre-parcel-pipeline/1.0"},
        timeout=REQUEST_TIMEOUT_SECONDS,
    )
    response.raise_for_status()
    id_payload = response.json()
    if "error" in id_payload:
        raise RuntimeError(f"ArcGIS object ID query failed: {id_payload['error']}")
    object_ids = id_payload.get("objectIds")
    if not isinstance(object_ids, list):
        raise RuntimeError(f"ArcGIS endpoint returned no object ID list: {query_url}")
    if not object_ids:
        return gpd.GeoDataFrame(geometry=[])

    field_map = source.get("field_map", {})
    requested_names = {
        normalized_field_name(candidate)
        for candidates in FIELD_CANDIDATES.values()
        for candidate in candidates
    }
    if isinstance(field_map, dict):
        requested_names.update(
            normalized_field_name(value)
            for value in field_map.values()
            if isinstance(value, str)
        )
    out_fields = [
        field["name"]
        for field in fields
        if isinstance(field, dict)
        and isinstance(field.get("name"), str)
        and normalized_field_name(field["name"]) in requested_names
    ]
    out_fields_value = ",".join(dict.fromkeys(out_fields)) or "*"

    features: list[dict[str, Any]] = []
    for offset in range(0, len(object_ids), OBJECT_ID_BATCH_SIZE):
        id_batch = object_ids[offset : offset + OBJECT_ID_BATCH_SIZE]
        page_response = requests.post(
            query_url,
            data={
                "objectIds": ",".join(str(object_id) for object_id in id_batch),
                "outFields": out_fields_value,
                "returnGeometry": "true",
                "outSR": "4326",
                "f": "geojson",
            },
            headers={"User-Agent": "OpenAcre-parcel-pipeline/1.0"},
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        page_response.raise_for_status()
        page = page_response.json()
        if "error" in page:
            raise RuntimeError(f"ArcGIS feature query failed: {page['error']}")
        page_features = page.get("features")
        if not isinstance(page_features, list):
            raise RuntimeError(f"ArcGIS endpoint returned an invalid GeoJSON page: {query_url}")
        features.extend(page_features)

    return gpd.GeoDataFrame.from_features(features)


def read_local_source(source: dict[str, Any], config_dir: Path) -> gpd.GeoDataFrame:
    source_path = Path(source["path"]).expanduser()
    if not source_path.is_absolute():
        source_path = (config_dir / source_path).resolve()
    if not source_path.exists():
        raise FileNotFoundError(f"Parcel source does not exist: {source_path}")

    parcels = gpd.read_file(source_path)
    if parcels.crs is None:
        source_crs = source.get("source_crs")
        if not source_crs and source_path.suffix.lower() in {".geojson", ".json"}:
            return parcels
        if not source_crs:
            raise ValueError(
                f"{source_path} has no CRS. Set 'source_crs' for this local source."
            )
        parcels = parcels.set_crs(source_crs)
    return parcels


def read_source(source: dict[str, Any], config_dir: Path) -> gpd.GeoDataFrame:
    if "endpoint" in source:
        return fetch_arcgis_source(source)
    elif "path" in source:
        parcels = read_local_source(source, config_dir)
    else:
        raise ValueError("Each parcel source must define either 'endpoint' or 'path'.")

    is_unreferenced_geojson = (
        source.get("path", "").lower().endswith((".geojson", ".json"))
        and parcels.crs is None
    )
    if is_unreferenced_geojson:
        return parcels
    if parcels.crs is None:
        source_crs = source.get("source_crs")
        if not source_crs:
            raise ValueError(
                f"Parcel source for {source.get('county', 'unknown county')} "
                "has no CRS; configure 'source_crs'."
            )
        parcels = parcels.set_crs(source_crs)
    return parcels.to_crs(OUTPUT_CRS)


def ring_area_square_meters(coordinates: Any) -> float:
    area = 0.0
    for index in range(len(coordinates) - 1):
        lon1, lat1 = coordinates[index][0:2]
        lon2, lat2 = coordinates[index + 1][0:2]
        area += math.radians(lon2 - lon1) * (
            2 + math.sin(math.radians(lat1)) + math.sin(math.radians(lat2))
        )
    return abs(area) * EARTH_RADIUS_METERS**2 / 2


def geometry_area_acres(geometry: Any) -> float:
    if geometry.geom_type == "Polygon":
        exterior_area = ring_area_square_meters(geometry.exterior.coords)
        hole_area = sum(
            ring_area_square_meters(interior.coords)
            for interior in geometry.interiors
        )
        return max(0.0, exterior_area - hole_area) / ACRES_PER_SQUARE_METER
    if geometry.geom_type == "MultiPolygon":
        return sum(
            geometry_area_acres(polygon) for polygon in geometry.geoms
        )
    return 0.0


def clean_text(value: Any) -> str | None:
    if pd.isna(value):
        return None
    cleaned = str(value).strip()
    return cleaned or None


def clean_parcel_id(value: Any) -> str | None:
    if pd.isna(value):
        return None
    if isinstance(value, Real) and math.isfinite(float(value)) and float(value).is_integer():
        return str(int(value))
    return str(value).strip() or None


def mapped_values(
    parcels: gpd.GeoDataFrame,
    field_map: dict[str, str],
    canonical_field: str,
    candidates: tuple[str, ...] = (),
) -> pd.Series:
    source_field = field_map.get(canonical_field)
    if source_field not in parcels.columns:
        normalized_columns = {
            normalized_field_name(str(column)): column
            for column in parcels.columns
        }
        for candidate in candidates:
            source_field = normalized_columns.get(normalized_field_name(candidate))
            if source_field is not None:
                break
    if source_field in parcels.columns:
        return parcels[source_field]
    return pd.Series([None] * len(parcels), index=parcels.index, dtype=object)


def normalize_source(
    parcels: gpd.GeoDataFrame,
    source: dict[str, Any],
    tolerance: float,
) -> gpd.GeoDataFrame:
    parcels = parcels.loc[
        parcels.geometry.notna()
        & ~parcels.geometry.is_empty
        & parcels.geometry.geom_type.isin(["Polygon", "MultiPolygon"])
    ].copy()
    if parcels.empty:
        return gpd.GeoDataFrame(
            columns=[
                "owner_name",
                "parcel_id",
                "acres",
                "county",
                "source_vintage",
                "geometry",
            ],
            geometry="geometry",
        )

    parcels.geometry = parcels.geometry.make_valid()
    parcels = parcels.loc[
        parcels.geometry.geom_type.isin(["Polygon", "MultiPolygon"])
    ].copy()

    field_map = source.get("field_map", {})
    if not isinstance(field_map, dict):
        raise ValueError(f"field_map for {source.get('county', 'source')} must be an object.")

    owner_names = mapped_values(
        parcels, field_map, "owner_name", FIELD_CANDIDATES["owner_name"]
    ).map(clean_text)
    parcel_ids = mapped_values(
        parcels, field_map, "parcel_id", FIELD_CANDIDATES["parcel_id"]
    ).map(clean_parcel_id)
    county_values = mapped_values(
        parcels, field_map, "county", FIELD_CANDIDATES["county"]
    )
    if "county" not in field_map and not county_values.notna().any():
        county_values = pd.Series(
            [source.get("county")] * len(parcels), index=parcels.index, dtype=object
        )
    counties = county_values.map(clean_text)
    source_county = clean_text(source.get("county"))
    if source_county:
        counties = pd.Series(
            [source_county] * len(parcels),
            index=parcels.index,
            dtype=object,
        )

    acres_values = mapped_values(
        parcels, field_map, "acres", FIELD_CANDIDATES["acres"]
    )
    acres = pd.to_numeric(acres_values, errors="coerce")
    if parcels.crs is None:
        calculated_acres = parcels.geometry.map(geometry_area_acres)
    else:
        calculated_acres = (
            parcels.to_crs(AREA_CRS).geometry.area / ACRES_PER_SQUARE_METER
        )
    acres = acres.where(acres > 0, calculated_acres).round(2)
    source_vintage = clean_text(source.get("source_vintage"))

    normalized = gpd.GeoDataFrame(
        {
            "owner_name": owner_names,
            "parcel_id": parcel_ids,
            "acres": acres,
            "county": counties,
            "source_vintage": source_vintage,
        },
        geometry=parcels.geometry,
        crs=parcels.crs,
    )
    normalized.geometry = normalized.geometry.simplify(
        tolerance=tolerance,
        preserve_topology=True,
    )
    normalized = normalized.loc[
        normalized.geometry.notna() & ~normalized.geometry.is_empty
    ].copy()
    return normalized


def write_geojson(
    parcel_sources: Iterable[gpd.GeoDataFrame],
    output_path: Path,
) -> int:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = output_path.with_name(f"{output_path.name}.tmp")
    feature_count = 0
    try:
        with temporary_path.open("w", encoding="utf-8", newline="") as output_file:
            output_file.write('{"type":"FeatureCollection","features":[')
            for parcels in parcel_sources:
                for feature in parcels.iterfeatures(na="null"):
                    feature.pop("id", None)
                    if feature_count:
                        output_file.write(",")
                    json.dump(
                        feature,
                        output_file,
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                    feature_count += 1
            if not feature_count:
                raise ValueError("No polygon parcels were found in the configured sources.")
            output_file.write("]}\n")
        temporary_path.replace(output_path)
        return feature_count
    finally:
        if temporary_path.exists():
            temporary_path.unlink()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--config",
        type=Path,
        default=DEFAULT_CONFIG,
        help=f"JSON source list (default: {DEFAULT_CONFIG})",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"output GeoJSON (default: {DEFAULT_OUTPUT})",
    )
    parser.add_argument(
        "--simplify-tolerance",
        type=float,
        default=0.00001,
        help="topology-preserving tolerance in EPSG:4326 degrees (default: 0.00001)",
    )
    args = parser.parse_args()
    if args.simplify_tolerance < 0:
        raise ValueError("--simplify-tolerance must be zero or greater.")

    config_path = args.config.expanduser().resolve()
    sources = load_config(config_path)
    def normalized_sources():
        for source in sources:
            if not isinstance(source, dict):
                raise ValueError("Each entry in 'sources' must be an object.")
            active_source = source
            try:
                parcels = read_source(active_source, config_path.parent)
                normalized = normalize_source(
                    parcels, active_source, args.simplify_tolerance
                )
            except (requests.RequestException, RuntimeError) as error:
                fallback_source = source.get("fallback_source")
                if not isinstance(fallback_source, dict):
                    raise
                print(
                    f"WARNING: {source.get('county', 'County source')} current "
                    f"source failed ({error}); using historical statewide data."
                )
                active_source = fallback_source
                parcels = read_source(active_source, config_path.parent)
                normalized = normalize_source(
                    parcels, active_source, args.simplify_tolerance
                )

            fallback_source = source.get("fallback_source")
            if normalized.empty and isinstance(fallback_source, dict):
                print(
                    f"WARNING: {source.get('county', 'County source')} current "
                    "source returned no polygon parcels; using historical statewide data."
                )
                active_source = fallback_source
                parcels = read_source(active_source, config_path.parent)
                normalized = normalize_source(
                    parcels, active_source, args.simplify_tolerance
                )
            print(
                f"{active_source.get('county', 'Local source')}: "
                f"{len(normalized)} polygon parcels "
                f"({active_source.get('source_vintage', 'vintage not specified')})"
            )
            if not normalized.empty:
                yield normalized

    output_path = args.output.expanduser()
    feature_count = write_geojson(normalized_sources(), output_path)
    print(f"Wrote {feature_count} parcels to {output_path}")


if __name__ == "__main__":
    main()
