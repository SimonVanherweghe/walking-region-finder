<script lang="ts">
  let { id, label, placeholder, options, selected = $bindable() }: {
    id: string; label: string; placeholder: string;
    options: { value: number; text: string; find: string; size: number }[];
    selected: number[];
  } = $props();
  let q = $state('');
  let open = $state(false);
  let at = $state(0);
  const names = $derived(new Map(options.map((o) => [o.value, o.text])));
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hits = $derived.by(() => {
    const k = plain(q.trim());
    return options.filter((o) => !selected.includes(o.value) && (!k || plain(o.find).includes(k)))
      .sort((a, b) => (k ? +plain(b.find).startsWith(k) - +plain(a.find).startsWith(k) : 0) || b.size - a.size).slice(0, 8);
  });
  function add(v: number) { selected = [...selected, v]; q = ''; at = 0; }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { open = true; at = Math.min(at + 1, hits.length - 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { at = Math.max(at - 1, 0); e.preventDefault(); }
    else if (e.key === 'Enter' && open && hits[at]) { add(hits[at].value); e.preventDefault(); }
    else if (e.key === 'Escape') open = false;
    else if (e.key === 'Backspace' && !q) selected = selected.slice(0, -1);
  }
</script>

<div class="pick">
  <label for={id}>{label}</label>
  {#if selected.length}
    <div class="chips">
      {#each selected as v (v)}
        <button onclick={() => (selected = selected.filter((x) => x !== v))} aria-label="Remove {names.get(v)}">{names.get(v)} <span aria-hidden="true">×</span></button>
      {/each}
    </div>
  {/if}
  <input {id} {placeholder} bind:value={q} autocomplete="off" role="combobox" aria-expanded={open} aria-controls="{id}-list"
    aria-activedescendant={open && hits[at] ? `${id}-${hits[at].value}` : undefined}
    onfocus={() => (open = true)} onblur={() => (open = false)} oninput={() => { open = true; at = 0; }} onkeydown={key} />
  {#if open}
    <ul id="{id}-list" role="listbox" aria-label={label}>
      {#each hits as o, i (o.value)}
        <!-- mousedown keeps the focus in the field, so several can be picked in a row -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li id="{id}-{o.value}" role="option" aria-selected={i === at} class:at={i === at} onmousedown={(e) => e.preventDefault()} onclick={() => add(o.value)}>{o.text}</li>
      {:else}
        <li class="none">No match for “{q}”</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .pick { position: relative; display: grid; gap: 4px; font-size: 14px; }
  label { color: var(--dim); }
  input { height: 40px; padding: 0 10px; font-size: 16px; border: 1px solid var(--dim); border-radius: 4px; background: var(--bg); width: 100%; }
  ul { position: absolute; z-index: 9; top: 100%; left: 0; right: 0; margin: 2px 0 0; padding: 4px; list-style: none; background: var(--bg); border: 1px solid var(--dim); border-radius: 4px; box-shadow: 0 6px 20px #0004; }
  li { padding: 8px; border-radius: 3px; cursor: pointer; }
  li.at, li:hover { background: var(--sign); color: var(--sign-ink); }
  li.none { background: none; color: var(--dim); cursor: default; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .chips button { border: 0; border-radius: 4px; padding: 6px 9px; background: var(--sign); color: var(--sign-ink); font-weight: 600; }
</style>
