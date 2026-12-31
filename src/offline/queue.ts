import type { HouseholdContext } from "../households/context";
import type { FeedInput } from "../services/feedService";
import type { DiaperType } from "../services/diaperService";

type Revision = { id: string; updated: string };
export type Change =
  | { kind: "feed"; values: FeedInput; edit?: Revision }
  | {
      kind: "diaper";
      type: DiaperType;
      at: string;
      edit?: { id: string; at: string; type: DiaperType };
    }
  | {
      kind: "sleep";
      start: string;
      end: string | null;
      rate?: string | null;
      edit?: Revision;
    }
  | { kind: "wake"; id: string; start: string; end: string };
export type Entry = { key: string; change: Change };
const encoder = new TextEncoder();
const hash = async (value: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode(value)),
    ),
  ).join("-");
const name = "sleepy-pending-v1";
export const changed = name + "-changed";
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("pending");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
function tx<T>(db: IDBDatabase, run: (s: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction("pending", "readwrite");
    const req = run(t.objectStore("pending"));
    t.oncomplete = () => resolve(req.result);
    t.onabort = () => reject(t.error);
  });
}
export async function clearPending(
  user: string,
  confirmLoss: () => boolean,
  checkOnly = false,
) {
  if (!window.indexedDB || !navigator.locks) return;
  return navigator.locks.request(name, async () => {
    const db = await open();
    try {
      const prefix = (await hash(user)) + "/";
      const range = IDBKeyRange.bound(prefix, prefix + "~");
      if (await tx(db, (s) => s.count(range))) {
        if (!confirmLoss()) throw Error("Cancelled");
        if (!checkOnly) await tx(db, (s) => s.delete(range));
        window.dispatchEvent(new Event(changed));
      }
    } finally {
      db.close();
    }
  });
}
// One authenticated ciphertext per scope. A Web Lock covers decrypt/change/commit across tabs.
export function pending(
  scope: HouseholdContext,
  update?: (rows: Entry[]) => Promise<Entry[]> | Entry[],
) {
  return navigator.locks.request(name, async () => {
    const db = await open();
    try {
      const id =
        (await hash(scope.userId)) +
        "/" +
        (await hash(JSON.stringify([scope.householdId, scope.babyId])));
      const value = await tx(db, (s) => s.get(id));
      const params = {
        name: "AES-GCM",
        additionalData: encoder.encode(id),
        iv: value?.iv,
      };
      const rows: Entry[] = value
        ? JSON.parse(
            new TextDecoder().decode(
              await crypto.subtle.decrypt(params, value.key, value.bytes),
            ),
          )
        : [];
      if (!update) return rows;
      const next = await update(rows);
      if (!next.length) await tx(db, (s) => s.delete(id));
      else {
        const key =
          value?.key ??
          (await crypto.subtle.generateKey(
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"],
          ));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const bytes = await crypto.subtle.encrypt(
          { ...params, iv },
          key,
          encoder.encode(JSON.stringify(next)),
        );
        await tx(db, (s) => s.put({ iv, key, bytes }, id));
      }
      window.dispatchEvent(new Event(changed));
      return next;
    } finally {
      db.close();
    }
  });
}
export function append(rows: Entry[], change: Change) {
  if (
    change.kind === "sleep" &&
    !change.end &&
    rows.some((r) => r.change.kind === "sleep" && !r.change.end)
  )
    throw Error("Duplicate start");
  if (
    change.kind === "wake" &&
    rows.some((r) => r.change.kind === "wake" && r.change.id === change.id)
  )
    throw Error("Duplicate stop");
  return [...rows, { key: crypto.randomUUID(), change }];
}
