<script lang="ts">
  import { NEAR_KM, type Place, type PlaceGroup } from './places';
  let { group, places, small }: { group: PlaceGroup; places: Place[]; small: boolean } = $props();
  const STEP = 8;
  let shown = $state(STEP);
  let q = $state('');
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const all = $derived(places.filter((p) => p.group === group));
  const hits = $derived(q.trim() ? all.filter((p) => plain(`${p.name} ${p.kind}`).includes(plain(q.trim()))) : all);
  const word = $derived(group === 'hotels' ? 'Hotels' : 'Restaurants');
  const here = $derived(all.filter((p) => p.here).length);
  const link = (p: Place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.lat},${p.lng}`)}`;
</script>

<section aria-label={word}>
  <h3><i class={group}></i>{word} {small ? `within ${NEAR_KM} km` : 'in this region'}: {all.length.toLocaleString('en-GB')}</h3>
  {#if small}<p class="dim">{here ? `${here.toLocaleString('en-GB')} of them inside this hexagon.` : 'None inside this hexagon.'}</p>{/if}
  {#if all.length > STEP}<input type="search" placeholder="Search by name or type" aria-label="Search {word.toLowerCase()}" bind:value={q} oninput={() => (shown = STEP)} />{/if}
  <ul>
    {#each hits.slice(0, shown) as p, i (i)}
      <li><a href={link(p)} target="_blank" rel="noopener">{p.name}</a><span class="num">{p.here ? 'here' : `${p.km.toFixed(1)} km`}</span><small>{p.kind}</small></li>
    {/each}
  </ul>
  {#if q.trim() && !hits.length}<p class="dim">No match for “{q}”</p>{/if}
  {#if hits.length > shown}<button onclick={() => (shown += shown === STEP ? 40 : 200)}>Show more ({(hits.length - shown).toLocaleString('en-GB')} left)</button>{/if}
</section>

<style>
  h3 { font-size: 16px; margin: 22px 0 4px; }
  i { display: inline-block; width: 11px; height: 11px; border-radius: 50%; border: 1.5px solid #fff; box-shadow: 0 0 0 1px var(--dim); margin-right: 7px; background: #1d4f91; }
  i.food { background: #d9730d; }
  .dim, small { color: var(--dim); font-size: 14px; }
  input { width: 100%; height: 38px; margin: 6px 0 2px; padding: 0 10px; border: 1px solid var(--dim); border-radius: 4px; background: var(--bg); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: 1fr auto; gap: 0 10px; padding: 5px 0; border-bottom: 1px solid var(--line); font-size: 15px; line-height: 1.3; }
  a { color: var(--good); overflow-wrap: anywhere; }
  small { grid-column: 1 / -1; }
  button { margin-top: 8px; border: 1px solid var(--dim); background: none; border-radius: 4px; padding: 8px 10px 6px; font-size: 14px; }
</style>
