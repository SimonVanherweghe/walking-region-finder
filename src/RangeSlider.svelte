<script lang="ts">
  import { matchUnit } from './criteria';
  import { rampColor } from './ramp';
  let { id, label, lo = $bindable(), hi = $bindable(), hist, format }: {
    id: string; label: string; lo: number; hi: number; hist: number[]; format: (x: number) => string;
  } = $props();
  const STEP = 0.01;
</script>

<div class="slider">
  <div class="hist" aria-hidden="true">
    {#each hist as h, i (i)}
      <i style:height="{h * 100}%" style:background={rampColor(matchUnit((i + 0.5) / hist.length, lo, hi))}></i>
    {/each}
  </div>
  <div class="track"><b style:left="{lo * 100}%" style:right="{(1 - hi) * 100}%"></b></div>
  <input {id} type="range" min="0" max="1" step={STEP} aria-label="{label}, from" aria-valuetext={format(lo)}
    value={lo} oninput={(e) => { lo = Math.min(+e.currentTarget.value, hi); e.currentTarget.value = String(lo); }} style:z-index={lo > 0.5 ? 2 : 1} />
  <input id="{id}-hi" type="range" min="0" max="1" step={STEP} aria-label="{label}, to" aria-valuetext={format(hi)}
    value={hi} oninput={(e) => { hi = Math.max(+e.currentTarget.value, lo); e.currentTarget.value = String(hi); }} style:z-index={lo > 0.5 ? 1 : 2} />
</div>

<style>
  .slider { position: relative; height: 58px; margin: 0 11px; }
  .hist { position: absolute; inset: 0 0 24px; display: flex; align-items: flex-end; gap: 1px; }
  .hist i { flex: 1; min-height: 1px; border-radius: 2px 2px 0 0; }
  .track { position: absolute; left: -11px; right: -11px; bottom: 10px; height: 4px; border-radius: 2px; background: var(--line); }
  .track b { position: absolute; top: 0; bottom: 0; margin: 0 11px; background: var(--ink); }
  input { position: absolute; left: -11px; width: calc(100% + 22px); bottom: 0; height: 24px; margin: 0; background: none; appearance: none; -webkit-appearance: none; pointer-events: none; }
  input::-webkit-slider-thumb { -webkit-appearance: none; pointer-events: auto; width: 22px; height: 22px; border-radius: 50%; background: var(--sign); border: 2px solid var(--sign-ink); cursor: grab; }
  input::-moz-range-thumb { pointer-events: auto; width: 18px; height: 18px; border-radius: 50%; background: var(--sign); border: 2px solid var(--sign-ink); cursor: grab; }
  input::-moz-range-track { background: none; }
  @media (forced-colors: active) { .hist i { background: CanvasText !important; } }
</style>
