# Field Visits (works without signal)

React Native (Expo, TypeScript) app for a field agent to log shop visits with no signal and trust nothing is lost.

## Run
```bash
npm install
npm start           # press i (iOS simulator) / a (Android emulator), or scan the QR with Expo Go
npm run check       # typecheck + unit tests (also runs in CI)
```
Tip: flip **Simulate offline** in the app, log a few visits, then switch it off and watch them sync.

## What it does
- **Two screens**: today's visits, and a form (shop name, outcome, note).
- **Saved on the phone first** (AsyncStorage), so visits survive restarts and missing signal.
- **Sync status per visit**: `Not synced` / `Retrying (n)` / `Synced`.
- **Dashboard**: visits, orders and pending counts, an All/Pending filter, and an offline banner.
- **Fake endpoint** (`src/api.ts`): fails ~25% of the time, or always when offline is simulated. It dedupes by visit id, like an idempotent real API.
- **Retry with exponential backoff** (2s, 4s, 8s ... capped at 60s). Triggers: every 5s timer, app start, after saving, app returning to foreground, and the "tap to sync now" button (which skips the wait).

## Look and feel
Dark theme with a crimson accent. Built-in `Animated` API only (no extra dependencies): staggered card reveals, screen slide/fade transitions, press-scale on buttons, a pulsing badge while a visit is unsynced and a pop when it syncs.

## How it is built
| File | Role |
|---|---|
| `src/visits.ts` | Storage + sync/retry logic. Storage and sender are injected, so it is testable without a device. |
| `src/api.ts` | Fake endpoint |
| `App.tsx` | UI (list + form) |
| `__tests__/visits.test.ts` | 9 tests: persistence, backoff, retry timing, force sync, no double send, corrupted storage, and the race below |

**Decision worth knowing:** storage is read-modify-write, so a naive sync can overwrite a visit saved while the network call is in flight, which is exactly the "nothing is lost" failure. Writes are serialised with a small lock, and sync results are merged into a *fresh* read of storage. There is a test for it.

## How I checked my work
`npm run check` (strict TypeScript + 9 Jest tests) passes. I have not recorded a screen video and did not test on a physical device.

## Where I stopped
Core is done. Skipped stretches: shop photo, screen recording.

## What I'd change with more time
Photo capture needs the file copied out of the picker's cache into app storage, otherwise the OS can delete it and break the "nothing is lost" promise, so I left it out rather than ship it half-safe. Next I would add that, then NetInfo so sync fires the instant signal returns instead of on the timer, and swap the fake endpoint for a real one using the visit `id` as an idempotency key.
