import AsyncStorage from '@react-native-async-storage/async-storage';

export type Visit = {
  id: string;
  shop: string;
  outcome: string;
  note: string;
  createdAt: number;
  synced: boolean;
  attempts: number;
  nextRetryAt: number;
};
export type VisitInput = { shop: string; outcome: string; note?: string };
export type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
export type Sender = (visit: Visit) => Promise<unknown>;

const KEY = 'visits.v1';
const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 60000;

export const backoff = (attempts: number): number =>
  Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempts - 1));

export async function loadVisits(storage: Storage = AsyncStorage): Promise<Visit[]> {
  const raw = await storage.getItem(KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Visit[];
  } catch {
    return [];
  }
}

const save = (storage: Storage, visits: Visit[]) => storage.setItem(KEY, JSON.stringify(visits));

let chain: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const result = chain.then(fn, fn);
  chain = result.catch(() => undefined);
  return result;
}

export function addVisit(
  { shop, outcome, note }: VisitInput,
  storage: Storage = AsyncStorage,
  now: number = Date.now(),
): Promise<Visit[]> {
  return locked(async () => {
    const visits = await loadVisits(storage);
    const visit: Visit = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      shop: shop.trim(),
      outcome,
      note: (note || '').trim(),
      createdAt: now,
      synced: false,
      attempts: 0,
      nextRetryAt: 0,
    };
    const next = [visit, ...visits];
    await save(storage, next);
    return next;
  });
}

let running = false;

export async function syncPending({
  send,
  storage = AsyncStorage,
  now = Date.now(),
  force = false,
}: {
  send: Sender;
  storage?: Storage;
  now?: number;
  force?: boolean;
}): Promise<Visit[]> {
  if (running) return loadVisits(storage);
  running = true;
  try {
    const due = (await loadVisits(storage)).filter(
      (v) => !v.synced && (force || v.nextRetryAt <= now),
    );
    const results = new Map<string, boolean>();
    for (const v of due) {
      try {
        await send(v);
        results.set(v.id, true);
      } catch {
        results.set(v.id, false);
      }
    }
    return await locked(async () => {
      const fresh = await loadVisits(storage);
      for (const v of fresh) {
        const ok = results.get(v.id);
        if (ok === undefined) continue;
        if (ok) {
          v.synced = true;
          v.nextRetryAt = 0;
        } else {
          v.attempts += 1;
          v.nextRetryAt = now + backoff(v.attempts);
        }
      }
      await save(storage, fresh);
      return fresh;
    });
  } finally {
    running = false;
  }
}

export function summarize(visits: Visit[]) {
  return {
    total: visits.length,
    orders: visits.filter((v) => v.outcome === 'Order placed').length,
    pending: visits.filter((v) => !v.synced).length,
  };
}
