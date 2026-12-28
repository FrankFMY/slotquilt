import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availability, slots, minute, shift, merge } from '../dist/index.js';

test('a crew and at least one of two bays are free together', () => {
  const resources = [
    { open: [shift('09:00', '11:30')], busy: [shift('10:00', '10:15')] },
    { capacity: 2, open: [shift('09:00', '11:00')], busy: [shift('09:00', '10:30'), shift('09:30', '10:00')] },
  ];
  assert.equal(minute('09:00'), 540);
  assert.deepEqual(merge([shift('09:00', '09:30'), shift('09:30', '10:00')]), [shift('09:00', '10:00')]);
  assert.deepEqual(availability(resources), [shift('09:00', '09:30'), shift('10:15', '11:00')]);
  assert.deepEqual([...slots(resources, { duration: 30, step: 15 })], [
    shift('09:00', '09:30'), shift('10:15', '10:45'), shift('10:30', '11:00'),
  ]);
});
