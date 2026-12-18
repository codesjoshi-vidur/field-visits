import type { Visit } from './visits';

export const network = { offline: false };

export const received = new Set<string>();

export async function sendVisit(visit: Visit): Promise<{ ok: true; id: string }> {
  await new Promise((r) => setTimeout(r, 500));
  if (network.offline || Math.random() < 0.25) throw new Error('Network request failed');
  received.add(visit.id);
  return { ok: true, id: visit.id };
}
