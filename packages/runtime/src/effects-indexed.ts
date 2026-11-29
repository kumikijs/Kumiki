import type { EffectResult } from "./core.ts";
import { decodeOf, decodeRefusal } from "./effects-decode.ts";
import { _stdlibCore } from "./stdlib.ts";

export type IndexedDbStore = { name: string; key: string; indexes?: string[] };
export type IndexedDbCfg = {
  name: string;
  version: number;
  stores: IndexedDbStore[];
};

export type IndexRange = {
  lower?: unknown;
  upper?: unknown;
  lowerOpen?: boolean;
  upperOpen?: boolean;
};

const handles = new WeakMap<IndexedDbCfg, Promise<IDBDatabase>>();

// `blocked` is only a notice: the same request still ends in `success` or `error` once every
// other connection closes, so the open keeps waiting for that end instead of failing. Nothing
// times the wait out, so the notice is reported.
function openDb(cfg: IndexedDbCfg): Promise<IDBDatabase> {
  const cached = handles.get(cfg);
  if (cached) return cached;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this environment"));
      return;
    }
    const req = indexedDB.open(cfg.name, cfg.version);
    req.onblocked = (ev) =>
      console.warn(
        `kumiki: app.indexed-db "${cfg.name}" upgrade ${ev.oldVersion} -> ${ev.newVersion} is blocked by other open connections; indexed-* effects wait until they close`,
      );
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of cfg.stores) {
        const store = db.objectStoreNames.contains(s.name)
          ? req.transaction?.objectStore(s.name)
          : db.createObjectStore(s.name, { keyPath: s.key });
        if (store && s.indexes) {
          for (const idx of s.indexes) {
            if (!store.indexNames.contains(idx)) store.createIndex(idx, idx);
          }
        }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        forget();
      };
      // `close` fires only when the browser closes the connection (site data cleared, eviction),
      // never for `db.close()`, which is why `onversionchange` forgets the connection itself.
      db.onclose = forget;
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
  // Forgets this open only while it is still the one kept for `cfg`.
  const forget = (): void => {
    if (handles.get(cfg) === p) handles.delete(cfg);
  };
  handles.set(cfg, p);
  p.catch(forget);
  return p;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function ensureCfg(cfg: IndexedDbCfg | undefined): cfg is IndexedDbCfg {
  return cfg !== undefined && Array.isArray(cfg.stores) && cfg.stores.length > 0;
}

export async function indexedRead(input: unknown, cfg?: IndexedDbCfg): Promise<EffectResult> {
  const x = input as { store: string; key?: unknown } | undefined;
  if (x?.key !== undefined)
    return pointRead(x as { store: string; key: string; decode?: unknown }, cfg);
  return indexedQuery(input, cfg);
}

// A stored record is a structured clone, not a text, so `Decoder.Text` and `Decoder.Bytes` have
// nothing to read, and `Decoder.Json(T)` parses nothing: it checks the record where it is, writing
// each `Time` it reads from text back and removing each key its type does not declare, so the point
// read delivers the record it checked.
const CANNOT_READ = { text: "Decoder.Text", bytes: "Decoder.Bytes" } as const;

/**
 * `v` with each array and plain object at a position of its own, and anything else (a `Bytes`, a
 * `File`'s `Blob`) as it is. A structured clone keeps one object met at two positions as one, and
 * the check prunes each position for its own type, so without this a key it removes at one
 * position would go from the other too. An object met again inside itself is a cycle, which has no
 * end to copy, so the copy holds its own copy there, a cycle as the record was. Each key is
 * defined rather than assigned, so a `__proto__` key stays a key.
 */
function unshared(v: unknown, within = new Map<object, object>()): unknown {
  if (v === null || typeof v !== "object") return v;
  const p = Object.getPrototypeOf(v);
  if (!Array.isArray(v) && p !== null && Object.getPrototypeOf(p) !== null) return v;
  const met = within.get(v);
  if (met) return met;
  const copy = Array.isArray(v) ? new Array(v.length) : {};
  within.set(v, copy);
  for (const [k, x] of Object.entries(v)) {
    const value = unshared(x, within);
    Object.defineProperty(copy, k, { value, writable: true, enumerable: true, configurable: true });
  }
  within.delete(v);
  return copy;
}

