jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

import { addVisit, loadVisits, syncPending, backoff, summarize, type Storage } from '../src/visits';

const memoryStorage = (): Storage => {
  const m: Record<string, string> = {};
  return { getItem: async (k) => m[k] ?? null, setItem: async (k, v) => { m[k] = v; } };
};
const form = { shop: ' Raj Store ', outcome: 'Order placed', note: 'x' };

test('visit is persisted locally as unsynced', async () => {
  const s = memoryStorage();
  await addVisit(form, s);
  const [v] = await loadVisits(s);
  expect(v).toMatchObject({ shop: 'Raj Store', synced: false });
});

test('failed sync keeps the visit and schedules a backoff retry', async () => {
  const s = memoryStorage();
  await addVisit(form, s, 0);
  const [v] = await syncPending({ send: async () => { throw new Error('offline'); }, storage: s, now: 1000 });
  expect(v).toMatchObject({ synced: false, attempts: 1, nextRetryAt: 1000 + backoff(1) });
});

test('visit is not retried before nextRetryAt, but is after', async () => {
  const s = memoryStorage();
  await addVisit(form, s, 0);
  const send = jest.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue({});
  await syncPending({ send, storage: s, now: 1000 });
  await syncPending({ send, storage: s, now: 1500 });
  expect(send).toHaveBeenCalledTimes(1);
  const [v] = await syncPending({ send, storage: s, now: 1000 + backoff(1) });
  expect(send).toHaveBeenCalledTimes(2);
  expect(v.synced).toBe(true);
});

test('backoff doubles and is capped', () => {
  expect([backoff(1), backoff(2), backoff(3)]).toEqual([2000, 4000, 8000]);
  expect(backoff(20)).toBe(60000);
});

test('a visit added while a sync is in flight is not lost', async () => {
  const s = memoryStorage();
  await addVisit(form, s, 0);
  const send = async () => { await addVisit({ ...form, shop: 'Second' }, s, 5); };
  const result = await syncPending({ send, storage: s, now: 10 });
  expect(result.map((v) => v.shop).sort()).toEqual(['Raj Store', 'Second']);
  expect((await loadVisits(s)).find((v) => v.shop === 'Raj Store')?.synced).toBe(true);
});

test('force sync ignores the backoff window', async () => {
  const s = memoryStorage();
  await addVisit(form, s, 0);
  await syncPending({ send: async () => { throw new Error('x'); }, storage: s, now: 1000 });
  const send = jest.fn().mockResolvedValue({});
  await syncPending({ send, storage: s, now: 1001, force: true });
  expect(send).toHaveBeenCalledTimes(1);
});

test('already synced visits are never sent again', async () => {
  const s = memoryStorage();
  await addVisit(form, s, 0);
  const send = jest.fn().mockResolvedValue({});
  await syncPending({ send, storage: s, now: 1 });
  await syncPending({ send, storage: s, now: 999999, force: true });
  expect(send).toHaveBeenCalledTimes(1);
});

test('corrupted storage does not crash loading', async () => {
  const s = memoryStorage();
  await s.setItem('visits.v1', '{not json');
  expect(await loadVisits(s)).toEqual([]);
});

test('summarize counts visits, orders and pending', async () => {
  const s = memoryStorage();
  await addVisit(form, s, 0);
  await addVisit({ ...form, outcome: 'Closed' }, s, 1);
  const visits = await loadVisits(s);
  visits[0].synced = true;
  expect(summarize(visits)).toEqual({ total: 2, orders: 1, pending: 1 });
});
