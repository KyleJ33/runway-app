// Room storage. Uses Firestore (the same project as the Runway app) when it is
// configured, so two people on different devices can play. Without Firebase
// config it falls back to localStorage + BroadcastChannel, which works between
// tabs of one browser — handy for local development.
//
// API:
//   subscribe(code, cb) -> unsubscribe     cb(room | null) on every change
//   transact(code, fn)  -> Promise<room|undefined>
//       fn(current | null) returns the next room, or undefined to abort.
//       fn may run more than once (Firestore retries), so keep it pure.

const COLLECTION = 'broadside_rooms';

export const firebaseConfigured = Boolean(import.meta.env.VITE_FIREBASE_PROJECT_ID);

let storePromise;
export function getStore() {
  if (!storePromise) storePromise = firebaseConfigured ? firestoreStore() : Promise.resolve(localStore());
  return storePromise;
}

async function firestoreStore() {
  const [{ db }, fs] = await Promise.all([import('../firebase.js'), import('firebase/firestore')]);
  const ref = (code) => fs.doc(db, COLLECTION, code);
  return {
    mode: 'online',
    subscribe(code, cb, onError) {
      return fs.onSnapshot(
        ref(code),
        (snap) => cb(snap.exists() ? snap.data() : null),
        (err) => { console.error('Room subscription error', err); onError?.(err); },
      );
    },
    async transact(code, fn) {
      return fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(ref(code));
        const next = fn(snap.exists() ? snap.data() : null);
        if (next !== undefined) tx.set(ref(code), next);
        return next;
      });
    },
  };
}

function localStore() {
  const key = (code) => `broadside_room_${code}`;
  const listeners = new Map(); // code -> Set<cb>
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('broadside') : null;
  const read = (code) => {
    try { return JSON.parse(localStorage.getItem(key(code))) || null; } catch { return null; }
  };
  const emit = (code) => listeners.get(code)?.forEach((cb) => cb(read(code)));
  channel?.addEventListener('message', (e) => emit(e.data));
  window.addEventListener('storage', (e) => {
    if (e.key?.startsWith('broadside_room_')) emit(e.key.slice('broadside_room_'.length));
  });
  return {
    mode: 'local',
    subscribe(code, cb) {
      if (!listeners.has(code)) listeners.set(code, new Set());
      listeners.get(code).add(cb);
      queueMicrotask(() => cb(read(code)));
      return () => listeners.get(code)?.delete(cb);
    },
    async transact(code, fn) {
      const next = fn(read(code));
      if (next !== undefined) {
        localStorage.setItem(key(code), JSON.stringify(next));
        emit(code);
        channel?.postMessage(code);
      }
      return next;
    },
  };
}
