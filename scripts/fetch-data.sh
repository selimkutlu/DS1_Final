#!/usr/bin/env bash
# Refreshes data/*.geojson from the source services. Run from the project root:
#   npm run data
# Needs: curl, node (for npx mapshaper / osmtogeojson).
set -euo pipefail
mkdir -p raw data
RIGIS=https://risegis.ri.gov/hosting/rest/services

echo "→ RIDOT bike lanes + paths"
curl -sf -o raw/bike_ridot.geojson "$RIGIS/RIDOA/Bike_LanesPaths/MapServer/0/query?where=STATUS%3D%27COMPLETED%27&outFields=ROAD_NAME,PROJ_NAME,TYPE,TOWN&outSR=4326&geometryPrecision=5&f=geojson"

echo "→ RIDOT interstates + expressways (paged)"
for off in 0 1000 2000 3000; do
  curl -sf -o raw/hwy_$off.geojson "$RIGIS/RIDOT/Road_Centerlines/MapServer/0/query?where=F_SYSTEM+IN+(1,2)&outFields=RTNO&outSR=4326&geometryPrecision=5&resultOffset=$off&resultRecordCount=1000&f=geojson"
done

echo "→ OpenStreetMap bike infrastructure in Providence (fills city Urban Trails RIDOT misses)"
curl -sf -o raw/osm.json --data-urlencode 'data=[out:json][timeout:90];
area["name"="Providence"]["admin_level"="8"]->.p;
(way["highway"="cycleway"](area.p);
 way["cycleway"~"^(lane|track|shared_lane)$"](area.p);
 way["cycleway:both"~"^(lane|track)$"](area.p);
 way["cycleway:left"~"^(lane|track)$"](area.p);
 way["cycleway:right"~"^(lane|track)$"](area.p););
out geom;' https://overpass-api.de/api/interpreter
npx -y osmtogeojson raw/osm.json > raw/osm.geojson

echo "→ cleaning with mapshaper"
npx -y mapshaper raw/hwy_*.geojson combine-files -merge-layers force \
  -filter 'RTNO' -dissolve RTNO copy-fields=RTNO -rename-fields route=RTNO \
  -each 'ghost=false' -simplify 20% -o precision=0.00001 raw/hwy_clean.geojson

npx -y mapshaper raw/bike_ridot.geojson \
  -each 'kind = (TYPE=="BIKE LANES"||TYPE=="LOCAL BIKE ROUTE") ? "lane" : "path"; name = PROJ_NAME' \
  -filter-fields kind,name -o raw/bike_ridot_clean.geojson
npx -y mapshaper raw/osm.geojson -filter '$.type=="polyline"' \
  -each 'kind = highway=="cycleway" ? "path" : "lane"; name = name || ""; osm = true' \
  -filter-fields kind,name,osm -o raw/bike_osm_clean.geojson
npx -y mapshaper raw/bike_ridot_clean.geojson raw/bike_osm_clean.geojson combine-files \
  -merge-layers force -o precision=0.00001 data/bike.geojson

# keep the hand-traced removed I-195 alignment from the existing file
node -e '
const fs=require("fs");
const old=JSON.parse(fs.readFileSync("data/highways.geojson"));
const neu=JSON.parse(fs.readFileSync("raw/hwy_clean.geojson"));
neu.features.push(...old.features.filter(f=>f.properties.ghost));
fs.writeFileSync("data/highways.geojson",JSON.stringify(neu));'
echo "✓ data/ updated"
