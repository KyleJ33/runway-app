import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FLEET, SIZE, ROWS, shipCells, occupancy, canPlace, randomFleet, isValidFleet,
  auditShots, resolveShot, randomSalt, commitFleet, cellLabel, shipName,
} from './logic.js';
import {
  makeCode, createRoom, seatOf, joinRoom, setReady, fire, answer, forfeit,
  reveal, requestRematch, other,
} from './room.js';
import { getStore, firebaseConfigured } from './store.js';

// ── local persistence helpers ───────────────────────────
const ls = {
  get(k, fallback = null) {
    try { const v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

function playerId() {
  let id = ls.get('broadside_player_id');
  if (!id) { id = randomSalt(); ls.set('broadside_player_id', id); }
  return id;
}

const fleetKey = (code, round, me) => `broadside_fleet_${code}_${round}_${me}`;
const roomFromUrl = () => (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const roomLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

function navigate(code) {
  const url = code ? `${location.pathname}?room=${code}` : location.pathname;
  history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

// ── root ────────────────────────────────────────────────
export default function Battleship() {
  const me = useMemo(playerId, []);
  const [code, setCode] = useState(roomFromUrl);
  const [name, setName] = useState(() => ls.get('broadside_name', ''));
  const [store, setStore] = useState(null);

  useEffect(() => { getStore().then(setStore); }, []);
  useEffect(() => {
    const onPop = () => setCode(roomFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => { ls.set('broadside_name', name); }, [name]);

  return (
    <div className="bs-app">
      <header className="bs-header">
        <a className="bs-logo" href={location.pathname} onClick={(e) => { e.preventDefault(); navigate(''); }}>
          <Logo /> Broadside
        </a>
        {code && (
          <div className="bs-room-chip">
            Room <span className="bs-code">{code}</span>
            <CopyButton text={roomLink(code)} label="Copy link" />
          </div>
        )}
      </header>
      {!store ? (
        <p className="bs-note" style={{ textAlign: 'center' }}>Connecting…</p>
      ) : code ? (
        <Room key={code} code={code} me={me} name={name} setName={setName} store={store} />
      ) : (
        <Home me={me} name={name} setName={setName} store={store} />
      )}
    </div>
  );
}

// ── home / lobby ────────────────────────────────────────
function Home({ me, name, setName, store }) {
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true); setError('');
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = makeCode();
        const made = await store.transact(code, (cur) => (cur ? undefined : createRoom(code, me, name.trim() || 'Captain')));
        if (made) { navigate(code); return; }
      }
      setError('Could not create a room. Try again.');
    } catch (e) {
      console.error(e);
      setError(dbErrorMessage(e));
    } finally { setBusy(false); }
  };

  const cleanJoin = joinCode.toUpperCase().replace(/[^A-Z0-9]/g, '');

  return (
    <div className="bs-home">
      <div>
        <h1>Broadside</h1>
        <p>Hide your fleet, call your shots, sink theirs first. Create a room and send the link to a friend to play online.</p>
      </div>
      <div className="bs-card" style={{ display: 'grid', gap: 16 }}>
        <div>
          <label className="bs-label" htmlFor="bs-name">Your name</label>
          <input id="bs-name" className="bs-input" maxLength={20} placeholder="Captain" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="bs-btn primary wide" disabled={busy} onClick={create}>{busy ? 'Creating…' : 'Create a new game'}</button>
        <div className="bs-divider">or join</div>
        <form className="bs-row" onSubmit={(e) => { e.preventDefault(); if (cleanJoin) navigate(cleanJoin); }}>
          <input className="bs-input code" placeholder="CODE" maxLength={8} value={joinCode} onChange={(e) => setJoinCode(e.target.value)} aria-label="Room code" />
          <button className="bs-btn" type="submit" disabled={!cleanJoin}>Join</button>
        </form>
        {error && <div className="bs-error">{error}</div>}
      </div>
      {store.mode === 'local' && (
        <p className="bs-note warn">
          Offline mode: Firebase isn't configured, so games only sync between tabs of this browser.
          Set the <code>VITE_FIREBASE_*</code> variables to play across devices.
        </p>
      )}
      <Rules />
    </div>
  );
}

function Rules() {
  return (
    <details className="bs-card bs-note">
      <summary style={{ cursor: 'pointer', color: 'var(--text)' }}>How to play</summary>
      <ul style={{ paddingLeft: 18, marginBottom: 0 }}>
        <li>Each player secretly places 5 ships on a 10×10 grid: lengths 5, 4, 3, 3 and 2.</li>
        <li>Take turns firing one shot at a square in enemy waters. You'll learn if it's a hit or a miss, and when a ship is sunk.</li>
        <li>The first player to sink the whole enemy fleet wins.</li>
        <li>Your fleet never leaves your device during play. Only a fingerprint of it is shared, and both fleets are revealed and checked at the end.</li>
      </ul>
    </details>
  );
}

function dbErrorMessage(e) {
  if (e?.code === 'permission-denied') {
    return 'The database refused access. Allow the "broadside_rooms" collection in your Firestore security rules.';
  }
  return 'Could not reach the game server. Check your connection and try again.';
}

// ── room ────────────────────────────────────────────────
function Room({ code, me, name, setName, store }) {
  const [room, setRoom] = useState(undefined); // undefined = loading, null = missing
  const [error, setError] = useState('');

  useEffect(() => store.subscribe(code, setRoom, (e) => setError(dbErrorMessage(e))), [code, store]);

  const act = useCallback(async (fn) => {
    try { return await store.transact(code, fn); } catch (e) { console.error(e); setError(dbErrorMessage(e)); }
  }, [code, store]);

  if (error) return <div className="bs-share bs-card"><div className="bs-error">{error}</div></div>;
  if (room === undefined) return <p className="bs-note" style={{ textAlign: 'center' }}>Loading room…</p>;
  if (room === null) {
    return (
      <div className="bs-share bs-card">
        <h2 style={{ margin: 0 }}>Room not found</h2>
        <p className="bs-note">There's no game with the code <span className="bs-code">{code}</span>.</p>
        <button className="bs-btn primary" onClick={() => navigate('')}>Back to start</button>
      </div>
    );
  }

  const seat = seatOf(room, me);
  if (!seat) {
    if (room.players.p2) {
      return (
        <div className="bs-share bs-card">
          <h2 style={{ margin: 0 }}>This game is full</h2>
          <p className="bs-note">{room.players.p1.name} and {room.players.p2.name} are already playing.</p>
          <button className="bs-btn primary" onClick={() => navigate('')}>Start your own game</button>
        </div>
      );
    }
    return <JoinPrompt room={room} name={name} setName={setName} onJoin={() => act((cur) => joinRoom(cur, me, name.trim() || 'Captain'))} />;
  }

  if (!room.players.p2) return <WaitingForOpponent code={code} />;
  return <Game room={room} seat={seat} me={me} act={act} />;
}

function JoinPrompt({ room, name, setName, onJoin }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="bs-share bs-card">
      <h2 style={{ margin: 0 }}>{room.players.p1.name} challenged you</h2>
      <p className="bs-note">Pick a name and take your seat.</p>
      <input className="bs-input" maxLength={20} placeholder="Captain" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="bs-btn primary" disabled={busy} onClick={async () => { setBusy(true); await onJoin(); setBusy(false); }}>
        Join game
      </button>
    </div>
  );
}

function WaitingForOpponent({ code }) {
  const link = roomLink(code);
  const canShare = typeof navigator.share === 'function';
  return (
    <div className="bs-share bs-card">
      <div className="bs-label">Room code</div>
      <div className="bs-code">{code}</div>
      <p className="bs-note">Send this link to your opponent. The game starts as soon as they join.</p>
      <div className="bs-linkbox">
        <input className="bs-input" readOnly value={link} onFocus={(e) => e.target.select()} />
        <CopyButton text={link} label="Copy" primary />
      </div>
      {canShare && (
        <button className="bs-btn ghost" onClick={() => navigator.share({ title: 'Broadside', text: 'Join my game of Broadside', url: link }).catch(() => {})}>
          Share…
        </button>
      )}
      <p className="bs-note" style={{ animation: 'bs-pulse 1.6s infinite' }}>Waiting for an opponent…</p>
    </div>
  );
}

// ── game ────────────────────────────────────────────────
function Game({ room, seat, me, act }) {
  const opp = other(seat);
  const key = fleetKey(room.code, room.round, me);
  const [fleet, setFleet] = useState(() => ls.get(key)); // { ships, salt }
  useEffect(() => { setFleet(ls.get(key)); }, [key]);

  const myPlayer = room.players[seat];
  const oppPlayer = room.players[opp];
  const fleetReveal = fleet ? { ships: fleet.ships, salt: fleet.salt } : null;

  // Defender: answer the opponent's pending shot using our private fleet.
  const pending = room.pending;
  useEffect(() => {
    if (room.status !== 'playing' || !pending || pending.by !== opp || !fleet) return;
    const { shot, allSunk } = resolveShot(fleet.ships, room.shots[opp], pending.i);
    act((cur) => answer(cur, seat, pending, shot, allSunk, { ships: fleet.ships, salt: fleet.salt }));
  }, [room.status, pending?.by, pending?.i, fleet]); // eslint-disable-line react-hooks/exhaustive-deps

  // At game over, reveal our fleet so the opponent can verify our answers.
  useEffect(() => {
    if (room.status === 'over' && !room.reveal[seat] && fleet) {
      act((cur) => reveal(cur, seat, room.round, { ships: fleet.ships, salt: fleet.salt }));
    }
  }, [room.status, room.reveal[seat], fleet]); // eslint-disable-line react-hooks/exhaustive-deps

  if (room.status === 'placing' && !myPlayer.ready) {
    return (
      <Placement
        oppName={oppPlayer.name}
        oppReady={oppPlayer.ready}
        onReady={async (ships) => {
          const salt = randomSalt();
          const commit = await commitFleet(ships, salt);
          const f = { ships, salt };
          ls.set(key, f);
          setFleet(f);
          await act((cur) => setReady(cur, seat, room.round, commit));
        }}
      />
    );
  }

  return <Battle room={room} seat={seat} fleet={fleet} act={act} fleetReveal={fleetReveal} />;
}

// ── placement ───────────────────────────────────────────
function Placement({ oppName, oppReady, onReady }) {
  const [ships, setShips] = useState([]);
  const [selected, setSelected] = useState(FLEET[0].id);
  const [horiz, setHoriz] = useState(true);
  const [hover, setHover] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'r' || e.key === 'R') setHoriz((h) => !h); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const occ = useMemo(() => occupancy(ships), [ships]);
  const sel = FLEET.find((f) => f.id === selected);
  const nextUnplaced = (list) => FLEET.find((f) => !list.some((s) => s.id === f.id))?.id || null;

  const preview = useMemo(() => {
    if (!sel || hover == null) return null;
    const r = Math.floor(hover / SIZE), c = hover % SIZE;
    // Clamp so the preview stays on the board while hovering near an edge.
    const start = horiz ? r * SIZE + Math.min(c, SIZE - sel.len) : Math.min(r, SIZE - sel.len) * SIZE + c;
    return { start, cells: shipCells(start, sel.len, horiz), ok: canPlace(ships, sel.id, start, sel.len, horiz) };
  }, [sel, hover, horiz, ships]);

  const clickCell = (i) => {
    const at = occ.get(i);
    if (at) {
      const s = ships.find((x) => x.id === at);
      setShips(ships.filter((x) => x.id !== at));
      setSelected(at);
      setHoriz(s.horiz);
      return;
    }
    if (!sel) return;
    const r = Math.floor(i / SIZE), c = i % SIZE;
    const start = horiz ? r * SIZE + Math.min(c, SIZE - sel.len) : Math.min(r, SIZE - sel.len) * SIZE + c;
    if (!canPlace(ships, sel.id, start, sel.len, horiz)) return;
    const next = [...ships.filter((x) => x.id !== sel.id), { id: sel.id, len: sel.len, i: start, horiz }];
    setShips(next);
    setSelected(nextUnplaced(next));
  };

  const pickShip = (id) => {
    const placed = ships.find((s) => s.id === id);
    if (placed) { setShips(ships.filter((s) => s.id !== id)); setHoriz(placed.horiz); }
    setSelected(id);
  };

  const previewSet = new Set(preview?.cells || []);
  const cellProps = (i) => ({
    ship: shipPart(ships, i),
    extra: previewSet.has(i) ? (preview.ok ? 'preview' : 'preview bad') : '',
  });

  const done = isValidFleet(ships);

  return (
    <>
      <div className="bs-status">
        <h2>Deploy your fleet</h2>
        <div className="sub">
          {oppReady ? `${oppName} is ready and waiting for you.` : `${oppName} is placing their ships too.`}
        </div>
      </div>
      <div className="bs-place">
        <div className="bs-board-wrap" onMouseLeave={() => setHover(null)}>
          <Board className="placing" cellProps={cellProps} onCell={clickCell} onHover={setHover} />
          <div className="bs-note">Tap a square to place the selected ship. Tap a placed ship to move it. Press <b>R</b> to rotate.</div>
        </div>
        <div className="bs-place-side">
          <div className="bs-shiplist">
            {FLEET.map((f) => {
              const placed = ships.some((s) => s.id === f.id);
              return (
                <button key={f.id} className={`bs-shipbtn ${selected === f.id ? 'active' : ''} ${placed ? 'placed' : ''}`} onClick={() => pickShip(f.id)}>
                  <span>{f.name}</span>
                  <span className="pips">{Array.from({ length: f.len }, (_, k) => <span key={k} className="pip" />)}</span>
                </button>
              );
            })}
          </div>
          <div className="bs-btngrid">
            <button className="bs-btn small" onClick={() => setHoriz((h) => !h)}>Rotate {horiz ? '↕' : '↔'}</button>
            <button className="bs-btn small" onClick={() => { setShips(randomFleet()); setSelected(null); }}>Random</button>
            <button className="bs-btn small ghost" onClick={() => { setShips([]); setSelected(FLEET[0].id); }}>Clear</button>
          </div>
          <button className="bs-btn primary wide" disabled={!done || busy} onClick={async () => { setBusy(true); await onReady(ships); setBusy(false); }}>
            {busy ? 'Locking in…' : done ? 'Ready for battle' : `Place ${FLEET.length - ships.length} more ship${FLEET.length - ships.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </>
  );
}

// ── battle ──────────────────────────────────────────────
function Battle({ room, seat, fleet, act, fleetReveal }) {
  const opp = other(seat);
  const me = room.players[seat];
  const them = room.players[opp];
  const myShots = room.shots[seat];
  const theirShots = room.shots[opp];
  const over = room.status === 'over';
  const placing = room.status === 'placing';
  const myTurn = room.status === 'playing' && room.turn === seat && !room.pending;
  const [confirmForfeit, setConfirmForfeit] = useState(false);

  // Who fired most recently: turns alternate, so if it's my turn they just fired.
  const lastShot = room.turn === seat ? theirShots[theirShots.length - 1] : myShots[myShots.length - 1];
  const lastByMe = lastShot && room.turn !== seat;

  // Enemy board: our shots, plus their revealed fleet at the end.
  const enemyReveal = room.reveal[opp];
  const myShotMap = new Map(myShots.map((s) => [s.i, s]));
  const sunkEnemy = myShots.filter((s) => s.sunk).map((s) => s.sunk);
  const sunkEnemyCells = new Map(sunkEnemy.flatMap((s) => s.cells.map((c) => [c, s])));
  const enemyCell = (i) => {
    const shot = myShotMap.get(i);
    let ship = null;
    const sunk = sunkEnemyCells.get(i);
    if (sunk) ship = sunkShipPart(sunk, i);
    else if (enemyReveal) ship = shipPart(enemyReveal.ships, i, 'ghost');
    return {
      ship,
      mark: shot ? (shot.hit ? 'hit' : 'miss') : null,
      extra: [
        shot?.hit ? 'hitcell' : '',
        !shot && myTurn ? 'open' : '',
        room.pending?.by === seat && room.pending.i === i ? 'aiming' : '',
        lastByMe && lastShot.i === i ? 'last' : '',
      ].join(' '),
    };
  };

  // Our board: our fleet with their shots.
  const theirShotMap = new Map(theirShots.map((s) => [s.i, s]));
  const sunkMine = new Set(theirShots.filter((s) => s.sunk).map((s) => s.sunk.id));
  const myCell = (i) => {
    const shot = theirShotMap.get(i);
    const ship = fleet ? shipPart(fleet.ships, i) : null;
    if (ship && sunkMine.has(ship.id)) ship.cls += ' sunk';
    return {
      ship,
      mark: shot ? (shot.hit ? 'hit' : 'miss') : null,
      extra: [
        room.pending?.by === opp && room.pending.i === i ? 'incoming' : '',
        !lastByMe && lastShot?.i === i ? 'last' : '',
      ].join(' '),
    };
  };

  const shoot = (i) => {
    if (!myTurn || myShotMap.has(i)) return;
    act((cur) => fire(cur, seat, i));
  };

  // Status line
  let title, sub;
  if (placing) {
    title = `Waiting for ${them.name}`;
    sub = 'Your fleet is locked in. The battle starts when they finish placing.';
  } else if (!over) {
    title = myTurn ? 'Your turn — fire!' : room.pending?.by === seat ? `Firing at ${cellLabel(room.pending.i)}…` : `${them.name} is aiming…`;
    sub = lastShot ? describeShot(lastShot, lastByMe, them.name) : `${room.turn === seat ? 'You' : them.name} fire${room.turn === seat ? '' : 's'} first.`;
  }

  return (
    <>
      {over ? (
        <GameOver room={room} seat={seat} act={act} />
      ) : (
        <div className={`bs-status ${myTurn ? 'myturn' : ''}`}>
          <h2>{title}</h2>
          <div className="sub" key={`${myShots.length}-${theirShots.length}`}><span className="flash">{sub}</span></div>
        </div>
      )}

      {!fleet && !over && (
        <p className="bs-note warn" style={{ textAlign: 'center' }}>
          Your fleet isn't saved on this device, so incoming shots can't be answered. Open the game where you placed your ships, or forfeit.
        </p>
      )}

      <div className="bs-boards">
        <div className="bs-board-wrap">
          <div className={`bs-board-title ${myTurn ? 'active' : ''}`}><span className="dot" /> Enemy waters · {them.name}</div>
          <Board className={myTurn ? 'clickable' : ''} cellProps={enemyCell} onCell={shoot} />
          <FleetStatus sunkIds={new Set(sunkEnemy.map((s) => s.id))} />
        </div>
        <div className="bs-board-wrap">
          <div className={`bs-board-title ${room.status === 'playing' && !myTurn ? 'active' : ''}`}><span className="dot" /> Your fleet · {me.name}</div>
          <Board cellProps={myCell} />
          <FleetStatus sunkIds={sunkMine} />
        </div>
      </div>

      <div className="bs-footer">
        <span className="bs-note">Shots fired: {myShots.length} · Hits: {myShots.filter((s) => s.hit).length}</span>
      </div>
      {!over && (
        <div className="bs-footer">
          {confirmForfeit ? (
            <>
              <span className="bs-note">Give up this round?</span>
              <button className="bs-btn small danger" onClick={() => act((cur) => forfeit(cur, seat, fleetReveal))}>Yes, forfeit</button>
              <button className="bs-btn small ghost" onClick={() => setConfirmForfeit(false)}>Keep playing</button>
            </>
          ) : (
            <button className="bs-btn small ghost" onClick={() => setConfirmForfeit(true)}>Forfeit</button>
          )}
        </div>
      )}
    </>
  );
}

function describeShot(shot, byMe, oppName) {
  const where = cellLabel(shot.i);
  if (byMe) {
    if (shot.sunk) return `${where}: you sank their ${shipName(shot.sunk.id)}!`;
    return shot.hit ? `${where}: hit!` : `${where}: miss.`;
  }
  if (shot.sunk) return `${oppName} sank your ${shipName(shot.sunk.id)} at ${where}.`;
  return shot.hit ? `${oppName} hit you at ${where}.` : `${oppName} missed at ${where}.`;
}

function GameOver({ room, seat, act }) {
  const opp = other(seat);
  const won = room.winner === seat;
  const them = room.players[opp];
  const [audit, setAudit] = useState('pending'); // pending | ok | bad
  const enemyReveal = room.reveal[opp];

  useEffect(() => {
    let live = true;
    if (!enemyReveal) { setAudit('pending'); return; }
    (async () => {
      const commit = await commitFleet(enemyReveal.ships, enemyReveal.salt).catch(() => null);
      const committed = room.players[opp].commit;
      const commitOk = committed === 'unverifiable' || commit === 'unverifiable' || commit === committed;
      const ok = commitOk && auditShots(enemyReveal.ships, room.shots[seat]);
      if (live) setAudit(ok ? 'ok' : 'bad');
    })();
    return () => { live = false; };
  }, [enemyReveal]); // eslint-disable-line react-hooks/exhaustive-deps

  const wantsRematch = room.rematch[seat];
  const theyWant = room.rematch[opp];
  const reason = room.endReason === 'forfeit' ? (won ? `${them.name} forfeited.` : 'You forfeited.') : won ? `You sank ${them.name}'s entire fleet.` : `${them.name} sank your entire fleet.`;

  return (
    <div className={`bs-over ${won ? 'win' : 'lose'}`}>
      <h2>{won ? 'Victory!' : 'Defeat'}</h2>
      <div className="bs-note">{reason} {room.endReason !== 'forfeit' && `${room.shots[room.winner].length} shots fired.`}</div>
      {audit === 'pending' && <span className="bs-badge">Waiting for {them.name}'s fleet reveal…</span>}
      {audit === 'ok' && <span className="bs-badge ok">✓ {them.name}'s fleet verified: every answer was honest</span>}
      {audit === 'bad' && <span className="bs-badge bad">⚠ {them.name}'s revealed fleet doesn't match their answers</span>}
      <div className="bs-row" style={{ marginTop: 6 }}>
        <button className="bs-btn primary" disabled={wantsRematch} onClick={() => act((cur) => requestRematch(cur, seat))}>
          {wantsRematch ? `Waiting for ${them.name}…` : theyWant ? `${them.name} wants a rematch — accept` : 'Rematch'}
        </button>
        <button className="bs-btn ghost" onClick={() => navigate('')}>New game</button>
      </div>
    </div>
  );
}

// ── shared pieces ───────────────────────────────────────
function shipPart(ships, i, extraCls = '') {
  for (const s of ships) {
    const cells = shipCells(s.i, s.len, s.horiz) || [];
    const k = cells.indexOf(i);
    if (k >= 0) {
      return { id: s.id, cls: `ship ${s.horiz ? 'h' : 'v'} ${k === 0 ? 'start' : ''} ${k === cells.length - 1 ? 'end' : ''} ${extraCls}` };
    }
  }
  return null;
}

function sunkShipPart(sunk, i) {
  const k = sunk.cells.indexOf(i);
  const horiz = sunk.cells.length > 1 && sunk.cells[1] - sunk.cells[0] === 1;
  return { id: sunk.id, cls: `ship sunk ${horiz ? 'h' : 'v'} ${k === 0 ? 'start' : ''} ${k === sunk.cells.length - 1 ? 'end' : ''}` };
}

function Board({ cellProps, onCell, onHover, className = '' }) {
  const cells = [];
  cells.push(<div key="corner" />);
  for (let c = 0; c < SIZE; c++) cells.push(<div key={`c${c}`} className="bs-axis">{c + 1}</div>);
  for (let r = 0; r < SIZE; r++) {
    cells.push(<div key={`r${r}`} className="bs-axis">{ROWS[r]}</div>);
    for (let c = 0; c < SIZE; c++) {
      const i = r * SIZE + c;
      const p = cellProps(i);
      cells.push(
        <button
          key={i}
          type="button"
          aria-label={cellLabel(i)}
          className={`bs-cell ${p.ship?.cls || ''} ${p.extra || ''}`}
          onClick={onCell ? () => onCell(i) : undefined}
          onMouseEnter={onHover ? () => onHover(i) : undefined}
          tabIndex={onCell ? 0 : -1}
        >
          {p.mark && <span className="mark"><span className={p.mark} /></span>}
        </button>,
      );
    }
  }
  return <div className={`bs-board ${className}`}>{cells}</div>;
}

function FleetStatus({ sunkIds }) {
  return (
    <div className="bs-fleet">
      {FLEET.map((f) => (
        <span key={f.id} className={`bs-fleet-item ${sunkIds.has(f.id) ? 'sunk' : ''}`}>
          <span className="pips">{Array.from({ length: f.len }, (_, k) => <span key={k} className="pip" />)}</span>
          {f.name}
        </span>
      ))}
    </div>
  );
}

function CopyButton({ text, label, primary }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={`bs-btn small ${primary ? 'primary' : 'ghost'}`}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copy this link', text); return; }
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied!' : label}
    </button>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="14" stroke="#f2b544" strokeWidth="2" />
      <circle cx="16" cy="16" r="7" stroke="#f2b544" strokeWidth="2" opacity=".6" />
      <path d="M16 2v6M16 24v6M2 16h6M24 16h6" stroke="#f2b544" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.5" fill="#f0674e" />
    </svg>
  );
}
