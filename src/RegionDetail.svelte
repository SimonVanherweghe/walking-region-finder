<script lang="ts">
  import { cellToLatLng } from 'h3-js';
  import { CRITERIA, labelOf, matchAirports, routeMatches, hm, int, type Context, type Settings } from './criteria';
  import PlaceList from './PlaceList.svelte';
  import { placesAt, type Place } from './places';
  import { onDestroy } from 'svelte';
  import { rampColor, rampInk } from './ramp';
  import type { Dataset } from './data';
  import { cooler, minutesTo, type Spot } from './fine';
  let { d, cell, spot, score, ctx, settings, values, units, chip, like, onsimilar, onclose, onregion, onplaces }: {
    d: Dataset; cell: number; spot: Spot | null; score: number; ctx: Context; settings: Settings;
    values: Record<string, number>; units: Record<string, number>;
    /** Match 0..1 of a layer at a slider position. */
    chip: (id: string, unit: number) => number;
    /** The region this one is compared with, if any. */
    like: { name: string; values: Record<string, number> } | null;
    onsimilar: () => void; onclose: () => void; onregion: () => void; onplaces: (p: Place[]) => void;
  } = $props();
  const MONTHS = 'JFMAMJJASOND';
  const ll = $derived(cellToLatLng(spot ? spot.tile.cells[spot.row] : d.ids[cell]));
  const climate = $derived([
    { label: 'Temperature', unit: '°C', k: 't', lo: -10, hi: 30, dp: 0 },
    { label: 'Sun per day', unit: 'h', k: 's', lo: 0, hi: 14, dp: 1 },
    { label: 'Rain days', unit: 'days', k: 'r', lo: 0, hi: 25, dp: 0 },
  ].map((c) => {
    const v = Array.from({ length: 12 }, (_, m) => d.get(c.k + m, cell) - (spot && c.k === 't' ? cooler(d, spot) : 0));
    return { ...c, v, avg: ctx.months.reduce((t, m) => t + v[m], 0) / ctx.months.length };
  }));
  const airports = $derived.by(() => {
    const ok = matchAirports(d, ctx), a = d.airports, { apoff, apidx, apmin, apkm } = d.raw, out = [];
    for (let k = apoff[cell]; k < apoff[cell + 1]; k++) {
      const i = apidx[k], min = spot ? minutesTo(spot, k - apoff[cell]) : apmin[k];
      if (!ok[i] || Number.isNaN(min)) continue;
      const routes = a.routes[i].filter((r) => routeMatches(r, ctx));
      const lines = new Set<string>();
      for (const r of routes) for (const x of r.slice(1)) if (!ctx.airlines.length || ctx.airlines.includes(x)) lines.add(a.airlines[x]);
      out.push({ name: a.name[i], iata: a.iata[i], min, km: spot ? 0 : apkm[k], n: routes.length, lines: [...lines].sort() });
    }
    return out.sort((x, y) => x.min - y.min).slice(0, 5);
  });
  const town = $derived(d.raw.bigidx[cell]);
  const facts = $derived([
    ['Marked trails', `${d.get('markkm', cell).toFixed(2)} km per km²`],
    ['All paths and tracks', `${d.get('pathkm', cell).toFixed(2)} km per km²`],
    ['Terrain steeper than 20°', `${Math.round(d.get('steep', cell))}%`],
    ['Average altitude', `${int(d.get('mean', cell))} m`],
    ['Campsites', int(d.get('camps', cell))],
    ...(town < 65535 ? [['Biggest town nearby', `${d.towns.n[town]} (${int(d.towns.p[town])})`]] : []),
  ]);
  const id = $derived(spot ? spot.tile.cells[spot.row] : d.ids[cell]);
  let places = $state.raw<Place[] | null>(null);
  let failed = $state(false);
  const listed = $derived(places && (ctx.onlyHotels ? places.filter((p) => p.group !== 'stays') : places));
  $effect(() => onplaces(listed ?? []));
  $effect(() => {
    const now = id;
    places = null; failed = false;
    if (d.meta.places) placesAt(d, now, !!spot).then((p) => { if (now === id) places = p; }, () => { if (now === id) failed = true; });
  });
  onDestroy(() => onplaces([]));
  const at = $derived(`11/${ll[0].toFixed(4)}/${ll[1].toFixed(4)}`);
</script>

