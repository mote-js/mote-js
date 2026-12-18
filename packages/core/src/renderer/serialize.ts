/**
 * The state snapshot: what the server knew, handed to the client next to the markup.
 *
 * `mount` must not run the component's `state()` and hope for the same values — the server may have
 * been given data the browser has never fetched. So the renderer records which state fields the render
 * actually read, and this module carries exactly those across (4: only signals that influenced the
 * render). The client seeds them before it binds, which is what makes the first client-side read of a
 * signal agree with the bytes already in the DOM.
 *
 * JSON is the container, and a signal holds more than JSON can say: `undefined`, `NaN`, a `Date`, a
 * `Set`, a `Map`, a `RegExp`, a `bigint`, `-0`. Those get a tagged form under a key no ordinary object
 * uses, and a value that cannot be carried at all — a function, a DOM node, a cycle — is refused with
 * `E_SNAPSHOT_UNSUPPORTED` rather than quietly dropped, because a missing field shows up later as a
 * wrong render far from here.
 */

import { MoteError } from '../err-code/index.js';

/** The snapshot: entries in render order, JSON-safe. */
export type Snapshot = SnapshotEntry[];

/** One restored state field: `id` is the instance path and the field name, see `buildStateId`. */
export type SnapshotEntry = {
  readonly id: string;
  readonly value: unknown;
};

type Tag = 'd' | 'f' | 'i' | 'm' | 'n' | 'q' | 'r' | 's' | 'u' | 'z';

type Tagged = {
  [TAG]: Tag;
  /** The bytes the tag stands for: digits for a bigint, the pair for a regexp, and absent for a constant. */
  value?: unknown;
};

/**
 * Tags whose value is the tag: nothing travels beside them but the name.
 *
 * `undefined` is absent from this table on purpose — a body of a tag with no payload is written by `tag('u')`
 * and read back by its own case, so a miss here means a tag this encoder never emits.
 */
const CONSTANT_TAGS = new Map<Tag, unknown>([
  ['f', -Infinity],
  ['i', Infinity],
  ['n', NaN],
  ['q', -0],
]);

/**
 * The element a page's `load` data travels in, beside the snapshot (6).
 *
 * Two payloads rather than one: a snapshot is keyed by instance path and belongs to the renderer, while loaded
 * data is keyed by route level and belongs to the router, which turns it back into that level's `data` prop.
 * Kept apart, a client-side navigation can arrive with new data and no new signals, and neither reader has to
 * know the other exists.
 */
const DATA_ELEMENT_ID = '__data__';

/** The element the snapshot travels in (4). */
const STATE_ELEMENT_ID = '__state__';

/** Tag key of a non-JSON value. A NUL in a property name is not something data carries. */
const TAG = '\u0000m';

function decode(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(decode);
  }
  if (TAG in value) {
    return decodeTagged(value as Partial<Tagged>);
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = decode(item);
  }
  return out;
}

/** A load map back into values, the way the router reads it on start (6). */
export function decodeLoadData(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new MoteError('E_SNAPSHOT_UNSUPPORTED', { detail: 'the data element is not an object of levels' });
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    out[key] = decode(value);
  }
  return out;
}

/** Snapshot text back into entries. Shapes that are not ours throw rather than returning `undefined`. */
export function decodeSnapshot(json: string): Snapshot {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new MoteError('E_SNAPSHOT_UNSUPPORTED', { detail: 'the state element is not a list' });
  }
  return parsed.map((entry) => {
    // A hand-written `#__state__` is data from outside the framework: an entry is whatever the json parser read,
    // null included, so the shape is asserted as optional and the chain below answers for all of it.
    const item = entry as null | { id?: unknown; value?: unknown };
    if (typeof item?.id !== 'string') {
      throw new MoteError('E_SNAPSHOT_UNSUPPORTED', { detail: 'an entry has no state id' });
    }
    return { id: item.id, value: decode(item.value) };
  });
}

/**
 * The value a tagged object names — the shape the json parser cannot carry on its own (4).
 *
 * A tag with a payload of its own is read here; the ones that only say which constant to hand back are a
 * lookup. An unknown tag means the document came from another build, so it is refused rather than guessed.
 */
