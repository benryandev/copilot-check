// A uniform grid over a collider list, so a lookup touches the few boxes near a point, not all of them.
// Pure (no three.js). Rebuilt lazily: when changed() is called, or when the list's length differs from the last build.
// A removal plus a push of equal count, a box replaced in place, or a box whose bounds are edited all keep the length, so
// the caller must call changed(). A rebuild indexes each box by its bounds at that moment: a box with empty (Infinity)
// bounds lands in no cell, so restore its bounds and call changed() to bring it back.
// near() returns candidates in list order, so a first-hit loop picks the same box a full loop would.
// A box may carry `level` (0 or 1, the two levels across a bridge deck): asked with a level, near() leaves out the boxes on the
// other one; a box with no level is always returned, and so is every box when no level is asked.

export const CELL = 16; // metres

export function createColliderGrid(list, cell = CELL) {
  let cells = new Map(), built = -1, dirty = true, stamp = new Uint32Array(0), mark = 0;
  const key = (i, j) => i * 65536 + j; // cell indices stay well inside ±32k

  function rebuild() {
    cells = new Map();
    for (let n = 0; n < list.length; n++) {
      const k = list[n];
      const i0 = Math.floor(k.minX / cell), i1 = Math.floor(k.maxX / cell), j0 = Math.floor(k.minZ / cell), j1 = Math.floor(k.maxZ / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const id = key(i, j);
        const a = cells.get(id);
        if (a) a.push(n); else cells.set(id, [n]);
      }
    }
    if (stamp.length < list.length) stamp = new Uint32Array(list.length * 2);
    mark = 0; stamp.fill(0);
    built = list.length; dirty = false;
  }

  return {
    changed() { dirty = true; },
    /** Colliders whose cells overlap the square x±r, z±r, in list order; with `level`, only those on it or on none. */
    near(x, z, r, level) {
      if (dirty || built !== list.length) rebuild();
      const i0 = Math.floor((x - r) / cell), i1 = Math.floor((x + r) / cell), j0 = Math.floor((z - r) / cell), j1 = Math.floor((z + r) / cell);
      if (++mark > 4294967000) { stamp.fill(0); mark = 1; }
      const hits = [];
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const a = cells.get(key(i, j));
        if (!a) continue;
        for (let n = 0; n < a.length; n++) {
          const id = a[n];
          if (stamp[id] !== mark) { stamp[id] = mark; hits.push(id); }
        }
      }
      if (hits.length > 1) hits.sort((p, q) => p - q);
      if (level === undefined) { for (let n = 0; n < hits.length; n++) hits[n] = list[hits[n]]; return hits; }
      let m = 0;
      for (let n = 0; n < hits.length; n++) { const k = list[hits[n]]; if (k.level === undefined || k.level === level) hits[m++] = k; }
      hits.length = m;
      return hits;
    },
  };
}
