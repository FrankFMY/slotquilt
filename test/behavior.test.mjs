import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availability, merge, minute, shift, slots } from '../dist/index.js';

const span = (start, end) => ({ start, end });
const full = { open: [span(0, 10)] };
const grid = { duration: 3, step: 2 };
const max = Number.MAX_SAFE_INTEGER;

// Small horizons only. Check each occupied minute directly, without sorting
// endpoints, merging input intervals or aligning the first candidate.
function oracle(resources, { duration, step, origin = 0 }) {
  const end = Math.max(0, ...resources.flatMap(r => r.open.map(i => i.end)));
  const free = Array.from({ length: end }, (_, t) => {
    const active = i => i.start <= t && t < i.end;
    return resources.every(r => {
      const used = (r.busy ?? []).filter(active).reduce((n, b) => n + (b.units ?? 1), 0);
      return r.open.some(active) && used + (r.required ?? 1) <= (r.capacity ?? 1);
    });
  });
  const intervals = [];
  const windows = [];
  for (let t = 0; t < end; t++) {
    if (!free[t]) continue;
    if (!free[t - 1]) intervals.push(span(t, t + 1));
    else intervals.at(-1).end++;
    if ((t - origin) % step === 0 && t + duration <= end &&
        free.slice(t, t + duration).every(Boolean)) {
      windows.push(span(t, t + duration));
    }
  }
  return { intervals, windows };
}

function check(resources, options) {
  const { intervals, windows } = oracle(resources, options);
  assert.deepEqual(availability(resources), intervals);
  assert.deepEqual([...slots(resources, options)], windows);
}

test('merge sorts copies, absorbs nested, duplicate and touching spans and preserves gaps', () => {
  const open = [span(9, 12), span(2, 4), span(0, 3), span(1, 2), span(4, 6), span(2, 4)];
  const original = structuredClone(open);
  const merged = merge(open);
  assert.deepEqual(merged, [span(0, 6), span(9, 12)]);
  assert.deepEqual(merge(merged), merged);
  merged[1].end++;
  assert.deepEqual(open, original);
  assert.deepEqual(merge([]), []);
  assert.deepEqual(availability([{ open: [] }, full]), []);
  assert.deepEqual([...slots([{ open: [] }], grid)], []);
});

test('open time is a union, concurrent busy units add, and excess usage can recover', () => {
  const resource = {
    capacity: 4, required: 2,
    open: [span(7, 12), span(2, 8), span(2, 8), span(12, 14)],
    busy: [
      { ...span(5, 6), units: 7 }, { ...span(0, 5), units: 2 },
      span(3, 5), { ...span(6, 9), units: 2 }, span(9, 18), span(11, 12),
    ],
  };
  assert.deepEqual(availability([resource]), [span(2, 3), span(6, 14)]);
  check([resource], grid);
  assert.deepEqual(availability([{ ...full, required: 2 }]), []);
  const booking = span(4, 7);
  assert.deepEqual(availability([{ ...full, capacity: 2, busy: [booking, booking] }]),
    [span(0, 4), span(7, 10)]);
});

test('a late repair needs one of two bays, a worker and a tool across midnight', () => {
  const night = (a, b) => shift(a, b, { overnight: true });
  const resources = [
    { capacity: 2, open: [night('22:30', '02:00')],
      busy: [night('23:25', '00:20'), shift('23:00', '23:50')] },
    { open: [night('23:05', '01:30')], busy: [night('23:55', '00:10')] },
    { open: [night('22:00', '01:00')], busy: [span(1470, 1480)] },
  ];
  assert.deepEqual(availability(resources),
    [span(1385, 1405), span(1430, 1435), span(1450, 1470), span(1480, 1500)]);
  check(resources, { duration: 15, step: 5, origin: 2 });
});

test('slots use one grid across gaps, including overlaps and exact fits', () => {
  const resources = [{ open: [span(1, 8), span(11, 15)] }];
  assert.deepEqual([...slots(resources, grid)], [span(2, 5), span(4, 7), span(12, 15)]);
  assert.deepEqual([...slots(resources, { ...grid, origin: 13 })],
    [span(1, 4), span(3, 6), span(5, 8), span(11, 14)]);
  assert.deepEqual([...slots(resources, { duration: 8, step: 1 })], []);
});

test('deterministic small schedules match exhaustive search in both resource orders', () => {
  let state = 0x51707;
  function pick(limit) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * limit);
  }
  function intervals(count) {
    return Array.from({ length: count }, () => {
      const start = pick(24);
      return span(start, start + 1 + pick(12));
    });
  }
  for (let i = 0; i < 400; i++) {
    const resources = Array.from({ length: 1 + pick(4) }, () => {
      const capacity = 1 + pick(5);
      return {
        capacity, required: 1 + pick(capacity), open: intervals(pick(7)),
        busy: intervals(pick(6)).map(b => ({ ...b, units: 1 + pick(6) })),
      };
    });
    const options = { duration: 1 + pick(7), step: 1 + pick(8), origin: pick(48) };
    check(resources, options);
    check([...resources].reverse(), options);
    const open = resources[0].open;
    assert.deepEqual(merge(open), oracle([{ open }], options).intervals);
  }
});

test('exact used units survive sums above the safe integer range', () => {
  const resource = {
    ...full, capacity: max, required: max - 1,
    busy: [{ ...span(0, 5), units: max }, { ...span(1, 8), units: 2 }],
  };
  assert.deepEqual(availability([resource]), [span(8, 10)]);
  assert.deepEqual([...slots([resource], { duration: 2, step: 1 })], [span(8, 10)]);
});

