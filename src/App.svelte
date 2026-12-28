<script lang="ts">
  import { komootUrl } from './komoot';
  import { ALIKE_IDS, MAIN, alike, similarity } from './similar';
  import { onMount, untrack } from 'svelte';
  import { loadData, type Dataset } from './data';
  import { CRITERIA, PRESETS, byId, toUnit, fromUnit, combine, matchAirports, matchUnit, labelOf, stayColumn, type Context, type Group, type Settings } from './criteria';
  import { neighbours, topRegions } from './regions';
  import { rampColor, rampCss } from './ramp';
  import type { RegionMap } from './map';
  import { fineValues, PER_REGION, type Spot, type Tile } from './fine';
  import RangeSlider from './RangeSlider.svelte';
  import PickMany from './PickMany.svelte';
  import RegionDetail from './RegionDetail.svelte';
  import { cellToLatLng } from 'h3-js';

  const ONLINE = import.meta.env.MODE !== 'artifact';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const GROUPS = [...new Set(CRITERIA.map((c) => c.group))] as Group[];
  const KEY = 'walking-region-finder-1';

  function saved() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (!s || !Array.isArray(s.ctx?.months) || !s.ctx.months.length) return null;
      const base = structuredClone(PRESETS[0].settings);
      for (const c of CRITERIA) Object.assign(base[c.id], s.settings?.[c.id]);
      const months = (s.ctx.months as unknown[]).filter((m): m is number => Number.isInteger(m) && (m as number) >= 0 && (m as number) < 12);
      if (!months.length) return null;
      const names = (x: unknown) => (Array.isArray(x) ? x as string[] : []);
      return { settings: base, ctx: { months, airlines: names(s.ctx.airlines), origins: names(s.ctx.origins), minDestinations: s.ctx.minDestinations === 1 ? 1 : 5, onlyHotels: s.ctx.onlyHotels !== false } };
    } catch { return null; }
  }
  const start = saved();

  let settings = $state<Settings>(start?.settings ?? structuredClone(PRESETS[0].settings));
  let ctx = $state<Context>({ months: start?.ctx.months ?? [...PRESETS[0].months], airlines: [], origins: [], minDestinations: start?.ctx.minDestinations ?? 5, onlyHotels: start?.ctx.onlyHotels ?? true });
  let d = $state.raw<Dataset | null>(null);
  let progress = $state(0);
  let error = $state('');
  let solo = $state('');
  let smooth = $state(true);
  let topo = $state(false);
  let trails = $state(false);
  let komoot = $state('');
  /** `spot` is set when a small hexagon is meant instead of the whole region. */
  interface Target { i: number; spot: Spot | null }
  let picked = $state.raw<Target | null>(null);
  /** The region or small hexagon that others are compared with. */
  let like = $state.raw<Target | null>(null);
  let hover = $state.raw<(Target & { x: number; y: number }) | null>(null);
  let tiles = $state.raw<Tile[]>([]);
  let detail = $state<'off' | 'loading' | 'on' | 'failed'>('off');
  let mapEl: HTMLDivElement;
  let map = $state.raw<RegionMap | null>(null);
  let near: Int32Array = new Int32Array(), pos: Float32Array = new Float32Array();

  onMount(async () => {
    try {
      const [data, { RegionMap }] = await Promise.all([loadData((p) => (progress = p)), import('./map')]);
      near = neighbours(data.ids);
      pos = new Float32Array(data.count * 2);
      data.ids.forEach((id, i) => { const [y, x] = cellToLatLng(id); pos[i * 2] = x; pos[i * 2 + 1] = y; });
      if (start) {
        // stored by code, so a data refresh cannot silently point at another airline or airport
        ctx.airlines = start.ctx.airlines.map((n) => data.airports.airlines.indexOf(n)).filter((i) => i >= 0);
        ctx.origins = start.ctx.origins.map((n) => data.airports.iata.indexOf(n)).filter((i) => i >= 0);
      }
      d = data;
      const m = new RegionMap(mapEl, data, pos, {
        hover: (i, spot, x, y) => (hover = { i, spot, x, y }), leave: () => (hover = null), pick: (i, spot) => (picked = { i, spot }),
        view: (lat, lng, metres) => (komoot = komootUrl(lat, lng, metres)),
        detail: (t, state) => { if (t.length || tiles.length) tiles = t; detail = state; },
      });
      await m.ready;
      map = m;
    } catch (e) { error = e instanceof Error ? e.message : String(e); }
  });

  // Real values per layer; each group only recomputes when its own inputs change.
  const fixed = $derived(d && Object.fromEntries(CRITERIA.filter((c) => !c.needs).map((c) => [c.id, c.values(d!, untrack(() => ctx))])));
  const weather = $derived.by(() => { const c = { ...ctx, months: [...ctx.months] }; return d && Object.fromEntries(CRITERIA.filter((x) => x.needs === 'months').map((x) => [x.id, x.values(d!, c)])); });
  const sleep = $derived.by(() => { const c = { ...ctx, onlyHotels: ctx.onlyHotels }; return d && { hotels: byId.hotels.values(d, c) }; });
  const flights = $derived.by(() => { const c = { ...ctx, airlines: [...ctx.airlines], origins: [...ctx.origins] }; return d && { drive: byId.drive.values(d, c) }; });
  const values = $derived(d ? ({ ...fixed, ...weather, ...sleep, ...flights } as Record<string, Float32Array>) : null);
  const unitsOf = (v: Record<string, Float32Array> | null) => v && Object.fromEntries(Object.entries(v).map(([k, a]) => [k, a.map((x) => (Number.isNaN(x) ? NaN : toUnit(byId[k], x)))]));
  const uFixed = $derived(unitsOf(fixed)), uWeather = $derived(unitsOf(weather)), uFlights = $derived(unitsOf(flights)), uSleep = $derived(unitsOf(sleep));
  const units = $derived(uFixed && ({ ...uFixed, ...uWeather, ...uSleep, ...uFlights } as Record<string, Float32Array>));
  const hists = $derived(units && Object.fromEntries(Object.entries(units).map(([k, a]) => {
    const h = new Array(36).fill(0);
    for (const x of a) if (!Number.isNaN(x)) h[Math.min(35, Math.floor(x * 36))]++;
    // square root: rare values stay visible next to the common ones
    const top = Math.sqrt(Math.max(...h));
    return [k, h.map((n) => Math.sqrt(n) / top)];
  })));

  const onIds = $derived(CRITERIA.filter((c) => settings[c.id].on).map((c) => c.id));
  const score = $derived.by(() => {
    if (!d || !units) return null;
    return combine(d.count, onIds.map((k) => ({ units: units[k], s: { ...settings[k] } })));
  });
  const column = (id: string) => (id === 'hotels' ? stayColumn(ctx) : id);
  const airportsOk = $derived(d && matchAirports(d, { ...ctx, airlines: [...ctx.airlines], origins: [...ctx.origins] }));
  const likeFacts = $derived(like && d && values && airportsOk ? look(like) : null);
  const alikes = $derived(d && units && likeFacts ? similarity(d.count, units, likeFacts.units) : null);
  const likeName = $derived(like && d ? d.placeName(like.i) : '');
  const drawn = $derived(like ? ALIKE_IDS : onIds);
  // The same again for the small hexagons in view.
  const fineUnits = $derived.by(() => {
    if (!d || !values || !airportsOk || !tiles.length) return null;
    return unitsOf(Object.fromEntries(drawn.map((k) => [k, fineValues(d!, tiles, k, values[k], airportsOk, column(k))])));
  });
  const fineShown = $derived.by(() => {
    if (!fineUnits) return null;
    const land = tiles.flatMap((t) => [...t.raw.land]);
    if (solo && fineUnits[solo]) return fineUnits[solo].map((x, i) => (land[i] ? matchUnit(x, settings[solo].lo, settings[solo].hi) : -1));
    if (likeFacts) return similarity(land.length, fineUnits, likeFacts.units).map((x, i) => (land[i] ? x : -1));
    return combine(land.length, onIds.map((k) => ({ units: fineUnits[k], s: { ...settings[k] } }))).map((x, i) => (land[i] ? x : -1));
  });
  /** Everything the tooltip and the details panel need about one region or one small hexagon. */
  function look(t: Target) {
    const one: [string, Float32Array][] = CRITERIA.map((c) => {
      if (!t.spot) return [c.id, Float32Array.of(values![c.id][t.i])];
      const { tile, row } = t.spot, r = Math.floor(row / PER_REGION);
      const own: Tile = { ...tile, regions: [t.i], minutes: [tile.minutes[r]], cells: tile.cells.slice(r * PER_REGION, (r + 1) * PER_REGION),
        raw: Object.fromEntries(Object.entries(tile.raw).map(([k, a]) => [k, a.subarray(r * PER_REGION, (r + 1) * PER_REGION)])) as Tile['raw'] };
      return [c.id, fineValues(d!, [own], c.id, values![c.id], airportsOk!, column(c.id)).slice(row % PER_REGION, (row % PER_REGION) + 1)];
    });
    const v = Object.fromEntries(one), u = unitsOf(v)!;
    const score = combine(1, onIds.map((k) => ({ units: u[k], s: { ...settings[k] } })))[0];
    const first = (o: Record<string, Float32Array>) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, a[0]])) as Record<string, number>;
    return { values: first(v), units: first(u), score };
  }
  /** How well one layer does: against your range, or against the region you compare with. */
  const chip = (k: string, unit: number) => (likeFacts ? alike(k, unit, likeFacts.units[k]) : matchUnit(unit, settings[k].lo, settings[k].hi));
  const total = (x: { units: Record<string, number>; score: number }) => (likeFacts ? similarity(1, Object.fromEntries(Object.entries(x.units).map(([k, u]) => [k, [u]])), likeFacts.units)[0] : x.score);
  const tip = $derived(hover && d && values && airportsOk ? look(hover) : null);
  const facts = $derived(picked && d && values && airportsOk ? look(picked) : null);
  const shown = $derived(solo && units && d ? units[solo].map((x) => matchUnit(x, settings[solo].lo, settings[solo].hi)) : alikes ?? score);
  const ranked = $derived(alikes ?? score);
  const best = $derived(d && ranked ? topRegions(d, ranked, near, pos, 12, 60, like ? like.i : -1) : []);
  const monthText = $derived([...ctx.months].sort((a, b) => a - b).map((m) => MONTHS[m]).join(', '));
  const preset = $derived(PRESETS.find((p) => p.months.join() === ctx.months.join() && CRITERIA.every((c) => {
    const a = settings[c.id], b = p.settings[c.id];
    return a.on === b.on && (!a.on || (a.lo === b.lo && a.hi === b.hi && a.weight === b.weight && a.must === b.must));
  }))?.id);

  $effect(() => {
    if (!map || !shown) return;
    if (!fineShown) return map.heat.setScores(shown, smooth);
    // leave out the regions that are drawn in detail
    const rest = shown.slice();
    for (const t of tiles) for (const i of t.regions) rest[i] = -1;
    map.heat.setScores(rest, smooth);
  });
  $effect(() => {
    if (!map) return;
    map.fine.setCells(fineShown ? tiles : []);
    if (fineShown) map.fine.setScores(fineShown, smooth);
  });
  $effect(() => { map?.outline('sel', picked && map.idOf(picked.i, picked.spot)); });
  $effect(() => { if (map && d) map.showAirports(settings.drive.on ? matchAirports(d, { ...ctx, airlines: [...ctx.airlines], origins: [...ctx.origins] }) : null); });
  $effect(() => { if (map && ONLINE) map.setTopo(topo); });
  $effect(() => { if (map && ONLINE) map.setTrails(trails); });
  $effect(() => { if (solo && !settings[solo].on) solo = ''; });
  $effect(() => {
    if (!d) return;
    const a = d.airports;
    const s = JSON.stringify({ settings, ctx: { ...ctx, airlines: ctx.airlines.map((i) => a.airlines[i]), origins: ctx.origins.map((i) => a.iata[i]) } });
    try { localStorage.setItem(KEY, s); } catch { /* private mode: settings are just not remembered */ }
  });

  function usePreset(p: (typeof PRESETS)[number]) { settings = structuredClone(p.settings); ctx.months = [...p.months]; solo = ''; like = null; }
  /** Everything as on a first visit. */
  function reset() {
    usePreset(PRESETS[0]);
    Object.assign(ctx, { airlines: [], origins: [], minDestinations: 5, onlyHotels: true });
    picked = null; smooth = true; topo = trails = false;
    map?.overview();
  }
  function month(m: number) {
    if (!ctx.months.includes(m)) ctx.months = [...ctx.months, m];
    else if (ctx.months.length > 1) ctx.months = ctx.months.filter((x) => x !== m);
  }
  function compare() { like = picked; solo = ''; picked = null; map?.overview(); }
  function open(i: number) { picked = { i, spot: null }; map?.fly(pos[i * 2], pos[i * 2 + 1]); }

  const airlineOpts = $derived.by(() => {
    if (!d) return [];
    const n = new Array(d.airports.airlines.length).fill(0);
    for (const rs of d.airports.routes) for (const r of rs) for (const x of r.slice(1)) n[x]++;
    return d.airports.airlines.map((t, value) => ({ value, text: t, find: t, size: n[value] }));
  });
  const originOpts = $derived.by(() => {
    if (!d) return [];
    const a = d.airports, n = new Array(a.iata.length).fill(0);
    for (const rs of a.routes) for (const r of rs) n[r[0]]++;
    return a.iata.map((c, value) => ({ value, text: `${a.name[value]} (${c})`, find: `${a.city[value]} ${c} ${a.name[value]}`, size: n[value] }));
  });
  const flightNote = $derived.by(() => {
    if (!d) return '';
    const n = matchAirports(d, { ...ctx, airlines: [...ctx.airlines], origins: [...ctx.origins] }).reduce((a, b) => a + b, 0);
    return n ? `${n} ${n === 1 ? 'airport matches' : 'airports match'}` : 'No airport matches these filters';
  });

  function rangeText(id: string) {
    const c = byId[id], s = settings[id], a = c.format(fromUnit(c, s.lo)), b = c.format(fromUnit(c, s.hi));
    if (s.lo <= 0 && s.hi >= 1) return 'any';
    return s.lo <= 0 ? `up to ${b}` : s.hi >= 1 ? `${a} or more` : `${a} to ${b}`;
  }
