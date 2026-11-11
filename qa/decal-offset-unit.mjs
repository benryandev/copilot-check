// qa/decal-offset-unit.mjs: the road's layers win their depth ties at any distance (Circuito Enzo Task 11b). The dirt ribbon,
// a track's tarmac over it, the tarmac's edge lines and the gates' lines across the road lie a few centimetres apart or on the
// very same triangles; seen from the intro's camera 230 m up, a depth step of the 0.1 m near plane's buffer is about 4 cm, and
// polygonOffsetFactor alone (scaled by the depth slope, near nothing looking straight down) left the tarmac's ends and the
// final checkpoint's line flickering. DECAL_OFFSET gives each layer a polygonOffsetUnits too, a constant step nearer per layer.
import test from 'node:test'; import assert from 'node:assert/strict';
import { DECAL_OFFSET } from '../ecosystem/js/terrain.js';

test('each layer over the road is nearer than the one under it by at least 4 depth units, and by factor too', () => {
  const order = ['dirt', 'tarmac', 'line', 'gate'];
  assert.deepEqual(Object.keys(DECAL_OFFSET), order);
  for (let i = 1; i < order.length; i++) {
    const a = DECAL_OFFSET[order[i - 1]], b = DECAL_OFFSET[order[i]];
    assert.ok(b.units <= a.units - 4, `${order[i]} units ${b.units} vs ${order[i - 1]} ${a.units}`);
    assert.ok(b.factor <= a.factor, `${order[i]} factor`);
  }
  assert.deepEqual(DECAL_OFFSET.dirt, { factor: -2, units: 0 }, 'the dirt (and every hub road) as it was');
});
