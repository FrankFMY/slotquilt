import { availability, shift, slots } from '@frankfmy/slotquilt';

// A late repair needs one bay and a worker for 30 uninterrupted minutes.
const night = (from, until) => shift(from, until, { overnight: true });
const bays = {
  capacity: 2,
  open: [night('22:00', '02:00')],
  busy: [night('22:30', '00:30'), night('23:45', '00:05')],
};
const worker = {
  open: [night('23:00', '01:15')],
  busy: [night('23:55', '00:15')],
};
const resources = [bays, worker];

function clock(offset) {
  const hour = String(Math.floor(offset / 60) % 24).padStart(2, '0');
  const minute = String(offset % 60).padStart(2, '0');
  return `${hour}:${minute}${offset >= 1440 ? ' (+1 day)' : ''}`;
}

console.log('Common openings');
for (const { start, end } of availability(resources)) {
  console.log(`  ${clock(start)} to ${clock(end)}`);
}
console.log('Possible repair starts');
for (const { start } of slots(resources, { duration: 30, step: 15 })) {
  console.log(`  ${clock(start)}`);
}
