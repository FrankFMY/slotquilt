# Slotquilt

A repair needs a worker and one of two bays for 30 continuous minutes.
When can it start? In this example both bays are occupied from 09:30 to
10:00. The worker and a bay are free for the full job at **09:00** and **10:00**.

[Build from source](#run-from-source) · [Release v0.1.0](https://github.com/FrankFMY/slotquilt/releases/tag/v0.1.0) · [MIT](https://github.com/FrankFMY/slotquilt/blob/main/LICENSE)

```sh
npm install https://github.com/FrankFMY/slotquilt/releases/download/v0.1.0/frankfmy-slotquilt-0.1.0.tgz
```

This installs `@frankfmy/slotquilt` from the [GitHub release](https://github.com/FrankFMY/slotquilt/releases/tag/v0.1.0). The pinned archive is ready to use; there is no build step in your application. To verify the download separately, compare its SHA-256 with `SHA256SUMS` on the release page.

```js
import { shift, slots } from '@frankfmy/slotquilt';

const worker = { open: [shift('09:00', '10:30')] };
const bays = {
  capacity: 2,
  open: [shift('08:00', '12:00')],
  busy: [shift('09:00', '10:00'), shift('09:30', '10:15')],
};

console.log([...slots([worker, bays], { duration: 30, step: 15 })]);
// [{ start: 540, end: 570 }, { start: 600, end: 630 }]
```

![One worker and one of two bays are free together from 09:00 to 09:30 and from 10:00 to 10:30.](https://raw.githubusercontent.com/FrankFMY/slotquilt/v0.1.0/assets/availability.png)

## Run from source

Use Node.js 22 or later. From the repository root, install the locked
development dependencies, type-check, build, run tests and run the overnight example.

```sh
npm ci --ignore-scripts && npm run verify
```

Run `npm run example` to repeat the example after building. To use the built
ES module in another project, create a local tarball in the repository root.

```sh
npm pack --ignore-scripts
```

From the consuming project, install the tarball using its actual path, then
use the package import above in an `.mjs` file. The package includes TypeScript
declarations and has no runtime dependencies.

```sh
npm install --ignore-scripts /path/to/slotquilt/frankfmy-slotquilt-0.1.0.tgz
```

## API

All exports are named. Inputs are read-only and results are fresh objects.
Use dense arrays and plain objects. Every numeric field must be a safe integer.
Offsets are nonnegative. Counts, duration and step must be positive.
Omit optional fields to use defaults. Malformed inputs throw synchronously
(`TypeError` for invalid types or array shapes, `RangeError` for invalid
values, clocks or an empty resource list).

The exported types have the following shapes, with read-only fields.

```ts
type Interval = { start: number, end: number }
type BusyInterval = Interval & { units?: number }
type Resource = {
  open: readonly Interval[]
  capacity?: number
  required?: number
  busy?: readonly BusyInterval[]
}
type SlotOptions = { duration: number, step: number, origin?: number }
type ShiftOptions = { overnight?: boolean }
```

### `merge(intervals: readonly Interval[]): Interval[]`

Intervals are half-open minute ranges `[start, end)` with `start < end`.
Returns their sorted union, joining overlaps and touching endpoints.
An empty array returns an empty array.

### `availability(resources: readonly Resource[]): Interval[]`

Returns the maximal continuous ranges common to all resources, in start order.
Supply at least one resource. An empty `open` means no availability.

- Each resource pools interchangeable units. Its openings form a union, so
  overlapping openings never increase capacity.
- `capacity`, `required` and each booking's `units` default to 1. `busy` defaults
  to an empty array. All active bookings count, including duplicates.
- A resource must be open with `capacity - used >= required`. Excess bookings
  block the affected time. Requiring more than capacity gives no availability.
  The sweep totals units exactly with internal `bigint` arithmetic and processes
  simultaneous changes together.

### `slots(resources: readonly Resource[], options: SlotOptions): IterableIterator<Interval>`

Validates inputs and computes availability at call time. The single-use iterator
then yields every fitting window in start order. Starts are `origin + k * step`
for any integer `k`, including negative values. The default origin is 0.
The grid continues across gaps. A window may end exactly at closing time.

Overlapping results are alternatives. Selecting a slot does not reserve it.
For large ranges, use `for...of` and stop when enough choices have been found.
The sweep sorts interval endpoints and the iterator skips directly to grid
positions without scanning intermediate minutes.

### `minute(text: string): number`

Parses exactly `HH:mm` from `00:00` through `23:59` as minutes since midnight.

### `shift(from: string, until: string, options?: ShiftOptions): Interval`

Uses the same clock format and additionally accepts `24:00` as the end only.
By default the end must be later. With `overnight: true`, an earlier or equal
end gains 1440 minutes, so equal clocks cover a full day. A later end stays
on the same day. For example, `shift('23:30', '00:15', { overnight: true })`
returns `{ start: 1410, end: 1455 }`.

All offsets share a linear timeline. To place a separate post-midnight range
on the next day, add 1440 to both endpoints. There is no calendar, time zone
or daylight saving adjustment.

## Author

**Artem Prianishnikov** · [GitHub](https://github.com/FrankFMY) · [npm](https://www.npmjs.com/~frankfmy) · [Website](https://frankfmy.com)

[Telegram](https://t.me/FrankFMY) · [LinkedIn](https://www.linkedin.com/in/frankfmy/) · [X](https://x.com/FrankFMY) · [Email](mailto:frankfmy@proton.me) · [Gmail](mailto:Pryanishnikovartem@gmail.com)

[MIT License](https://github.com/FrankFMY/slotquilt/blob/main/LICENSE) · Copyright 2026 Artem Prianishnikov (FrankFMY).
