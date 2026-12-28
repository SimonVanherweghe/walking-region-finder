# Walking region finder

An interactive map of Europe that scores 27,372 hexagons (about 250 km² each) as walking regions.
You switch layers on, set the range you like, and the map runs from red ("doesn't suit you") to teal ("suits you").
It is a static front-end (Vite, Svelte 5, TypeScript, MapLibre GL). There is no server and no API key.

```bash
npm install
npm run dev      # development
npm run build    # type-check and build to dist/, host it anywhere
npm test         # unit tests
npm run test:e2e # browser tests (first time: npx playwright install chromium)
```

The browser tests in `e2e/` run on a small fictional dataset, `test/mockWorld.ts`: five regions that each match one preset exactly.
One smoke test uses the real data. Requests to other sites are stubbed.

Live at https://donebysimon.be/walking-region-finder/. Every push to `main` is tested and deployed by `.github/workflows/deploy.yml`.

## How the score works

- Inside your range a layer scores 100. Outside it, the score fades to 0 over a quarter of the slider.
- The heatmap is the average of all layers that are on, weighted 1, 2 or 3 (low, normal, high).
- "Must have" removes regions outside the range altogether.

**Loops** count how many independent circuits the path graph contains (edges - nodes + connected parts), per 100 km².
One long-distance trail scores 0. Every extra link between trails adds one. Paths in built-up areas are left out
unless they are part of a marked route.

**Drive times** are shortest paths over the real road network (motorway to tertiary, plus ferries) from every airport with
scheduled flights, up to 4 hours. All airports in reach are stored per hexagon, so the airline and origin filters give the
nearest airport that actually matches.

## Detail when you zoom in

From zoom level 7 the map switches to hexagons of about 5 km², 49 per region. They come in small files (`public/data/fine`, one per
H3 resolution 3 cell) that load only for the area in view.

- Height, steepness and drive time are those of the small hexagon itself. Temperature is corrected for its altitude.
- Loops and people are counted over the hexagon and its six neighbours, so a loop does not have to fit in 5 km².
- Hotels, restaurants and the valley-to-summit climb look 9 km around: a circle about as large as a region, so the sliders mean the same at every zoom level.
- Sun and rain have no finer detail: the source grid is 28 km.

## Hotels and restaurants

Opening a region or hexagon loads the names behind the counts (`public/data/places`, one file per H3 resolution 4 cell).
`pipeline/stays.py` drops listings Overture is less than 60% sure about, bakeries, sweet shops and misfiled businesses, and merges
doubles: names that match apart from words like "hotel", close together (further apart when the name is rare). Some mistakes remain.

"Find similar regions" in a region's details compares it with all others on every layer, for the chosen months. `src/similar.ts` holds
how much each layer counts and how far apart two values may be. `pipeline/villages.py` counts the villages.

By default only hotels count; a checkbox in the Hotels layer adds B&Bs, guest houses, hostels and holiday homes. A place is a hotel when its name says so
or it belongs to a known chain, or when Overture files it as a hotel and the name does not suggest something else.

## Data

| Layer | Source |
| --- | --- |
| Terrain | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), zoom 10 |
| Weather | ERA5 1990-2019 climatology from [WeatherBench 2](https://weatherbench2.readthedocs.io/) (Copernicus) |
| Marked routes | OpenStreetMap planet, 21 Dec 2026 (ODbL) |
| Official trails in the nature areas of Andalusia | [REDIAM, Junta de Andalucía](https://portalrediam.cica.es/geonetwork/srv/api/records/e6f9aac9-eadb-4cdf-888d-a04c68909f34), Oct 2026 (CC BY 4.0). `pipeline/signed.py` marks the mapped paths they follow |
| Paths, roads, hotels, restaurants | [Overture Maps](https://overturemaps.org) 2026-12-16 |
| Population | [Kontur Population](https://data.humdata.org/dataset/kontur-population-dataset) 2023, GeoNames |
| Airports and airlines | [OurAirports](https://ourairports.com/data/), [airline-route-data](https://github.com/Jonty/airline-route-data) |
| Coastlines | Natural Earth |

Estimates to know about:

- Sun hours come from day length and cloud cover (FAO-24 table). Rain days of 1 mm or more are fitted from the ERA5 wet-day statistics and run higher than station counts.
- Temperatures are corrected to the hexagon's mean altitude with 6 °C per km.
- Slope is measured at roughly 100 m resolution.
- Drive times ignore traffic.

`pipeline/run.sh` rebuilds everything in `public/data`. The release dates are set in `pipeline/idx.py`, `osmrel.py` and `assemble.py`;
Overture only keeps recent releases online, so update that one first.

The "Topo map" and "Trails" switches load tiles from OpenTopoMap and Waymarked Trails, which are run by volunteers. For a busy public site, use your own tile provider.
