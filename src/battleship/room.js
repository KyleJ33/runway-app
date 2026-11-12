// Pure state transitions for a room document. Each returns the next room, or
// undefined when the action no longer applies (so the transaction aborts).
//
// Secrecy model: a player's fleet never goes into the shared room while the
// game is running. It stays on that player's device; the room only holds a
// SHA-256 commitment. When a shot comes in, the defender's own client resolves
// it and publishes hit/miss. At the end both fleets are revealed and each side
// audits the other's answers against its commitment.

const now = () => Date.now();
export const other = (slot) => (slot === 'p1' ? 'p2' : 'p1');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode() {
  return Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
}

const freshRound = (round, first) => ({
  round,
  status: 'placing', // placing -> playing -> over
  turn: first,
  firstTurn: first,
  pending: null, // { by, i } — a shot waiting for the defender to answer
  shots: { p1: [], p2: [] }, // shots fired BY each player
  winner: null,
  endReason: null, // 'sunk' | 'forfeit'
  reveal: { p1: null, p2: null },
  rematch: { p1: false, p2: false },
});

const player = (id, name) => ({ id, name, ready: false, commit: null });

export function createRoom(code, me, name) {
  return {
    code,
    createdAt: now(),
    updatedAt: now(),
    players: { p1: player(me, name), p2: null },
    ...freshRound(1, 'p1'),
  };
}

/** Which seat `me` holds in this room, or null. */
export function seatOf(room, me) {
  if (!room) return null;
  if (room.players.p1?.id === me) return 'p1';
  if (room.players.p2?.id === me) return 'p2';
  return null;
}

export function joinRoom(room, me, name) {
  if (!room || seatOf(room, me) || room.players.p2) return undefined;
  return { ...room, updatedAt: now(), players: { ...room.players, p2: player(me, name) } };
}

export function setReady(room, slot, round, commit) {
  if (!room || room.status !== 'placing' || room.round !== round || room.players[slot]?.ready) return undefined;
  const players = { ...room.players, [slot]: { ...room.players[slot], ready: true, commit } };
  const bothReady = players.p1?.ready && players.p2?.ready;
  return { ...room, players, status: bothReady ? 'playing' : 'placing', updatedAt: now() };
}

export function fire(room, slot, i) {
  if (!room || room.status !== 'playing' || room.turn !== slot || room.pending) return undefined;
  if (room.shots[slot].some((s) => s.i === i)) return undefined;
  return { ...room, pending: { by: slot, i }, updatedAt: now() };
}

/** Defender publishes the result of the pending shot. */
export function answer(room, defender, pending, shot, allSunk, fleetReveal) {
  if (!room || room.status !== 'playing' || !room.pending) return undefined;
  if (room.pending.by !== other(defender) || room.pending.i !== pending.i) return undefined;
  const attacker = room.pending.by;
  const next = {
    ...room,
    pending: null,
    shots: { ...room.shots, [attacker]: [...room.shots[attacker], shot] },
    turn: defender,
    updatedAt: now(),
  };
  if (allSunk) {
    next.status = 'over';
    next.winner = attacker;
    next.endReason = 'sunk';
    next.reveal = { ...room.reveal, [defender]: fleetReveal };
  }
  return next;
}

export function forfeit(room, slot, fleetReveal) {
  if (!room || room.status === 'over' || !room.players.p2) return undefined;
  return {
    ...room,
    status: 'over',
    winner: other(slot),
    endReason: 'forfeit',
    pending: null,
    reveal: { ...room.reveal, [slot]: fleetReveal },
    updatedAt: now(),
  };
}

export function reveal(room, slot, round, fleetReveal) {
  if (!room || room.status !== 'over' || room.round !== round || room.reveal[slot]) return undefined;
  return { ...room, reveal: { ...room.reveal, [slot]: fleetReveal }, updatedAt: now() };
}

export function requestRematch(room, slot) {
  if (!room || room.status !== 'over' || room.rematch[slot]) return undefined;
  const rematch = { ...room.rematch, [slot]: true };
  if (!(rematch.p1 && rematch.p2)) return { ...room, rematch, updatedAt: now() };
  const players = {
    p1: { ...room.players.p1, ready: false, commit: null },
    p2: { ...room.players.p2, ready: false, commit: null },
  };
  return { ...room, players, ...freshRound(room.round + 1, other(room.firstTurn)), updatedAt: now() };
}