<section aria-label="Region details">
  <header>
    <div><h2>{d.placeName(cell)}</h2><p>{d.country(cell)}</p></div>
    <button onclick={onclose}>Back to list</button>
  </header>
  {#if spot}<p class="dim spot">This spot, about 5 km². <button onclick={onregion}>Show the whole region</button></p>{/if}
  {#if score >= 0}
    <p class="score"><b class="num" style:background={rampColor(score)} style:color={rampInk(score)}>{Math.round(score * 100)}</b> {like ? `out of 100 similar to ${like.name}` : 'out of 100 on your selected layers'}</p>
  {:else}
    <p class="score">Ruled out by one of your must-haves.</p>
  {/if}

  <button class="similar" onclick={onsimilar}>Find similar regions</button>

  <h3>{like ? `Compared with ${like.name}` : 'How it compares'}</h3>
  {#if like}<p class="dim">In brackets: {like.name}.</p>{/if}
  <ul class="rows">
    {#each CRITERIA as c (c.id)}
      {@const v = values[c.id]}
      {@const m = chip(c.id, units[c.id])}
      {@const text = (x: number) => (Number.isNaN(x) ? 'none in 4 h' : c.format(x))}
      <li class:off={!like && !settings[c.id].on}>
        <span>{labelOf(c, ctx)}{spot && c.near ? ` ${c.near}` : ''}</span><span class="num">{text(v)}{#if like}{' '}<small>({text(like.values[c.id])})</small>{/if}</span>
        {#if like || settings[c.id].on}<i style:background={rampColor(m)} style:color={rampInk(m)} class="num">{Math.round(m * 100)}</i>{:else}<i class="none">off</i>{/if}
      </li>
    {/each}
  </ul>

  <h3>Climate by month</h3>
  {#each climate as c (c.k)}
    <figure>
      <figcaption>{c.label}<b class="num">{c.avg.toFixed(c.dp)} {c.unit}</b></figcaption>
      <div class="bars">
        {#each c.v as v, m (m)}
          <div class:sel={ctx.months.includes(m)} title="{c.label}: {v.toFixed(c.dp)} {c.unit}">
            <span style:height="{Math.max(3, ((v - c.lo) / (c.hi - c.lo)) * 100)}%"></span><em>{MONTHS[m]}</em>
          </div>
        {/each}
      </div>
    </figure>
  {/each}

  <h3>Airports by car</h3>
  {#each airports as a (a.iata)}
    <div class="air">
      <b>{a.name} ({a.iata})</b><span class="num">{hm(a.min)}{a.km ? `, ${a.km} km` : ''}</span>
      <p>{ctx.origins.length ? '' : `${a.n} destinations. `}{a.lines.slice(0, 6).join(', ')}{a.lines.length > 6 ? ` and ${a.lines.length - 6} more` : ''}</p>
    </div>
  {:else}
    <p class="dim">No airport within a 4-hour drive matches your flight filters.</p>
  {/each}

  {#if d.meta.places}
    {#if listed}
      {#key id}<PlaceList title={ctx.onlyHotels ? 'Hotels' : 'Places to stay'} groups={['hotels', 'stays']} places={listed} small={!!spot} /><PlaceList title="Restaurants" groups={['food']} places={listed} small={!!spot} />{/key}
    {:else}<p class="dim places" role="status">{failed ? 'The hotels and restaurants could not be loaded.' : 'Loading hotels and restaurants'}</p>{/if}
  {/if}

  <h3>{spot ? 'More about the region around it' : 'More about this region'}</h3>
  <dl>{#each facts as [k, v] (k)}<div><dt>{k}</dt><dd class="num">{v}</dd></div>{/each}</dl>
  <p class="links">
    <a href="https://hiking.waymarkedtrails.org/#?map={at}" target="_blank" rel="noopener">Marked trails here</a>
    <a href="https://www.openstreetmap.org/#map={at}" target="_blank" rel="noopener">OpenStreetMap</a>
    <a href="https://www.google.com/maps/@{ll[0].toFixed(4)},{ll[1].toFixed(4)},11z" target="_blank" rel="noopener">Google Maps</a>
  </p>
</section>

<style>
  section { padding: 16px; }
  header { display: flex; gap: 12px; justify-content: space-between; align-items: start; }
  h2 { font-size: 26px; line-height: 1.1; overflow-wrap: anywhere; }
  h3 { font-size: 16px; margin: 22px 0 6px; }
  header p, .dim { color: var(--dim); }
  .similar { border: 1px solid var(--dim); background: none; border-radius: 4px; min-height: 40px; padding: 4px 12px 2px; margin-top: 12px; font-size: 14px; }
  .rows small { color: var(--dim); font-size: 13px; }
  header button { flex: none; border: 1px solid var(--dim); background: none; border-radius: 4px; height: 40px; padding: 0 12px; font-size: 14px; }
  .places { margin-top: 22px; }
  .spot { margin-top: 8px; font-size: 15px; }
  .spot button { border: 0; background: none; padding: 6px 0; color: var(--good); text-decoration: underline; }
  .score { margin-top: 10px; display: flex; align-items: center; gap: 10px; }
  .score b { font-size: 26px; line-height: 1; padding: 9px 10px 5px; border-radius: 4px; }
  ul { list-style: none; margin: 0; padding: 0; }
  .rows li { display: grid; grid-template-columns: 1fr auto 40px; gap: 10px; align-items: center; padding: 4px 0; border-bottom: 1px solid var(--line); font-size: 15px; }
  .rows li.off { color: var(--dim); }
  .rows i { font-style: normal; font-size: 13px; text-align: center; border-radius: 3px; padding: 3px 0 1px; }
  figure { margin: 0 0 12px; }
  figcaption { display: flex; justify-content: space-between; font-size: 14px; margin-bottom: 4px; }
  .bars { display: grid; grid-template-columns: repeat(12, 1fr); gap: 2px; }
  .bars div { height: 58px; display: flex; flex-direction: column; justify-content: flex-end; }
  .bars span { display: block; background: light-dark(#c9cbc0, #4c5149); border-radius: 3px 3px 0 0; }
  .bars em { font-style: normal; font-size: 13px; text-align: center; color: var(--dim); line-height: 1.3; }
  .bars .sel span { background: var(--good); }
  .bars .sel em { color: var(--ink); font-weight: 700; }
  .bars div { padding: 0; }
  .bars span { flex: 0 1 auto; max-height: 40px; }
  .air { display: grid; grid-template-columns: 1fr auto; gap: 0 10px; padding: 6px 0; border-bottom: 1px solid var(--line); font-size: 15px; }
  .air p { grid-column: 1 / -1; color: var(--dim); font-size: 14px; }
  dl { margin: 0; font-size: 15px; }
  dl div { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; }
  dt { color: var(--dim); } dd { margin: 0; text-align: right; }
  .links { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 14px; font-size: 15px; }
  a { color: var(--good); padding: 6px 0; }
</style>
