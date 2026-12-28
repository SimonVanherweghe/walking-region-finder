import { Map as MlMap, NavigationControl, ScaleControl, AttributionControl, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { latLngToCell, cellToBoundary } from 'h3-js';
import type { Dataset } from './data';
import type { Place } from './places';
import { FINE_ZOOM, FineStore, regionOf, spotAt, type Spot, type Tile } from './fine';
import { HeatLayer } from './heatLayer';

setWorkerUrl(new URL(workerUrl, document.baseURI).href);

/** The published preview may not load tiles from other sites, so it has no online maps. */
export const ONLINE = import.meta.env.MODE !== 'artifact';

/** Shown at the start. */
const HOME: [[number, number], [number, number]] = [[-11, 35.5], [30, 60]];
const FONT = ['Overpass Variable', 'Overpass', 'sans-serif'];
const LIGHT = { sea: '#c3d8dd', off: '#dfe0da', border: '#4b4f48', ink: '#1b1d18', halo: 'rgba(255,255,255,.85)', bright: 1 };
const DARK = { sea: '#101a1e', off: '#24272a', border: '#0b0d0d', ink: '#f7f7f0', halo: 'rgba(12,14,14,.85)', bright: 0.45 };
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

export interface MapHandlers {
  /** `spot` is the fine cell under the pointer, once detail is loaded there. */
  hover(cell: number, spot: Spot | null, x: number, y: number): void;
  leave(): void;
  pick(cell: number, spot: Spot | null): void;
  /** Middle of the map, and metres from there to the nearest edge. */
  view(lat: number, lng: number, metres: number): void;
  /** Detail to draw: empty when zoomed out. */
  detail(tiles: Tile[], state: 'off' | 'loading' | 'on' | 'failed'): void;
}

export class RegionMap {
  readonly map: MlMap;
  readonly heat = new HeatLayer('heat');
  readonly fine = new HeatLayer('heat-fine');
  private store: FineStore;
  private tiles: Tile[] = [];
  readonly ready: Promise<void>;
  private at: Map<string, number>;
  private detail = false;

  constructor(el: HTMLElement, private d: Dataset, pos: Float32Array, private on: MapHandlers) {
    this.at = new Map(d.ids.map((id, i) => [id, i]));
    this.store = new FineStore(d, pos);
    this.heat.setCells([{ id: 'all', cells: d.ids }]);
    this.heat.opacity = this.fine.opacity = (z) => (this.detail ? Math.max(0.12, 0.72 - Math.max(0, z - 7) * 0.17) : 0.8);
    const css = getComputedStyle(el);
    const c = css.getPropertyValue('--map').trim() === 'dark' ? DARK : LIGHT;
    const t = d.towns;
    const relief = new URL(`${import.meta.env.BASE_URL}data/relief.webp`, document.baseURI).href;
    const style: StyleSpecification = {
      version: 8,
      sources: {
        geo: { type: 'geojson', data: d.geo, tolerance: 0.2 },
        relief: { type: 'image', url: relief, coordinates: d.meta.relief as never },
        towns: { type: 'geojson', data: fc(t.n.map((n, i) => ({ type: 'Feature', properties: { n, p: t.p[i] }, geometry: { type: 'Point', coordinates: [t.x[i], t.y[i]] } })).filter((f) => f.properties.p >= 20000) as GeoJSON.Feature[]) },
        airports: { type: 'geojson', data: fc([]) },
        sel: { type: 'geojson', data: fc([]) },
        places: { type: 'geojson', data: fc([]) },
        hover: { type: 'geojson', data: fc([]) },
        ...(ONLINE && {
          topo: { type: 'raster', tileSize: 256, maxzoom: 17, tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), attribution: '© <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' },
          trails: { type: 'raster', tileSize: 256, maxzoom: 18, tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'], attribution: '© <a href="https://hiking.waymarkedtrails.org">Waymarked Trails</a>' },
        } as StyleSpecification['sources']),
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': c.sea } },
        { id: 'relief', type: 'raster', source: 'relief', paint: { 'raster-brightness-max': c.bright, 'raster-fade-duration': 0 } },
        ...(ONLINE ? [{ id: 'topo', type: 'raster' as const, source: 'topo', layout: { visibility: 'none' as const } }] : []),
        // Not fully opaque: MapLibre draws opaque fills first, which would put them under the heat layer.
        { id: 'sea', type: 'fill', source: 'geo', filter: ['==', ['get', 'k'], 'sea'], paint: { 'fill-color': c.sea, 'fill-opacity': 0.999 } },
        { id: 'off', type: 'fill', source: 'geo', filter: ['==', ['get', 'k'], 'off'], paint: { 'fill-color': c.off, 'fill-opacity': 0.999 } },
        { id: 'coast', type: 'line', source: 'geo', filter: ['==', ['get', 'k'], 'sea'], paint: { 'line-color': c.border, 'line-width': 0.6, 'line-opacity': 0.5 } },
        { id: 'border', type: 'line', source: 'geo', filter: ['==', ['get', 'k'], 'border'], paint: { 'line-color': c.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 8, 1.6], 'line-opacity': 0.75 } },
        ...(ONLINE ? [{ id: 'trails', type: 'raster' as const, source: 'trails', layout: { visibility: 'none' as const } }] : []),
        { id: 'hover', type: 'line', source: 'hover', paint: { 'line-color': c.ink, 'line-width': 1.5 } },
        { id: 'sel-c', type: 'line', source: 'sel', paint: { 'line-color': '#15160f', 'line-width': 6 } },
        { id: 'sel', type: 'line', source: 'sel', paint: { 'line-color': '#ffd21f', 'line-width': 3 } },
        { id: 'places', type: 'circle', source: 'places', minzoom: 7, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 1.6, 10, 3.5, 14, 6], 'circle-color': ['match', ['get', 'g'], 'food', '#d9730d', '#1d4f91'], 'circle-stroke-color': '#fff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 7, 0.4, 10, 1.2] } },
        {
          id: 'towns', type: 'symbol', source: 'towns',
          filter: ['>=', ['get', 'p'], ['step', ['zoom'], 900000, 5, 250000, 6, 90000, 7, 20000]],
          layout: { 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['get', 'p'], 20000, 12, 2000000, 16], 'symbol-sort-key': ['-', 0, ['get', 'p']], 'text-padding': 6 },
          paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
        },
        { id: 'air', type: 'circle', source: 'airports', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 1.6, 5, 3, 8, 6], 'circle-color': '#ffd21f', 'circle-stroke-color': '#15160f', 'circle-stroke-width': 1.2 } },
        { id: 'air-l', type: 'symbol', source: 'airports', minzoom: 5.5, layout: { 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 12, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'symbol-sort-key': ['-', 0, ['get', 'r']] }, paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      ],
    };
    this.map = new MlMap({
      container: el, style, attributionControl: false, dragRotate: false, pitchWithRotate: false, minZoom: 2.2, maxZoom: ONLINE ? 15 : 10,
      bounds: HOME, fitBoundsOptions: { padding: 8 }, maxBounds: [[-85, 12], [100, 78]],
      canvasContextAttributes: { antialias: true },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(new ScaleControl(), 'bottom-right');
    this.map.addControl(new AttributionControl({ compact: true, customAttribution: '© OpenStreetMap contributors, Overture Maps, Copernicus ERA5, GeoNames, Kontur, REDIAM (Junta de Andalucía)' }), 'bottom-right');
    this.map.once('load', () => el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
    this.ready = new Promise((ok) => this.map.once('style.load', () => { this.map.addLayer(this.heat, 'sea'); this.map.addLayer(this.fine, 'sea'); ok(); }));
    this.map.on('moveend', () => { this.refine(); this.tellView(); });
    this.map.on('resize', () => this.tellView());
    this.map.once('load', () => this.tellView());
    this.map.on('mousemove', (e) => {
      const { cell, spot } = this.cellUnder(e.lngLat);
      this.map.getCanvas().style.cursor = cell >= 0 ? 'pointer' : '';
      this.outline('hover', this.idOf(cell, spot));
      if (cell >= 0) on.hover(cell, spot, e.point.x, e.point.y); else on.leave();
    });
    this.map.on('mouseout', () => { this.outline('hover', null); on.leave(); });
    this.map.on('click', (e) => { const { cell, spot } = this.cellUnder(e.lngLat); if (cell >= 0) on.pick(cell, spot); });
  }

  private last: Record<string, string | null> = {};
  private cellUnder({ lat, lng }: { lat: number; lng: number }) {
    const spot = spotAt(this.tiles, lat, lng);
    return { spot, cell: spot ? regionOf(spot) : this.at.get(latLngToCell(lat, lng, 5)) ?? -1 };
  }
  idOf(cell: number, spot: Spot | null) { return spot ? spot.tile.cells[spot.row] : cell >= 0 ? this.d.ids[cell] : null; }

  private asked = 0;
  private tellView() {
    const { clientWidth: w, clientHeight: h } = this.map.getContainer(), mid = this.map.unproject([w / 2, h / 2]);
    this.on.view(mid.lat, mid.lng, mid.distanceTo(this.map.unproject(w < h ? [w, h / 2] : [w / 2, h])));
  }

  /** Load and show the detail for the current view, or go back to whole regions. */
  private async refine() {
    const ask = ++this.asked;
    const show = (tiles: Tile[], state: 'off' | 'loading' | 'on' | 'failed') => { this.tiles = tiles; this.on.detail(tiles, state); };
    if (!this.d.meta.fine || this.map.getZoom() < FINE_ZOOM) return show([], 'off');
    const b = this.map.getBounds(), ids = this.store.within(b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
    if (ids.every((id) => this.tiles.some((t) => t.id === id))) return show(this.tiles.filter((t) => ids.includes(t.id)), 'on');
    show(this.tiles, 'loading');
    const got = await Promise.allSettled(ids.map((id) => this.store.load(id)));
    if (ask !== this.asked) return; // moved on meanwhile
    show(got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])), got.some((r) => r.status === 'rejected') ? 'failed' : 'on');
  }

  outline(source: 'hover' | 'sel', cell: string | null) {
    if (this.last[source] === cell) return;
    this.last[source] = cell;
    const ring = cell ? cellToBoundary(cell, true) : [];
    (this.map.getSource(source) as GeoJSONSource | undefined)?.setData(fc(!cell ? [] : [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }]));
  }

  showAirports(ok: Uint8Array | null) {
    const a = this.d.airports;
    const f: GeoJSON.Feature[] = [];
    if (ok) ok.forEach((v, i) => { if (v) f.push({ type: 'Feature', properties: { n: a.iata[i], r: a.routes[i].length }, geometry: { type: 'Point', coordinates: [a.x[i], a.y[i]] } }); });
    (this.map.getSource('airports') as GeoJSONSource | undefined)?.setData(fc(f));
  }

  /** Dots for the hotels and restaurants of whatever is open; hotels on top. */
  showPlaces(p: Place[]) {
    const f = [...p].sort((a, b) => a.group.localeCompare(b.group)).map((x): GeoJSON.Feature => ({ type: 'Feature', properties: { g: x.group }, geometry: { type: 'Point', coordinates: [x.lng, x.lat] } }));
    (this.map.getSource('places') as GeoJSONSource | undefined)?.setData(fc(f));
  }

  fly(lng: number, lat: number) {
    const go = { center: [lng, lat] as [number, number], zoom: Math.max(this.map.getZoom(), 7.5) };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.map.jumpTo(go); else this.map.flyTo({ ...go, duration: 1200 });
  }

  /** Zoom out to all of Europe, to see where the good regions are. */
  overview() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.map.jumpTo(this.map.cameraForBounds(HOME, { padding: 8 })!); else this.map.fitBounds(HOME, { padding: 8, duration: 1200 });
  }

  /** Swap the built-in relief for the online topographic map. */
  setTopo(on: boolean) {
    this.detail = on;
    this.map.setLayoutProperty('topo', 'visibility', on ? 'visible' : 'none');
    for (const id of ['relief', 'sea', 'off', 'coast', 'border', 'towns']) this.map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
  }
  setTrails(on: boolean) { this.map.setLayoutProperty('trails', 'visibility', on ? 'visible' : 'none'); }
}
