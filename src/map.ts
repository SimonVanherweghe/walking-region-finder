import { Map as MlMap, NavigationControl, ScaleControl, AttributionControl, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { latLngToCell, cellToBoundary } from 'h3-js';
import type { Dataset } from './data';
import { HeatLayer } from './heatLayer';

setWorkerUrl(new URL(workerUrl, document.baseURI).href);

/** The published preview may not load tiles from other sites, so it has no online maps. */
export const ONLINE = import.meta.env.MODE !== 'artifact';

const FONT = ['Overpass Variable', 'Overpass', 'sans-serif'];
const LIGHT = { sea: '#c3d8dd', off: '#dfe0da', border: '#4b4f48', ink: '#1b1d18', halo: 'rgba(255,255,255,.85)', bright: 1 };
const DARK = { sea: '#101a1e', off: '#24272a', border: '#0b0d0d', ink: '#f7f7f0', halo: 'rgba(12,14,14,.85)', bright: 0.45 };
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

export interface MapHandlers { hover(cell: number, x: number, y: number): void; leave(): void; pick(cell: number): void }

export class RegionMap {
  readonly map: MlMap;
  readonly heat: HeatLayer;
  readonly ready: Promise<void>;
  private at: Map<string, number>;
  private detail = false;

  constructor(el: HTMLElement, private d: Dataset, on: MapHandlers) {
    this.at = new Map(d.ids.map((id, i) => [id, i]));
    this.heat = new HeatLayer(d.ids);
    this.heat.opacity = (z) => (this.detail ? Math.max(0.12, 0.72 - Math.max(0, z - 7) * 0.17) : 0.8);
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
      bounds: [[-11, 35.5], [30, 60]], fitBoundsOptions: { padding: 8 }, maxBounds: [[-85, 12], [100, 78]],
      canvasContextAttributes: { antialias: true },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(new ScaleControl(), 'bottom-right');
    this.map.addControl(new AttributionControl({ compact: true, customAttribution: '© OpenStreetMap contributors, Overture Maps, Copernicus ERA5, GeoNames, Kontur' }), 'bottom-right');
    this.map.once('load', () => el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
    this.ready = new Promise((ok) => this.map.once('style.load', () => { this.map.addLayer(this.heat, 'sea'); ok(); }));
    this.map.on('mousemove', (e) => {
      const i = this.cellAt(e.lngLat.lat, e.lngLat.lng);
      this.map.getCanvas().style.cursor = i >= 0 ? 'pointer' : '';
      this.outline('hover', i);
      if (i >= 0) on.hover(i, e.point.x, e.point.y); else on.leave();
    });
    this.map.on('mouseout', () => { this.outline('hover', -1); on.leave(); });
    this.map.on('click', (e) => { const i = this.cellAt(e.lngLat.lat, e.lngLat.lng); if (i >= 0) on.pick(i); });
  }

  private last: Record<string, number> = {};
  private cellAt(lat: number, lng: number) { return this.at.get(latLngToCell(lat, lng, 5)) ?? -1; }

  outline(source: 'hover' | 'sel', cell: number) {
    if (this.last[source] === cell) return;
    this.last[source] = cell;
    const ring = cell < 0 ? [] : cellToBoundary(this.d.ids[cell], true);
    (this.map.getSource(source) as GeoJSONSource | undefined)?.setData(fc(cell < 0 ? [] : [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }]));
  }

  showAirports(ok: Uint8Array | null) {
    const a = this.d.airports;
    const f: GeoJSON.Feature[] = [];
    if (ok) ok.forEach((v, i) => { if (v) f.push({ type: 'Feature', properties: { n: a.iata[i], r: a.routes[i].length }, geometry: { type: 'Point', coordinates: [a.x[i], a.y[i]] } }); });
    (this.map.getSource('airports') as GeoJSONSource | undefined)?.setData(fc(f));
  }

  fly(lng: number, lat: number) {
    const go = { center: [lng, lat] as [number, number], zoom: Math.max(this.map.getZoom(), 6.8) };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.map.jumpTo(go); else this.map.flyTo({ ...go, duration: 1200 });
  }

  /** Swap the built-in relief for the online topographic map. */
  setTopo(on: boolean) {
    this.detail = on;
    this.map.setLayoutProperty('topo', 'visibility', on ? 'visible' : 'none');
    for (const id of ['relief', 'sea', 'off', 'coast', 'border', 'towns']) this.map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
  }
  setTrails(on: boolean) { this.map.setLayoutProperty('trails', 'visibility', on ? 'visible' : 'none'); }
}
