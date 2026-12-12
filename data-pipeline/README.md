# Parcel ingestion

The default configuration reads the 99-county source index in
`iowa-county-parcel-sources.csv`. It uses a county GIS endpoint where the index
lists one, and the Iowa statewide parcel snapshot as a historical fallback for
counties without a usable county endpoint. County endpoint dates are not
independently verified. The fallback is deprecated and contains data no newer
than November 2, 2017.

The source index is from [Iowa-Parcels](https://github.com/jebowe3/Iowa-Parcels),
which lists public parcel data sources but makes no warranty about their
availability, accuracy, timeliness, or completeness. Its MIT license is
included in `Iowa-Parcels-LICENSE.txt`. The statewide fallback metadata also
warns that its boundaries and ownership may not be current. Do not rely on
these lines to determine legal ownership, permission, or access.

## Generate the data

1. Install the pipeline dependencies:

   ```powershell
   python -m pip install -r .\data-pipeline\requirements.txt
   ```

2. From the project root, run:

   ```powershell
   python .\data-pipeline\fetch_parcels.py
   ```

   This writes `data-pipeline/output/parcels.geojson`, outside Vite's public
   directory so the full merged dataset is not copied into the app build. The
   script normalizes common county field names and calculates acreage when a
   source has no usable acres field. A failed or empty county endpoint is
   reported and uses the historical fallback; if that fallback fails, the run
   stops without replacing the previous output.

   ArcGIS requests are made in EPSG:4326, so the default remote-source workflow
   does not need a coordinate reprojection. If acreage must be derived from
   WGS84 geometry, it is an approximate geodesic calculation. Local Shapefiles
   still need a valid source CRS and a working PyProj installation to reproject.

3. Split the merged file into static county GeoJSON files and a spatial index:

   ```powershell
   python .\data-pipeline\split_parcels.py
   ```

   The map uses this index to request only county files intersecting the current
   viewport, and only while Property Lines is enabled at zoom 13 or higher.
   This avoids downloading the entire statewide GeoJSON to browse one area.

4. The merged output can also be converted to PMTiles for optimized delivery:

   ```powershell
tippecanoe -o .\web\public\data\parcels.pmtiles -l parcels -Z 13 -z 16 .\data-pipeline\output\parcels.geojson
   ```

   Create `web/.env.local` with:

   ```dotenv
   VITE_PARCELS_FORMAT=pmtiles
   ```

   Restart Vite after changing the environment file. PMTiles uses a vector
   source layer named `parcels`; without this setting, the map uses the GeoJSON
   source, which uses the county index and static GeoJSON files by default.

Use `--config`, `--output`, or `--simplify-tolerance` to override the defaults.
Custom local Shapefiles and GeoJSON files can still be configured through a
non-empty `sources` array in the JSON config. Local sources without embedded CRS
metadata must specify `source_crs`.

The merged pipeline input is in `data-pipeline/output/parcels.geojson`;
`web/public/data/parcels/index.json` and the county files under
`web/public/data/parcels/` are the map's static GeoJSON sources. County source
update dates are unverified. Parcel cards identify the source vintage so the
2017 fallback is not mistaken for current county data.

The current county GeoJSON partitions total approximately 1.25 GB. The map
downloads only the county files intersecting the viewport, but a static hosting
provider must still publish and serve all of these files. PMTiles is not
generated automatically; when Tippecanoe is available, the command above can
create one archive for all counties. Set `VITE_PARCELS_FORMAT=pmtiles` as shown
in `web/.env.example` to use that archive. Shared county endpoints are filtered
by their county attribute; if that field is missing, the pipeline uses the
historical fallback instead of duplicating a multi-county layer.

## Iowa county boundary layer

The map's optional County lines layer uses the U.S. Census TIGERweb county
boundaries (January 1, 2025 vintage). Regenerate the bundled GeoJSON with:

```powershell
python .\data-pipeline\fetch_counties.py
```

The script requests Iowa's 99 counties directly from the TIGERweb ArcGIS REST
service in EPSG:4326 and writes `web/public/data/iowa-counties.geojson`.

## Lake depth contours

The Iowa DNR Recreation service publishes bathymetry contour lines for selected
lakes; it is not a continuous depth surface and does not cover every lake.
Regenerate the layer with the other Iowa DNR layers:

```powershell
python .\data-pipeline\fetch_iowa_dnr.py
```

This writes `web/public/data/bathymetry-contours.geojson` from
[Iowa DNR Recreation layer 3](https://programs.iowadnr.gov/geospatial/rest/services/Recreation/Recreation/MapServer/3).
The `CONTOUR` field is labeled by the service in feet. The map uses thin dark
contour lines, emphasizes each 10-foot contour, and shows depth labels when
zoomed in. Tapping a contour shows its lake, county, and depth.

The pipeline also downloads the non-boat-ramp point locations from Iowa DNR's
[Fishing Amenities layer](https://programs.iowadnr.gov/geospatial/rest/services/Recreation/Fishing/MapServer/3)
to `web/public/data/fishing-atlas-spots.geojson`. This includes fish
attractors, fish cleaning stations, fishing access, and parking. Boat ramps
remain in their separate layer. The export retains all fields exposed by the
DNR layer; clicking a spot shows every nonempty attribute. Distinct category
icons are rendered above the bathymetry contours.