function decodeTagged(tagged: Partial<Tagged>): unknown {
  const kind = tagged[TAG];
  const raw = tagged.value;
  if (kind === undefined) {
    throw new MoteError('E_SNAPSHOT_UNSUPPORTED', { detail: 'a tagged value carries no tag name' });
  }
  switch (kind) {
    case 'd':
      return new Date(String(raw));
    case 'm':
      return new Map((raw as [unknown, unknown][]).map(([key, item]) => [decode(key), decode(item)]));
    case 'r': {
      const [source, flags] = raw as [string, string];
      return new RegExp(source, flags);
    }
    case 's':
      return new Set((raw as unknown[]).map(decode));
    case 'u':
      return undefined;
    case 'z':
      return BigInt(String(raw));
    default: {
      // The type says `never` here, but the tag was read out of a document another build may have written,
      // so the name is taken from the object rather than from the union the encoder knows (4).
      const constant = CONSTANT_TAGS.get(kind);
      if (constant === undefined) {
        throw new MoteError('E_SNAPSHOT_UNSUPPORTED', {
          detail: `unknown tag "${kind}"`,
        });
      }
      return constant;
    }
  }
}

function encode(value: unknown, where: string, seen: Set<object>): unknown {
  if (value === undefined) {
    return tag('u');
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return encodeNumber(value);
  }
  if (typeof value === 'bigint') {
    return tag('z', value.toString());
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw new MoteError('E_SNAPSHOT_UNSUPPORTED', {
      detail: `a ${typeof value} cannot cross to the client`,
      state: where,
    });
  }
  if (typeof value !== 'object') {
    return undefined;
  }

  if (seen.has(value)) {
    throw new MoteError('E_SNAPSHOT_UNSUPPORTED', { detail: 'the value refers to itself', state: where });
  }
  seen.add(value);
  try {
    return encodeObject(value, where, seen);
  } finally {
    seen.delete(value);
  }
}

/** JSON text for a level-keyed load map, safe to place inside a `<script>` element. */
export function encodeLoadData(data: Readonly<Record<string, unknown>>): string {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    out[key] = encode(value, `load:${key}`, new Set());
  }
  return JSON.stringify(out).replaceAll('<', '\\u003c');
}

/** The constant a non-finite number stands for, or the number itself. */
function encodeNumber(value: number): unknown {
  if (Object.is(value, -0)) {
    return tag('q');
  }
  if (Number.isNaN(value)) {
    return tag('n');
  }
  if (value === Infinity) {
    return tag('i');
  }
  if (value === -Infinity) {
    return tag('f');
  }
  return value;
}

/**
 * A value the json parser read as an object: its own tagged form when the type is one JSON cannot say, its
 * own keys rebuilt otherwise.
 */
function encodeObject(value: object, where: string, seen: Set<object>): unknown {
  if (value instanceof Date) {
    return tag('d', value.toISOString());
  }
  if (value instanceof RegExp) {
    return tag('r', [value.source, value.flags]);
  }
  if (value instanceof Set) {
    return tag(
      's',
      [...value].map((item) => encode(item, where, seen)),
    );
  }
  if (value instanceof Map) {
    return tag(
      'm',
      [...value].map(([key, item]) => [encode(key, where, seen), encode(item, where, seen)]),
    );
  }
  if (Array.isArray(value)) {
    return value.map((item) => encode(item, where, seen));
  }
  // A plain object and a class instance both travel as their own enumerable data: the renderer cannot
  // ship a constructor, and a component that needs one passes a factory through `helpers` instead.
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = encode(item, `${where}.${key}`, seen);
  }
  return out;
}

/** JSON text for the snapshot, safe to place inside a `<script>` element. */
export function encodeSnapshot(snapshot: Snapshot): string {
  const json = JSON.stringify(
    snapshot.map((entry) => ({ id: entry.id, value: encode(entry.value, entry.id, new Set()) })),
  );
  // `<` only ever appears inside a JSON string here, and `\u003c` decodes back to it: the guard is
  // against `</script>` ending the element early.
  return json.replaceAll('<', '\\u003c');
}

/** The element itself, for a document that carries loaded data (6). */
export function renderDataScript(data: Readonly<Record<string, unknown>>): string {
  return `<script type="application/json" id="${DATA_ELEMENT_ID}">${encodeLoadData(data)}</script>`;
}

/** The element the client looks for (4). It sits next to the markup, not inside a component's nodes. */
export function renderStateScript(snapshot: Snapshot): string {
  return `<script type="application/json" id="${STATE_ELEMENT_ID}">${encodeSnapshot(snapshot)}</script>`;
}

function tag(kind: Tag, value?: unknown): Tagged {
  return value === undefined ? { [TAG]: kind } : { [TAG]: kind, value };
}

export { DATA_ELEMENT_ID, STATE_ELEMENT_ID };