async function pointRead(
  input: { store: string; key: string; decode?: unknown },
  cfg?: IndexedDbCfg,
): Promise<EffectResult> {
  if (!ensureCfg(cfg)) {
    return { kind: "err", value: "app.indexed-db is not declared" };
  }
  try {
    const decode = decodeOf(input.decode);
    if (typeof decode === "object") return { kind: "err", value: decode.refused };
    if (decode === "text" || decode === "bytes") {
      const value = `decode failed: indexed.read holds records, which ${CANNOT_READ[decode]} cannot read`;
      return { kind: "err", value };
    }
    const db = await openDb(cfg);
    const tx = db.transaction(input.store, "readonly");
    const value = await reqToPromise(tx.objectStore(input.store).get(input.key));
    if (value === undefined) return { kind: "ok", value: _stdlibCore.None };
    if (decode === "none") return { kind: "ok", value: _stdlibCore.Some(null) };
    const record = typeof decode === "function" ? unshared(value) : value;
    const refused = decodeRefusal(decode, record);
    if (refused) return { kind: "err", value: refused };
    return { kind: "ok", value: _stdlibCore.Some(record) };
  } catch (e) {
    return { kind: "err", value: String(e) };
  }
}

export async function indexedWrite(input: unknown, cfg?: IndexedDbCfg): Promise<EffectResult> {
  if (!ensureCfg(cfg)) {
    return { kind: "err", value: "app.indexed-db is not declared" };
  }
  try {
    const { store, key, value } = input as { store: string; key: string; value: unknown };
    const db = await openDb(cfg);
    const tx = db.transaction(store, "readwrite");
    const os = tx.objectStore(store);
    const record =
      value && typeof value === "object"
        ? { ...(value as Record<string, unknown>), [os.keyPath as string]: key }
        : value;
    await reqToPromise(os.put(record));
    return { kind: "ok", value: null };
  } catch (e) {
    return { kind: "err", value: String(e) };
  }
}

export async function indexedDelete(input: unknown, cfg?: IndexedDbCfg): Promise<EffectResult> {
  if (!ensureCfg(cfg)) {
    return { kind: "err", value: "app.indexed-db is not declared" };
  }
  try {
    const { store, key } = input as { store: string; key: string };
    const db = await openDb(cfg);
    const tx = db.transaction(store, "readwrite");
    await reqToPromise(tx.objectStore(store).delete(key));
    return { kind: "ok", value: null };
  } catch (e) {
    return { kind: "err", value: String(e) };
  }
}

export async function indexedQuery(input: unknown, cfg?: IndexedDbCfg): Promise<EffectResult> {
  const x = input as { store: string; index?: unknown; range?: unknown };
  if (!ensureCfg(cfg)) {
    return { kind: "err", value: "app.indexed-db is not declared" };
  }
  try {
    const db = await openDb(cfg);
    const tx = db.transaction(x.store, "readonly");
    const indexName = unwrapOption(x.index) as string | undefined;
    const range = toKeyRange(unwrapOption(x.range) as IndexRange | undefined);
    const source = indexName ? tx.objectStore(x.store).index(indexName) : tx.objectStore(x.store);
    const values = await reqToPromise(source.getAll(range));
    return { kind: "ok", value: values };
  } catch (e) {
    return { kind: "err", value: String(e) };
  }
}

function unwrapOption(v: unknown): unknown {
  if (v && typeof v === "object" && "_tag" in v) {
    const tag = (v as { _tag: string })._tag;
    if (tag === "None") return undefined;
    if (tag === "Some") return (v as unknown as { _0: unknown })._0;
  }
  return v;
}

function toKeyRange(r: IndexRange | undefined): IDBKeyRange | undefined {
  if (!r) return undefined;
  const lower = unwrapOption(r.lower);
  const upper = unwrapOption(r.upper);
  if (lower !== undefined && upper !== undefined) {
    return IDBKeyRange.bound(
      lower as IDBValidKey,
      upper as IDBValidKey,
      r.lowerOpen ?? false,
      r.upperOpen ?? false,
    );
  }
  if (lower !== undefined)
    return IDBKeyRange.lowerBound(lower as IDBValidKey, r.lowerOpen ?? false);
  if (upper !== undefined)
    return IDBKeyRange.upperBound(upper as IDBValidKey, r.upperOpen ?? false);
  return undefined;
}
