/** A half-open range [start, end) of nonnegative safe integer minutes, start < end. */
export interface Interval {
  readonly start: number;
  readonly end: number;
}

/** A reservation consumes one unit unless a positive unit count is supplied. */
export interface BusyInterval extends Interval {
  readonly units?: number;
}

/** One pool of interchangeable units. Capacity and required units each default to one. */
export interface Resource {
  /** Overlapping and touching openings form a union. */
  readonly open: readonly Interval[];
  readonly capacity?: number;
  readonly required?: number;
  /** Concurrent reservations add together, including duplicates. Defaults to empty. */
  readonly busy?: readonly BusyInterval[];
}

/** Window length and grid spacing are positive safe integer minutes. */
export interface SlotOptions {
  readonly duration: number;
  readonly step: number;
  /** Nonnegative grid anchor, default 0. Starts may precede the anchor. */
  readonly origin?: number;
}

/** Permit an earlier or equal end clock to fall on the following day. */
export interface ShiftOptions {
  readonly overnight?: boolean;
}

function record(value: unknown, label: string): void {
  if (typeof value !== 'object' || value === null ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new TypeError(`${label} must be a plain object`);
  }
}

function dense(value: unknown, label: string): void {
  if (!Array.isArray(value)) throw new TypeError(`${label} must be an array`);
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) throw new TypeError(`${label} must not contain holes`);
  }
}

function integer(value: number, label: string, min = 0): number {
  if (typeof value !== 'number') throw new TypeError(`${label} must be a number`);
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${label} must be a safe integer >= ${min}`);
  }
  return value;
}

function range(interval: Interval): Interval {
  record(interval, 'interval');
  const start = integer(interval.start, 'start');
  const end = integer(interval.end, 'end');
  if (end <= start) throw new RangeError('end must be later than start');
  return { start, end };
}

/** Return fresh, sorted intervals covering the union, joining even touching ranges. */
export function merge(intervals: readonly Interval[]): Interval[] {
  return availability([{ open: intervals }]);
}

interface Pool {
  openings: number;
  used: bigint;
  readonly limit: bigint;
}

interface Change {
  time: number;
  pool: Pool;
  openings: number;
  units: bigint;
}

function ready(pool: Pool): boolean {
  return pool.openings > 0 && pool.used <= pool.limit;
}

/**
 * Return maximal ranges where every resource is open and has enough spare units.
 * Requires at least one resource. Excess demand makes a resource unavailable.
 * Sweeps sorted endpoints, tracking exact usage even above the safe integer limit.
 */
export function availability(resources: readonly Resource[]): Interval[] {
  dense(resources, 'resources');
  if (!resources.length) throw new RangeError('at least one resource is required');

  const changes: Change[] = [];
  for (const resource of resources) {
    record(resource, 'resource');
    const capacity = 'capacity' in resource ? integer(resource.capacity, 'capacity', 1) : 1;
    const required = 'required' in resource ? integer(resource.required, 'required', 1) : 1;
    const pool: Pool = { openings: 0, used: 0n, limit: BigInt(capacity - required) };

    dense(resource.open, 'open');
    for (const interval of resource.open) {
      const { start, end } = range(interval);
      changes.push({ time: start, pool, openings: 1, units: 0n },
                   { time: end, pool, openings: -1, units: 0n });
    }
    const busy = 'busy' in resource ? resource.busy : [];
    dense(busy, 'busy');
    for (const booking of busy) {
      const { start, end } = range(booking);
      const units = 'units' in booking ? BigInt(integer(booking.units, 'units', 1)) : 1n;
      changes.push({ time: start, pool, openings: 0, units },
                   { time: end, pool, openings: 0, units: -units });
    }
  }

  changes.sort((a, b) => a.time - b.time);
  let count = 0;
  let start = 0;
  const result: Interval[] = [];
  for (let i = 0; i < changes.length;) {
    const time = changes[i]!.time;
    const wasAvailable = count === resources.length;
    // Decide continuity only after all starts and ends at this minute.
    do {
      const change = changes[i++]!;
      const pool = change.pool;
      if (ready(pool)) count--;
      pool.openings += change.openings;
      pool.used += change.units;
      if (ready(pool)) count++;
    } while (changes[i]?.time === time);

    if (count === resources.length) {
      if (!wasAvailable) start = time;
    } else if (wasAvailable) {
      result.push({ start, end: time });
    }
  }
  return result;
}

/**
 * Validate and snapshot availability now, then lazily yield every fitting window
 * in start order. Starts differ from origin by an integer multiple of step.
 * Overlapping windows are alternatives. The iterator is single-use.
 */
export function slots(resources: readonly Resource[], options: SlotOptions): IterableIterator<Interval> {
  record(options, 'slot options');
  const duration = integer(options.duration, 'duration', 1);
  const step = integer(options.step, 'step', 1);
  const origin = 'origin' in options ? integer(options.origin, 'origin') : 0;
  return windows(availability(resources), duration, step, origin);
}

function* windows(intervals: Interval[], duration: number, step: number, origin: number) {
  for (const { start, end } of intervals) {
    const last = end - duration;
    if (last < start) continue;
    // Check headroom before either addition, including the final grid step.
    const remainder = (origin - start) % step;
    const offset = remainder < 0 ? remainder + step : remainder;
    if (offset > last - start) continue;
    for (let t = start + offset; ; t += step) {
      yield { start: t, end: t + duration };
      if (step > last - t) break;
    }
  }
}

/** Parse an exact HH:mm clock (00:00 through 23:59) into minutes after midnight. */
export function minute(text: string): number {
  if (typeof text !== 'string') throw new TypeError('clock must be a string');
  if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(text)) {
    throw new RangeError('expected HH:mm from 00:00 to 23:59');
  }
  return Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
}

/**
 * Convert two clocks to a linear interval. Only the end may be 24:00.
 * With overnight enabled, an earlier or equal end gains 1440 minutes
 * (equal clocks span a full day). A later end always stays on the same day.
 */
export function shift(from: string, until: string, options: ShiftOptions = {}): Interval {
  record(options, 'shift options');
  if ('overnight' in options && typeof options.overnight !== 'boolean') {
    throw new TypeError('overnight must be a boolean');
  }
  const start = minute(from);
  let end = until === '24:00' ? 1440 : minute(until);
  if (end <= start) {
    if (!options.overnight) throw new RangeError('an earlier or equal end requires overnight: true');
    end += 1440;
  }
  return { start, end };
}