test('slot arithmetic at the safe integer boundary and lazy consumption', () => {
  const all = [{ open: [span(0, max)] }];
  const last = [{ open: [span(max - 4, max)] }];
  const one = { duration: 1, step: 1 };
  const stream = slots(all, one)[Symbol.iterator]();
  assert.deepEqual(stream.next().value, span(0, 1));
  assert.deepEqual(stream.next().value, span(1, 2));
  stream.return?.();
  assert.deepEqual([...slots(all, { duration: max, step: max })], [span(0, max)]);
  assert.deepEqual([...slots(last, one)], [1, 2, 3, 4].map(n => span(max - 5 + n, max - 4 + n)));
  assert.deepEqual([...slots(last, { ...one, step: max, origin: max - 1 })], [span(max - 1, max)]);
  assert.deepEqual([...slots(last, { ...one, step: max })], []);
  assert.deepEqual([...slots(last, { duration: 2, step: 2, origin: max })],
    [span(max - 4, max - 2), span(max - 2, max)]);
  assert.deepEqual([...slots([full], { ...one, step: max - 1, origin: max })], [span(1, 2)]);
});

test('frozen inputs work and slots snapshot data before iteration', () => {
  const open = Object.freeze([Object.freeze(span(5, 8)), Object.freeze(span(0, 5))]);
  const busy = Object.freeze([Object.freeze(span(2, 4))]);
  const resources = Object.freeze([Object.freeze({ open, busy })]);
  assert.deepEqual(merge(open), [span(0, 8)]);
  assert.deepEqual(availability(resources), [span(0, 2), span(4, 8)]);
  assert.deepEqual([...slots(resources, Object.freeze({ ...grid }))], [span(4, 7)]);
  const mutable = structuredClone(resources);
  const options = { ...grid };
  const stream = slots(mutable, options);
  mutable[0].open.length = 0;
  options.duration++;
  assert.deepEqual([...stream], [span(4, 7)]);
  const copy = availability([full]);
  copy[0].end = 1;
  assert.equal(full.open[0].end, 10);
});

test('strict clocks, midnight, equal clocks and same-day ends', () => {
  assert.equal(minute('00:00'), 0);
  assert.equal(minute('07:05'), 425);
  assert.equal(minute('23:59'), 1439);
  assert.deepEqual(shift('00:00', '24:00'), span(0, 1440));
  assert.deepEqual(shift('23:59', '00:00', { overnight: true }), span(1439, 1440));
  assert.deepEqual(shift('08:00', '08:00', { overnight: true }), span(480, 1920));
  assert.deepEqual(shift('08:00', '09:00', { overnight: true }), span(480, 540));
  assert.deepEqual(shift('08:00', '24:00', { overnight: true }), span(480, 1440));
  assert.throws(() => shift('08:00', '08:00'));
  assert.throws(() => shift('21:00', '05:00'));
  assert.throws(() => shift('21:00', '05:00', { overnight: false }));
  assert.throws(() => shift('24:00', '01:00', { overnight: true }));
  assert.throws(() => minute('24:00'));
  for (const bad of ['7:05', '00:0', '00:60', '24:01', '25:00', ' 01:00', '00:00\n',
    '09:30:00', '1e:00', '', null, 900, ['12:00'], new String('09:00')]) {
    assert.throws(() => minute(bad));
    assert.throws(() => shift(bad, '24:00'));
    assert.throws(() => shift('00:00', bad));
  }
  for (const bad of [false, null, [], 'yes', { overnight: 1 }, { overnight: 'false' }]) {
    assert.throws(() => shift('08:00', '09:00', bad));
  }
});

test('malformed, mixed and sparse inputs fail even after an empty intersection', () => {
  for (const bad of [null, {}, false, '0', new Set(), Array(1), [null], [span(1, 2), [2, 3]],
    [span(0, 1), , span(2, 3)], [{ start: 0 }], [span(0, 0)], [span(2, 1)]]) {
    assert.throws(() => merge(bad));
    assert.throws(() => availability([{ open: bad }]));
    assert.throws(() => availability([{ open: [] }, { ...full, busy: bad }]));
  }
  for (const bad of [null, [], {}, Array(2), [full, , full], [full, 1], [[]], [{}], [{ busy: [] }]]) {
    assert.throws(() => availability(bad));
    assert.throws(() => slots(bad, grid));
  }
  for (const bad of [null, undefined, [], {}, 1, { duration: 1 }, { step: 2 }]) {
    assert.throws(() => slots([full], bad));
  }
});

test('every numeric field requires safe integer values with the right sign', () => {
  for (const bad of [-1, 0.5, max + 1, NaN, Infinity, '2', 2n, true, null, [2], new Number(1), 0]) {
    if (bad !== 0) {
      assert.throws(() => merge([span(bad, max)]));
      assert.throws(() => availability([{ open: [span(0, bad)] }]));
      assert.throws(() => slots([full], { ...grid, origin: bad }));
    }
    for (const field of ['capacity', 'required']) {
      assert.throws(() => availability([{ ...full, [field]: bad }]));
    }
    assert.throws(() => availability([{ ...full, busy: [{ ...span(0, 1), units: bad }] }]));
    for (const field of ['duration', 'step']) {
      assert.throws(() => slots([full], { ...grid, [field]: bad }));
    }
  }
});
