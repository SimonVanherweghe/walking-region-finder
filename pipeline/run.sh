#!/usr/bin/env bash
# Rebuilds public/data from the open sources. Streams about 25 GB, takes roughly 20 minutes on
# 4 cores, needs 12 GB of memory and 4 GB of disk.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p work/dl/wa work/dl/atc work/dl/signed work/out && cd work
[ -d venv ] || { python3 -m venv venv; venv/bin/pip install -q -r ../requirements.txt; }
npm pack -s world-atlas@2.0.2 && tar xzf world-atlas-2.0.2.tgz -C dl/wa
npm pack -s all-the-cities@3.1.0 && tar xzf all-the-cities-3.1.0.tgz -C dl/atc
curl -sSfL https://raw.githubusercontent.com/Jonty/airline-route-data/main/airline_routes.json -o dl/routes.json
curl -sSfL https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv -o dl/airports.csv
curl -sSf https://geodata-eu-central-1-kontur-public.s3.amazonaws.com/kontur_datasets/kontur_population_20231101_r6.gpkg.gz | gunzip > dl/k6
curl -sSf https://geodata-eu-central-1-kontur-public.s3.amazonaws.com/kontur_datasets/kontur_population_20231101.gpkg.gz | gunzip > dl/k8
curl -sSfG https://www.juntadeandalucia.es/medioambiente/mapwms/REDIAM_Equipamientos_Uso_Publico_Andalucia -d service=WFS -d request=GetFeature -d version=1.1.0 \
  -d typename=senderos --data-urlencode 'outputFormat=application/json; subtype=geojson' -o dl/signed/andalusia.json
py() { echo "== $*"; ../work/venv/bin/python "../$1.py" "${@:2}"; }
py grid                                                              # H3 hexagons over Europe
py finegrid                                                          # 49 smaller hexagons in each
py idx theme=transportation/type=segment theme=places/type=place     # which parts of Overture we need
py osmrel & py wx & py dem & for _ in 1 2 3; do wait -n; done        # marked routes, climate, terrain
py signed                                                            # official trails that OpenStreetMap lacks
py seg                                                               # every road and path segment
py places
py stays                                                             # clean, count and list hotels and restaurants
py agg                                                               # trail density and loops
py road                                                              # drive times from airports
py villages
py geo
py assemble
py fine                                                              # detail files for zooming in