</script>

<div class="app">
  <header><h1>Walking region finder</h1></header>
  <aside class="controls">
    <div class="presets" role="group" aria-label="Start from an example">
      {#each PRESETS as p (p.id)}<button aria-pressed={preset === p.id} onclick={() => usePreset(p)}>{p.label}</button>{/each}
    </div>
    <div class="top">
      {#if like}<p class="help" role="status">Comparing with {likeName}. Dimmed settings have no influence.</p>{/if}
      <button class="reset" onclick={reset}>Reset all</button>
    </div>
    {#each GROUPS as g (g)}
      <section class="group" aria-label={g}>
        <h2>{g}</h2>
        {#if g === 'Weather'}
          <div class="months" role="group" aria-label="Months you want to go">
            {#each MONTHS as m, i (m)}<button aria-pressed={ctx.months.includes(i)} onclick={() => month(i)}>{m}</button>{/each}
          </div>
        {/if}
        {#each CRITERIA.filter((c) => c.group === g) as c (c.id)}
          {@const s = settings[c.id]}
          <div class="layer" class:on={s.on}>
            <label class="switch" class:dimmed={like} inert={!!like} title={c.help}>
              <input id="on-{c.id}" type="checkbox" role="switch" bind:checked={s.on} /><span class="knob"></span>
              <span class="name">{labelOf(c, ctx)}</span>
            </label>
            {#if s.on || (like && (c.id === 'hotels' || c.id === 'drive'))}
              {#if s.on}<span class="range num" class:dimmed={like}>{rangeText(c.id)}</span>{/if}
              <div class="body">
                {#if s.on}<div class:dimmed={like} inert={!!like}><p class="help">{c.help}</p>
                <RangeSlider id="r-{c.id}" label={labelOf(c, ctx)} bind:lo={s.lo} bind:hi={s.hi} hist={hists?.[c.id] ?? []} format={(x) => c.format(fromUnit(c, x))} /></div>{/if}
                {#if c.id === 'hotels'}<label class="check"><input id="only-hotels" type="checkbox" bind:checked={ctx.onlyHotels} /> Only hotels, no B&Bs, guest houses or holiday homes</label>{/if}
                {#if c.id === 'drive' && d}
                  <div class="flights">
                    <PickMany id="airlines" label="Only with these airlines" placeholder="Any airline" options={airlineOpts} bind:selected={ctx.airlines} />
                    <PickMany id="origins" label="Direct flight from" placeholder="Any airport" options={originOpts} bind:selected={ctx.origins} />
                    <label class="check"><input id="small" type="checkbox" checked={ctx.minDestinations > 1} onchange={(e) => (ctx.minDestinations = e.currentTarget.checked ? 5 : 1)} /> Skip airports with fewer than 5 destinations</label>
                    <p class="help" role="status">{flightNote}</p>
                  </div>
                {/if}
                {#if s.on}<div class="opts" class:dimmed={like} inert={!!like}>
                  <label>Weight
                    <select id="w-{c.id}" bind:value={s.weight}><option value={1}>Low</option><option value={2}>Normal</option><option value={3}>High</option></select>
                  </label>
                  <label class="check" title="Hide regions outside this range completely"><input id="m-{c.id}" type="checkbox" bind:checked={s.must} /> Must have</label>
                  <button aria-pressed={solo === c.id} onclick={() => { solo = solo === c.id ? '' : c.id; like = null; }}>{solo === c.id ? 'Show all' : 'Show alone'}</button>
                </div>{/if}
              </div>
            {/if}
          </div>
        {/each}
      </section>
    {/each}
    <details class="about">
      <summary>Where the data comes from</summary>
      <ul>
        <li><b>Mountains</b>: Terrain Tiles elevation model, sampled at roughly 100 m. Real slopes are locally steeper.</li>
        <li><b>Weather</b>: ERA5 reanalysis, 1990 to 2019 averages on a 28 km grid, corrected for altitude. Valleys and coasts can differ, and rain days run somewhat higher than station counts.</li>
        <li><b>Walking network</b>: OpenStreetMap route relations (Dec 2026) on Overture Maps paths, plus the official trails of Andalusia’s nature areas (© REDIAM, Junta de Andalucía, CC BY 4.0). It shows what volunteers have mapped, so thinly mapped countries score too low.</li>
        <li><b>Towns</b>: Kontur population (2023) and GeoNames. Villages are counted from peaks in the population map, so suburbs can count too.</li>
        <li><b>Hotels and restaurants</b>: Overture Places (Dec 2026), with doubles, bakeries, ice cream shops and misfiled businesses taken out. What counts as a hotel is judged by name and category. Some mistakes remain.</li>
        <li><b>Flights</b>: OurAirports and Jonty’s airline-route-data. Many routes are seasonal, so check before booking.</li>
        <li><b>Drive times</b>: shortest path over the Overture road network at typical speeds, ferries included.</li>
      </ul>
      <p>Zoomed out, each hexagon is about 250 km². Zoomed in it is about 5 km², where loops are counted within about 3.5 km, and hotels, restaurants, villages and the valley-to-summit climb within 9 km: a circle about as large as a region. Sun and rain have no finer detail. Russia, Belarus and Ukraine are not covered.</p>
    </details>
  </aside>

  <main>
    <div class="map" bind:this={mapEl}></div>
    {#if error}<div class="load" role="alert"><p>{error}</p></div>
    {:else if !map}<div class="load" role="status"><p>Loading regions, {Math.round(progress * 100)}%</p><progress value={progress}></progress></div>{/if}
    {#if hover && d && tip}
      <div class="tip" style:left="{hover.x}px" style:top="{hover.y}px" class:flip={hover.x > (mapEl?.clientWidth ?? 0) - 260} class:up={hover.y > (mapEl?.clientHeight ?? 0) / 2}>
        <b>{d.placeName(hover.i)}, {d.country(hover.i)}</b>
        <span>{like ? `${Math.round(total(tip) * 100)} similar to ${likeName}` : tip.score < 0 ? (onIds.length ? 'Misses a must-have' : 'No layers on') : `Match ${Math.round(tip.score * 100)}`}</span>
        <ul>
          {#each solo ? [solo] : like ? MAIN : onIds as k (k)}
            {@const m = chip(k, tip.units[k])}
            {@const v = tip.values[k]}
            <li><i style:background={rampColor(m)}></i><em>{labelOf(byId[k], ctx)}{hover.spot && byId[k].near ? ` ${byId[k].near}` : ''}</em><span class="num">{Number.isNaN(v) ? 'none in 4 h' : byId[k].format(v)}</span></li>
          {/each}
        </ul>
      </div>
    {/if}
    <div class="legend">
      <p>{like ? `Similar to ${likeName}` : solo ? `${labelOf(byId[solo], ctx)} only` : onIds.length ? `${onIds.length} ${onIds.length === 1 ? 'layer' : 'layers'} combined` : 'Switch on a layer to start'}</p>
      <div class="ramp" style:background={rampCss}></div>
      <div class="ends"><span>{like ? 'Very different' : 'Doesn’t suit you'}</span><span>{like ? 'Very similar' : 'Suits you'}</span></div>
      {#if d?.meta.fine}<div class="detail" role="status">{{ off: 'Zoom in for finer detail', loading: 'Loading finer detail', on: 'Fine detail: 5 km² per hexagon', failed: 'Some detail could not be loaded' }[detail]}</div>{/if}
      <div class="toggles">
        <label class="check"><input id="hex" type="checkbox" checked={!smooth} onchange={(e) => (smooth = !e.currentTarget.checked)} /> Hexagons</label>
        {#if ONLINE}
          <label class="check"><input id="topo" type="checkbox" bind:checked={topo} /> Topo map</label>
          <label class="check"><input id="trails" type="checkbox" bind:checked={trails} /> Trails</label>
        {/if}
      </div>
      {#if komoot}<a class="komoot" href={komoot} target="_blank" rel="noopener">Hikes in this view on Komoot</a>{/if}
    </div>
  </main>

  <aside class="results">
    {#if d && picked && facts}
      <RegionDetail {d} cell={picked.i} spot={picked.spot} score={total(facts)} {ctx} {settings} values={facts.values} units={facts.units} {chip} like={likeFacts && { name: likeName, values: likeFacts.values }} onsimilar={compare} onclose={() => (picked = null)} onplaces={(p) => map?.showPlaces(p)} onregion={() => (picked = { i: picked!.i, spot: null })} />
    {:else}
      <section class="best">
        {#if like}
          <h2>Similar to {likeName}</h2>
          <p class="help">Compared on all {ALIKE_IDS.length} layers, for {monthText}. Your own ranges are not used; the months, hotel choice and flight filters are.</p>
          <button class="stop" onclick={() => (like = null)}>Stop comparing</button>
        {:else}<h2>Best matches</h2>{/if}
        {#if best.length}
          <ol>
            {#each best as i (i)}
              <li><button class="sign" onclick={() => open(i)}><span><b>{d!.placeName(i)}</b><small>{d!.country(i)}</small></span><strong class="num">{Math.round(ranked![i] * 100)}</strong></button></li>
            {/each}
          </ol>
          <p class="help">At least 60 km apart. Click one, or any spot on the map, for details.</p>
        {:else if d}
          <p class="help">{like ? 'No other region is much like this one.' : onIds.length ? 'Nothing scores 50 or more. Widen a range or drop a must-have.' : 'Switch on at least one layer.'}</p>
        {/if}
      </section>
    {/if}
  </aside>
</div>

<style>
  .app { height: 100%; display: grid; grid-template-columns: 350px minmax(0, 1fr) 320px; grid-template-rows: auto minmax(0, 1fr); }
  .controls { grid-area: 2 / 1; } main { grid-area: 1 / 2 / 3 / 3; } .results { grid-area: 1 / 3 / 3 / 4; }
  aside { overflow-y: auto; background: var(--bg); }
  .controls { border-right: 1px solid var(--line); }
  .results { border-left: 1px solid var(--line); }
  header { background: var(--sign); color: var(--sign-ink); padding: 18px 16px 12px; }
  h1 { font-size: 27px; font-weight: 800; line-height: 1.05; letter-spacing: -0.01em; }
  h2 { font-size: 19px; font-weight: 800; }
  .presets { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
  .dimmed { opacity: 0.4; }
  .top { display: flex; align-items: center; gap: 12px; padding: 8px 16px; border-bottom: 1px solid var(--line); }
  .reset { flex: none; margin-left: auto; border: 0; background: none; padding: 6px 0; font-size: 14px; color: var(--good); text-decoration: underline; }
  .opts button { padding-inline: 8px !important; }
  .presets button, .opts button { border: 1px solid var(--dim); background: none; border-radius: 4px; padding: 8px 10px 6px; font-size: 14px; }
  button[aria-pressed='true'] { background: var(--sign) !important; color: var(--sign-ink); border-color: var(--sign-ink) !important; font-weight: 700; }
  .group { padding: 14px 16px 10px; border-bottom: 1px solid var(--line); }
  .group h2 { margin-bottom: 4px; }
  .months { display: grid; grid-template-columns: repeat(6, 1fr); gap: 4px; margin: 6px 0; }
  .months button { border: 1px solid var(--line); background: var(--soft); border-radius: 4px; height: 36px; padding: 2px 0 0; font-size: 14px; }
  .layer { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 8px; }
  /* Positioned, so the invisible checkbox stays inside the scrolling sidebar and focusing it cannot scroll the page. */
  .switch { position: relative; display: flex; align-items: center; gap: 10px; min-height: 40px; cursor: pointer; }
  .switch input { position: absolute; opacity: 0; width: 38px; height: 22px; margin: 0; }
  .knob { flex: none; width: 38px; height: 22px; border-radius: 11px; background: light-dark(#b9bcb0, #50554c); position: relative; }
  .knob::after { content: ''; position: absolute; inset: 3px auto 3px 3px; width: 16px; border-radius: 50%; background: #fff; transition: transform 0.12s; }
  .switch input:checked + .knob { background: var(--good); }
  .switch input:checked + .knob::after { transform: translateX(16px); }
  .switch input:focus-visible + .knob { outline: 3px solid light-dark(#0a5a9c, #8cc4ff); outline-offset: 2px; }
  .layer.on .name { font-weight: 700; }
  .name { line-height: 1.15; }
  .range { font-size: 14px; text-align: right; }
  .body { grid-column: 1 / -1; padding: 0 0 14px; }
  .help { color: var(--dim); font-size: 14px; line-height: 1.35; }
  .opts { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; font-size: 14px; white-space: nowrap; }
  .opts select { height: 34px; margin-left: 2px; width: 80px; border: 1px solid var(--dim); border-radius: 4px; background: var(--bg); }
  .check { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; font-size: 14px; cursor: pointer; }
  .check input { flex: none; width: 18px; height: 18px; margin: 0; accent-color: var(--good); }
  .body > .check { margin-top: 6px; line-height: 1.25; }
  .flights .check { white-space: normal; }
  .flights { display: grid; gap: 8px; margin: 10px 0; padding: 12px; background: var(--soft); border-radius: 4px; }
  .about { padding: 14px 16px 28px; font-size: 14px; }
  .about summary { cursor: pointer; font-weight: 700; font-size: 16px; min-height: 32px; }
  .about ul { padding-left: 18px; margin: 6px 0; } .about li { margin-bottom: 6px; }

  main { position: relative; overflow: hidden; }
  .map { position: absolute; inset: 0; }
  .load { position: absolute; inset: 0; display: grid; place-content: center; gap: 10px; text-align: center; background: var(--soft); padding: 20px; }
  .load progress { width: 220px; accent-color: var(--good); }
  .legend { position: absolute; left: 12px; bottom: 12px; width: min(290px, calc(100% - 24px)); padding: 10px 12px 6px; background: var(--bg); border-radius: 4px; box-shadow: 0 1px 6px #0003; font-size: 14px; }
  .stop { border: 1px solid var(--dim); background: none; border-radius: 4px; padding: 8px 10px 6px; margin: 10px 0; font-size: 14px; }
  .legend .komoot { display: inline-block; padding: 4px 0; }
  .legend p { font-weight: 700; margin-bottom: 6px; }
  .ramp { height: 12px; border-radius: 2px; }
  .ends { display: flex; justify-content: space-between; margin-top: 3px; }
  .detail { margin-top: 5px; color: var(--dim); }
  .toggles { display: flex; flex-wrap: wrap; gap: 0 14px; }
  .tip { position: absolute; z-index: 3; pointer-events: none; width: 236px; margin: 16px 0 0 16px; padding: 9px 11px; background: var(--bg); border-radius: 4px; box-shadow: 0 2px 12px #0005; font-size: 14px; display: grid; line-height: 1.3; }
  .tip.flip { transform: translateX(calc(-100% - 32px)); }
  .tip.up { transform: translateY(calc(-100% - 32px)); }
  .tip.flip.up { transform: translate(calc(-100% - 32px), calc(-100% - 32px)); }
  .tip ul { list-style: none; margin: 5px 0 0; padding: 0; }
  .tip li { display: flex; align-items: center; gap: 7px; }
  .tip li i { flex: none; width: 10px; height: 10px; border-radius: 2px; }
  .tip li em { font-style: normal; }
  .tip li span { margin-left: auto; white-space: nowrap; }

  .best { padding: 16px; }
  .best ol { list-style: none; margin: 10px 0 12px; padding: 0; display: grid; gap: 7px; }
  /* A signpost plate: square tail, pointed head. */
  .sign { width: 100%; min-height: 50px; display: flex; align-items: center; justify-content: space-between; gap: 8px; border: 0; padding: 7px 30px 5px 12px; background: var(--sign); color: var(--sign-ink); text-align: left; clip-path: polygon(0 0, calc(100% - 20px) 0, 100% 50%, calc(100% - 20px) 100%, 0 100%); }
  .sign:hover { background: #ffe066; }
  .sign:focus-visible { outline-offset: -5px; outline-color: #15160f; }
  .sign span { display: grid; line-height: 1.15; }
  .sign b { font-size: 17px; overflow: hidden; text-overflow: ellipsis; }
  .sign small { font-size: 14px; }
  .sign strong { font-size: 21px; }

  @media (max-width: 1080px) {
    .app { grid-template-columns: 346px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) minmax(0, 42%); }
    .controls { grid-area: 2 / 1 / 4 / 2; } main { grid-area: 1 / 2 / 3 / 3; } .results { grid-area: 3 / 2; }
    .results { border-left: 0; border-top: 1px solid var(--line); }
  }
  @media (max-width: 680px) {
    .app { height: auto; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto; }
    aside { overflow: visible; }
    header { padding: 14px 16px 8px; }
    header, main, .results, .controls { grid-area: auto; }
    main { order: 1; height: 62vh; height: 62svh; }
    .results { order: 2; }
    .controls { order: 3; border: 0; border-top: 1px solid var(--line); }
    .best ol { grid-auto-flow: column; grid-template-rows: repeat(2, auto); grid-auto-columns: 210px; overflow-x: auto; padding-bottom: 4px; }
    .tip { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { .knob::after { transition: none; } }
</style>
