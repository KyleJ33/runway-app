// Pure game rules for Broadside (no React, no network).
// Cells are addressed by a single index: i = row * SIZE + col.

export const SIZE = 10;
export const ROWS = 'ABCDEFGHIJ';

export const FLEET = [
  { id: 'carrier', name: 'Carrier', len: 5 },
  { id: 'battleship', name: 'Battleship', len: 4 },
  { id: 'cruiser', name: 'Cruiser', len: 3 },
  { id: 'submarine', name: 'Submarine', len: 3 },
  { id: 'destroyer', name: 'Destroyer', len: 2 },
];

export const shipName = (id) => FLEET.find((s) => s.id === id)?.name || id;
export const cellLabel = (i) => `${ROWS[Math.floor(i / SIZE)]}${(i % SIZE) + 1}`;

/** Cells covered by a ship starting at index `i`, or null if it runs off the board. */
export function shipCells(i, len, horiz) {
  const r = Math.floor(i / SIZE);
  const c = i % SIZE;
  if (horiz ? c + len > SIZE : r + len > SIZE) return null;
  return Array.from({ length: len }, (_, k) => (horiz ? i + k : i + k * SIZE));
}

/** Map of cell index -> ship id for a placed fleet. */
export function occupancy(ships) {
  const map = new Map();
  for (const s of ships) for (const cell of shipCells(s.i, s.len, s.horiz) || []) map.set(cell, s.id);
  return map;
}

export function canPlace(ships, id, i, len, horiz) {
  const cells = shipCells(i, len, horiz);
  if (!cells) return false;
  const occ = occupancy(ships.filter((s) => s.id !== id));
  return cells.every((cell) => !occ.has(cell));
}

export function randomFleet() {
  for (;;) {
    const ships = [];
    let ok = true;
    for (const { id, len } of FLEET) {
      let placed = false;
      for (let tries = 0; tries < 200 && !placed; tries++) {
        const horiz = Math.random() < 0.5;
        const i = Math.floor(Math.random() * SIZE * SIZE);
        if (canPlace(ships, id, i, len, horiz)) {
          ships.push({ id, len, i, horiz });
          placed = true;
        }
      }
      if (!placed) { ok = false; break; }
    }
    if (ok) return ships;
  }
}

export function isValidFleet(ships) {
  if (!Array.isArray(ships) || ships.length !== FLEET.length) return false;
  for (const f of FLEET) {
    const s = ships.find((x) => x.id === f.id);
    if (!s || s.len !== f.len || !shipCells(s.i, s.len, s.horiz)) return false;
  }
  return occupancy(ships).size === FLEET.reduce((a, f) => a + f.len, 0);
}

/**
 * Resolve an incoming shot against `ships`, given the shots already taken
 * against this fleet. Returns the shot record to publish.
 */
export function resolveShot(ships, priorShots, i) {
  const occ = occupancy(ships);
  const shipId = occ.get(i) || null;
  if (!shipId) return { shot: { i, hit: false, sunk: null }, allSunk: false };
  const hitCells = new Set(priorShots.filter((s) => s.hit).map((s) => s.i));
  hitCells.add(i);
  const ship = ships.find((s) => s.id === shipId);
  const cells = shipCells(ship.i, ship.len, ship.horiz);
  const sunk = cells.every((c) => hitCells.has(c)) ? { id: shipId, cells } : null;
  const allSunk = [...occ.keys()].every((c) => hitCells.has(c));
  return { shot: { i, hit: true, sunk }, allSunk };
}

/** Check that every result an opponent reported matches the fleet they revealed. */
export function auditShots(ships, shots) {
  if (!isValidFleet(ships)) return false;
  for (let n = 0; n < shots.length; n++) {
    const { shot } = resolveShot(ships, shots.slice(0, n), shots[n].i);
    if (shot.hit !== shots[n].hit) return false;
    if ((shot.sunk?.id || null) !== (shots[n].sunk?.id || null)) return false;
  }
  return true;
}

// ── commitment: publish a hash of the fleet at "ready", reveal at the end ──
export function randomSalt() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function fleetString(ships) {
  return FLEET.map((f) => {
    const s = ships.find((x) => x.id === f.id);
    return `${s.id}:${s.i}:${s.horiz ? 'h' : 'v'}`;
  }).join('|');
}

export async function commitFleet(ships, salt) {
  const data = new TextEncoder().encode(`${salt}|${fleetString(ships)}`);
  if (!crypto.subtle) return 'unverifiable';
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
