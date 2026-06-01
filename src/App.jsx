import React, { useEffect, useRef, useState, useMemo } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';

// ── palette ──────────────────────────────────────────────
const C = {
  bg: '#100e0b',
  panel: '#1a1713',
  panel2: '#221d17',
  line: 'rgba(212,162,74,0.14)',
  lineSoft: 'rgba(236,230,220,0.07)',
  text: '#ece6dc',
  muted: '#9b9082',
  faint: '#6f675b',
  gold: '#d4a24a',
  goldSoft: 'rgba(212,162,74,0.13)',
  green: '#86b478',
  red: '#cf8472',
};

const HOUSE_DOC = doc(db, 'households', 'shared');

const DEFAULTS = {
  fullSalary: 30000,
  currentSalary: 25000,
  reducedPay: true,
  wifeIncome: 6000,
  rent: 4500,
  loanPayment: 9200,
  carPayment: 1600,
  schoolMonthly: 1500,
  nannyEnabled: false,
  nannyCost: 4500,
  autoSaveTarget: 2000,
  funCap: 2000,
  emergencyTarget: 60000,
  savings: 0,
  loanBalance: 324000,
  loanStart: 324000,
  monthSaved: 0,
  expenses: [],
  auxIncome: [],
  history: [],
};

const CATS = [
  'Groceries', 'Utilities', 'Takeout & Fun',
  'Transport', 'Kids', 'Subscriptions', 'Craft materials', 'Other',
];

const AUX_CATS = [
  'Freelance design', 'Creative retainer', 'Crypto / Trading',
  'Party favours', 'Digital sales', 'YouTube / Content', 'Consulting', 'Other hustle',
];

const fmt = (n) => 'AED ' + Math.round(n || 0).toLocaleString('en-US');
const monthLabel = () =>
  new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

// ── App ──────────────────────────────────────────────────
export default function App() {
  const [s, setS] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [tab, setTab] = useState('overview');
  const writeTimer = useRef(null);

  // inject fonts + global styles
  useEffect(() => {
    const el = document.createElement('style');
    el.textContent = `
      @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;1,9..144,400&family=Hanken+Grotesk:wght@400;500;600;700&display=swap');
      *, *::before, *::after { box-sizing: border-box; }
      body { margin: 0; }
      input::placeholder { color: ${C.faint}; }
      .rw-in {
        background: ${C.bg}; border: 1px solid ${C.lineSoft}; color: ${C.text};
        border-radius: 10px; padding: 11px 13px; font-size: 15px; width: 100%;
        font-family: 'Hanken Grotesk', sans-serif; outline: none; transition: border-color .15s;
      }
      .rw-in:focus { border-color: ${C.gold}; }
      .rw-btn { cursor: pointer; border: none; font-family: 'Hanken Grotesk', sans-serif; transition: filter .15s, background .15s; }
      .rw-btn:hover { filter: brightness(1.08); }
      .rw-tap:active { transform: scale(.985); }
      @keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
      @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: .4; } }
    `;
    document.head.appendChild(el);
    return () => el.remove();
  }, []);

  // Firestore real-time subscription
  useEffect(() => {
    const unsub = onSnapshot(HOUSE_DOC, (snap) => {
      if (snap.exists()) {
        setS({ ...DEFAULTS, ...snap.data() });
      } else {
        const init = { ...DEFAULTS };
        setDoc(HOUSE_DOC, init);
        setS(init);
      }
    }, (err) => {
      console.error('Firestore error:', err);
    });
    return () => unsub();
  }, []);

  // Debounced write — updates flow to Firestore 1.2s after last change
  const up = (patch) => {
    setS(prev => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      if (writeTimer.current) clearTimeout(writeTimer.current);
      setSyncing(true);
      writeTimer.current = setTimeout(async () => {
        try {
          await setDoc(HOUSE_DOC, next);
        } catch (e) {
          console.error('Sync error:', e);
        }
        setSyncing(false);
      }, 1200);
      return next;
    });
  };

  const calc = useMemo(() => {
    if (!s) return null;
    const salary = s.reducedPay ? s.currentSalary : s.fullSalary;
    const auxTotal = (s.auxIncome || []).reduce((a, e) => a + e.amount, 0);
    const income = salary + s.wifeIncome + auxTotal;
    const fixed =
      s.rent + s.loanPayment + s.carPayment + s.schoolMonthly +
      (s.nannyEnabled ? s.nannyCost : 0);
    const variable = s.expenses.reduce((a, e) => a + e.amount, 0);
    const free = income - fixed - variable - s.autoSaveTarget;
    const fun = s.expenses
      .filter((e) => e.category === 'Takeout & Fun')
      .reduce((a, e) => a + e.amount, 0);
    const projIncome = s.fullSalary + s.wifeIncome + auxTotal;
    const projFree = projIncome - fixed - variable;
    const paid = s.loanStart - s.loanBalance;
    return { salary, auxTotal, income, fixed, variable, free, fun, projIncome, projFree, paid };
  }, [s]);

  if (!s || !calc)
    return (
      <div style={{ minHeight: '100vh', background: C.bg, color: C.muted,
        display: 'grid', placeItems: 'center', fontFamily: "'Hanken Grotesk',sans-serif", fontSize: 15 }}>
        Connecting…
      </div>
    );

  const tabs = [
    ['overview', 'Overview'], ['spend', 'Spend'],
    ['plan', 'Plan'], ['setup', 'Setup'],
  ];

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text,
      fontFamily: "'Hanken Grotesk',sans-serif", padding: '0 0 90px' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '26px 18px 0' }}>

        {/* header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <div style={{ fontFamily: "'Fraunces',serif", fontSize: 30, fontWeight: 600, letterSpacing: '-0.02em' }}>
            Runway
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5,
              color: syncing ? C.gold : C.green }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor',
                display: 'inline-block', animation: syncing ? 'pulse 1s infinite' : 'none' }} />
              {syncing ? 'Syncing' : 'Live'}
            </div>
            <div style={{ fontSize: 13, color: C.gold, letterSpacing: '0.04em' }}>{monthLabel()}</div>
          </div>
        </div>
        <div style={{ fontSize: 13.5, color: C.faint, marginBottom: 22 }}>
          See it · pay yourself first · watch it move
        </div>

        {tab === 'overview' && <Overview s={s} calc={calc} />}
        {tab === 'spend'    && <Spend    s={s} up={up} calc={calc} />}
        {tab === 'plan'     && <Plan     s={s} up={up} calc={calc} setTab={setTab} />}
        {tab === 'setup'    && <Setup    s={s} up={up} />}
      </div>

      {/* tab bar */}
      <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0,
        background: 'rgba(16,14,11,0.94)', backdropFilter: 'blur(10px)',
        borderTop: `1px solid ${C.line}`, display: 'flex', justifyContent: 'center',
        gap: 4, padding: '10px 12px 14px' }}>
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className="rw-btn rw-tap"
            style={{ background: tab === k ? C.goldSoft : 'transparent',
              color: tab === k ? C.gold : C.muted, padding: '9px 18px',
              borderRadius: 10, fontSize: 14, fontWeight: tab === k ? 600 : 500 }}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── shared components ────────────────────────────────────
function Card({ children, style }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 16,
      padding: 18, marginBottom: 14, animation: 'rise .4s ease both', ...style }}>
      {children}
    </div>
  );
}
function Bar({ value, color = C.gold }) {
  return (
    <div style={{ height: 8, background: C.bg, borderRadius: 99, overflow: 'hidden' }}>
      <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, height: '100%',
        background: color, borderRadius: 99, transition: 'width .5s ease' }} />
    </div>
  );
}
function Label({ children }) {
  return <div style={{ fontSize: 11.5, color: C.faint, letterSpacing: '0.08em',
    textTransform: 'uppercase', marginBottom: 6 }}>{children}</div>;
}
function Big({ children, color = C.text }) {
  return <div style={{ fontFamily: "'Fraunces',serif", fontSize: 32, fontWeight: 600,
    color, letterSpacing: '-0.02em', lineHeight: 1 }}>{children}</div>;
}

// ── Overview ─────────────────────────────────────────────
function Overview({ s, calc }) {
  const over = calc.free < 0;
  const rows = [
    ['Salary + partner', fmt(calc.salary + s.wifeIncome), C.text],
    ...(calc.auxTotal > 0 ? [['Side hustles 🔥', '+ ' + fmt(calc.auxTotal), C.green]] : []),
    ['Fixed commitments', '− ' + fmt(calc.fixed), C.muted],
    ['Spent so far', '− ' + fmt(calc.variable), C.muted],
    ['Set aside (pay yourself)', '− ' + fmt(s.autoSaveTarget), C.gold],
  ];
  return (
    <>
      <Card>
        <Label>{over ? 'Overspending by' : 'Free to spend / save'}</Label>
        <Big color={over ? C.red : C.green}>{fmt(Math.abs(calc.free))}</Big>
        <div style={{ marginTop: 14, display: 'grid', gap: 9 }}>
          {rows.map(([k, v, col]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14.5 }}>
              <span style={{ color: C.muted }}>{k}</span>
              <span style={{ color: col, fontWeight: 500 }}>{v}</span>
            </div>
          ))}
        </div>
        {s.reducedPay && (
          <div style={{ marginTop: 14, fontSize: 12.5, color: C.faint,
            borderTop: `1px solid ${C.lineSoft}`, paddingTop: 12 }}>
            Reduced pay ({fmt(s.currentSalary)}) — bridge mode. Hold steady.
          </div>
        )}
      </Card>

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
          <Label>Emergency buffer</Label>
          <span style={{ fontSize: 13, color: C.muted }}>{fmt(s.savings)} / {fmt(s.emergencyTarget)}</span>
        </div>
        <Bar value={(s.savings / s.emergencyTarget) * 100} />
        <div style={{ marginTop: 9, fontSize: 12.5, color: C.faint }}>
          {s.savings >= s.emergencyTarget
            ? 'Buffer full. Now attack the loan.'
            : `${Math.round((s.savings / s.emergencyTarget) * 100)}% of a 3-month safety net.`}
        </div>
      </Card>

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
          <Label>Loan cleared</Label>
          <span style={{ fontSize: 13, color: C.muted }}>{fmt(s.loanBalance)} left</span>
        </div>
        <Bar value={(calc.paid / s.loanStart) * 100} color={C.green} />
        <div style={{ marginTop: 9, fontSize: 12.5, color: C.faint }}>
          {fmt(calc.paid)} cleared of {fmt(s.loanStart)}.
        </div>
      </Card>

      <Card style={{ background: C.panel2 }}>
        <Label>September projection</Label>
        <div style={{ fontSize: 14.5, color: C.muted, lineHeight: 1.6 }}>
          Back on full salary at current spending, monthly free cash jumps to{' '}
          <span style={{ color: C.gold, fontWeight: 600 }}>{fmt(calc.projFree)}</span>
          {' '}— before the refinance drops that loan payment further.
        </div>
      </Card>
    </>
  );
}

// ── Spend ─────────────────────────────────────────────────
function Spend({ s, up, calc }) {
  const [mode, setMode] = useState('expense');
  const [cat, setCat] = useState(CATS[0]);
  const [auxCat, setAuxCat] = useState(AUX_CATS[0]);
  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');

  const addExpense = () => {
    const n = parseFloat(amt);
    if (!n || n <= 0) return;
    up({ expenses: [{ id: Date.now(), category: cat, amount: n, note: note.trim(), ts: Date.now() }, ...s.expenses] });
    setAmt(''); setNote('');
  };
  const addIncome = () => {
    const n = parseFloat(amt);
    if (!n || n <= 0) return;
    up({ auxIncome: [{ id: Date.now(), category: auxCat, amount: n, note: note.trim(), ts: Date.now() }, ...(s.auxIncome || [])] });
    setAmt(''); setNote('');
  };
  const delExp = (id) => up({ expenses: s.expenses.filter(e => e.id !== id) });
  const delAux = (id) => up({ auxIncome: (s.auxIncome || []).filter(e => e.id !== id) });

  const byCat = CATS.map(c => ({
    c, total: s.expenses.filter(e => e.category === c).reduce((a, e) => a + e.amount, 0),
  })).filter(x => x.total > 0).sort((a, b) => b.total - a.total);

  const auxIncome = s.auxIncome || [];

  return (
    <>
      <div style={{ display: 'flex', background: C.panel, borderRadius: 12, padding: 4,
        marginBottom: 14, border: `1px solid ${C.line}` }}>
        {[['expense', 'Log Expense'], ['income', 'Log Income']].map(([k, label]) => (
          <button key={k} onClick={() => setMode(k)} className="rw-btn rw-tap"
            style={{ flex: 1, padding: '9px 0', borderRadius: 9, fontWeight: 600, fontSize: 14,
              background: mode === k ? (k === 'income' ? C.green : C.gold) : 'transparent',
              color: mode === k ? C.bg : C.muted }}>
            {label}
          </button>
        ))}
      </div>

      {mode === 'expense' ? (
        <>
          <Card>
            <Label>Log a spend — record everything, judge nothing</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, margin: '4px 0 12px' }}>
              {CATS.map(c => (
                <button key={c} onClick={() => setCat(c)} className="rw-btn rw-tap"
                  style={{ background: cat === c ? C.gold : C.bg, color: cat === c ? C.bg : C.muted,
                    border: `1px solid ${cat === c ? C.gold : C.lineSoft}`, borderRadius: 99,
                    padding: '7px 13px', fontSize: 12.5, fontWeight: 500 }}>
                  {c}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="rw-in" placeholder="Amount" inputMode="decimal"
                value={amt} onChange={e => setAmt(e.target.value)} style={{ flex: 1 }} />
              <button onClick={addExpense} className="rw-btn rw-tap"
                style={{ background: C.gold, color: C.bg, borderRadius: 10,
                  padding: '0 22px', fontWeight: 600, fontSize: 15 }}>Add</button>
            </div>
            <input className="rw-in" placeholder="Note (optional)" value={note}
              onChange={e => setNote(e.target.value)} style={{ marginTop: 8 }} />
          </Card>

          {calc.fun > s.funCap && (
            <Card style={{ background: C.panel2, borderColor: 'rgba(207,132,114,0.3)' }}>
              <div style={{ fontSize: 14, color: C.red }}>
                Takeout & fun is at {fmt(calc.fun)} — past your {fmt(s.funCap)} cap. Not a crisis, just worth a glance.
              </div>
            </Card>
          )}

          <Card>
            <Label>This month so far · {fmt(calc.variable)}</Label>
            {byCat.length === 0 ? (
              <div style={{ fontSize: 14, color: C.faint, padding: '6px 0' }}>
                Nothing logged yet. The first week is the eye-opener.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 11, marginTop: 4 }}>
                {byCat.map(({ c, total }) => (
                  <div key={c}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 5 }}>
                      <span>{c}</span><span style={{ color: C.muted }}>{fmt(total)}</span>
                    </div>
                    <Bar value={(total / calc.variable) * 100} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          {s.expenses.length > 0 && (
            <Card>
              <Label>Entries</Label>
              {s.expenses.map(e => (
                <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between',
                  alignItems: 'center', padding: '8px 0', borderBottom: `1px solid ${C.lineSoft}` }}>
                  <div>
                    <div style={{ fontSize: 14 }}>{e.category}</div>
                    {e.note && <div style={{ fontSize: 12, color: C.faint }}>{e.note}</div>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span style={{ fontSize: 14, color: C.muted }}>{fmt(e.amount)}</span>
                    <button onClick={() => delExp(e.id)} className="rw-btn"
                      style={{ background: 'transparent', color: C.faint, fontSize: 18, lineHeight: 1 }}>×</button>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </>
      ) : (
        <>
          <Card style={{ borderColor: 'rgba(134,180,120,0.25)' }}>
            <Label>Log extra / hustle income</Label>
            <div style={{ fontSize: 13, color: C.muted, marginBottom: 12, lineHeight: 1.5 }}>
              Freelance job landed? Crypto win? Party favour order? Log it — it flows into your free-cash number.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, margin: '4px 0 12px' }}>
              {AUX_CATS.map(c => (
                <button key={c} onClick={() => setAuxCat(c)} className="rw-btn rw-tap"
                  style={{ background: auxCat === c ? C.green : C.bg, color: auxCat === c ? C.bg : C.muted,
                    border: `1px solid ${auxCat === c ? C.green : C.lineSoft}`, borderRadius: 99,
                    padding: '7px 13px', fontSize: 12.5, fontWeight: 500 }}>
                  {c}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="rw-in" placeholder="Amount" inputMode="decimal"
                value={amt} onChange={e => setAmt(e.target.value)} style={{ flex: 1 }} />
              <button onClick={addIncome} className="rw-btn rw-tap"
                style={{ background: C.green, color: C.bg, borderRadius: 10,
                  padding: '0 22px', fontWeight: 600, fontSize: 15 }}>Add</button>
            </div>
            <input className="rw-in" placeholder="Note (optional)" value={note}
              onChange={e => setNote(e.target.value)} style={{ marginTop: 8 }} />
          </Card>

          {calc.auxTotal > 0 && (
            <Card style={{ background: C.panel2, borderColor: 'rgba(134,180,120,0.2)' }}>
              <Label>Extra income this month</Label>
              <div style={{ fontFamily: "'Fraunces',serif", fontSize: 28, fontWeight: 600,
                color: C.green, letterSpacing: '-0.02em' }}>{fmt(calc.auxTotal)}</div>
              <div style={{ fontSize: 12.5, color: C.faint, marginTop: 4 }}>
                Above salary + partner. Every extra dirham here cuts your loan faster.
              </div>
            </Card>
          )}

          {auxIncome.length > 0 && (
            <Card>
              <Label>Hustle log</Label>
              {auxIncome.map(e => (
                <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between',
                  alignItems: 'center', padding: '8px 0', borderBottom: `1px solid ${C.lineSoft}` }}>
                  <div>
                    <div style={{ fontSize: 14 }}>{e.category}</div>
                    {e.note && <div style={{ fontSize: 12, color: C.faint }}>{e.note}</div>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span style={{ fontSize: 14, color: C.green }}>+{fmt(e.amount)}</span>
                    <button onClick={() => delAux(e.id)} className="rw-btn"
                      style={{ background: 'transparent', color: C.faint, fontSize: 18, lineHeight: 1 }}>×</button>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </>
      )}
    </>
  );
}

// ── Plan ─────────────────────────────────────────────────
function Plan({ s, up, calc, setTab }) {
  const [saveAmt, setSaveAmt] = useState('');
  const [loanAmt, setLoanAmt] = useState('');

  const paySelf = (n) => { if (n > 0) up({ savings: s.savings + n, monthSaved: s.monthSaved + n }); };
  const payLoan = (n) => { if (n > 0) up({ loanBalance: Math.max(0, s.loanBalance - n) }); };

  const closeMonth = () => {
    up({
      history: [{ label: monthLabel(), income: calc.income, fixed: calc.fixed,
        variable: calc.variable, auxTotal: calc.auxTotal, saved: s.monthSaved,
        loanBalance: s.loanBalance }, ...s.history],
      expenses: [], auxIncome: [], monthSaved: 0,
    });
    setTab('overview');
  };

  return (
    <>
      <Card>
        <Label>Pay yourself first</Label>
        <Big color={C.gold}>{fmt(s.savings)}</Big>
        <div style={{ fontSize: 12.5, color: C.faint, margin: '6px 0 14px' }}>
          Saved this month: {fmt(s.monthSaved)}
        </div>
        <button onClick={() => paySelf(s.autoSaveTarget)} className="rw-btn rw-tap"
          style={{ width: '100%', background: C.gold, color: C.bg, borderRadius: 10,
            padding: '12px', fontWeight: 600, fontSize: 15, marginBottom: 8 }}>
          Move {fmt(s.autoSaveTarget)} to savings
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="rw-in" placeholder="Other amount" inputMode="decimal"
            value={saveAmt} onChange={e => setSaveAmt(e.target.value)} style={{ flex: 1 }} />
          <button onClick={() => { paySelf(parseFloat(saveAmt) || 0); setSaveAmt(''); }}
            className="rw-btn rw-tap"
            style={{ background: C.panel2, color: C.text, border: `1px solid ${C.line}`,
              borderRadius: 10, padding: '0 18px', fontWeight: 500 }}>Save</button>
        </div>
      </Card>

      <Card>
        <Label>Loan — pay it down</Label>
        <Big>{fmt(s.loanBalance)}</Big>
        <div style={{ margin: '12px 0' }}>
          <Bar value={(calc.paid / s.loanStart) * 100} color={C.green} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="rw-in" placeholder="Extra / partial settlement" inputMode="decimal"
            value={loanAmt} onChange={e => setLoanAmt(e.target.value)} style={{ flex: 1 }} />
          <button onClick={() => { payLoan(parseFloat(loanAmt) || 0); setLoanAmt(''); }}
            className="rw-btn rw-tap"
            style={{ background: C.green, color: C.bg, borderRadius: 10,
              padding: '0 18px', fontWeight: 600 }}>Log</button>
        </div>
        <div style={{ marginTop: 12, fontSize: 12.5, color: C.faint, lineHeight: 1.5 }}>
          3-month tenure coming up — refinance/buyout under the new rate cap, then update the payment in Setup once it drops.
        </div>
      </Card>

      <Card>
        <Label>End of month</Label>
        <div style={{ fontSize: 13.5, color: C.muted, marginBottom: 12 }}>
          Snapshot this month and start fresh. Savings and loan balance carry forward.
        </div>
        <button onClick={closeMonth} className="rw-btn rw-tap"
          style={{ width: '100%', background: C.panel2, color: C.text,
            border: `1px solid ${C.line}`, borderRadius: 10, padding: '12px',
            fontWeight: 600, fontSize: 15 }}>
          Close {monthLabel()}
        </button>
      </Card>

      {s.history.length > 0 && (
        <Card>
          <Label>History</Label>
          {s.history.map((h, i) => (
            <div key={i} style={{ display: 'grid', gap: 2, padding: '10px 0',
              borderBottom: `1px solid ${C.lineSoft}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span style={{ fontWeight: 500 }}>{h.label}</span>
                <span style={{ color: C.gold }}>saved {fmt(h.saved)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                {h.auxTotal > 0
                  ? <span style={{ color: C.green }}>+{fmt(h.auxTotal)} hustle</span>
                  : <span />}
                <span style={{ color: C.faint }}>loan {fmt(h.loanBalance)}</span>
              </div>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

// ── Setup ─────────────────────────────────────────────────
function Setup({ s, up }) {
  const Field = ({ k, label }) => (
    <div>
      <Label>{label}</Label>
      <input className="rw-in" inputMode="decimal" value={s[k]}
        onChange={e => up({ [k]: parseFloat(e.target.value) || 0 })} />
    </div>
  );
  const Toggle = ({ k, label }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
      <span style={{ fontSize: 14.5 }}>{label}</span>
      <button onClick={() => up({ [k]: !s[k] })} className="rw-btn rw-tap"
        style={{ width: 50, height: 28, borderRadius: 99,
          background: s[k] ? C.gold : C.panel2, border: `1px solid ${s[k] ? C.gold : C.line}`,
          position: 'relative' }}>
        <span style={{ position: 'absolute', top: 2, left: s[k] ? 24 : 2, width: 22, height: 22,
          borderRadius: 99, background: s[k] ? C.bg : C.muted, transition: 'left .18s' }} />
      </button>
    </div>
  );

  return (
    <>
      <Card>
        <Label>Income</Label>
        <div style={{ display: 'grid', gap: 12 }}>
          <Toggle k="reducedPay" label="Currently on reduced pay" />
          <Field k="currentSalary" label="Reduced salary" />
          <Field k="fullSalary" label="Full salary" />
          <Field k="wifeIncome" label="Partner income" />
        </div>
      </Card>
      <Card>
        <Label>Fixed monthly commitments</Label>
        <div style={{ display: 'grid', gap: 12 }}>
          <Field k="rent" label="Rent" />
          <Field k="loanPayment" label="Personal loan payment" />
          <Field k="carPayment" label="Car loan" />
          <Field k="schoolMonthly" label="School (monthly share)" />
          <Toggle k="nannyEnabled" label="Nanny active" />
          <Field k="nannyCost" label="Nanny cost" />
        </div>
      </Card>
      <Card>
        <Label>Targets</Label>
        <div style={{ display: 'grid', gap: 12 }}>
          <Field k="autoSaveTarget" label="Pay-yourself-first amount" />
          <Field k="funCap" label="Takeout & fun cap" />
          <Field k="emergencyTarget" label="Emergency buffer goal" />
          <Field k="loanBalance" label="Loan balance now" />
          <Field k="loanStart" label="Loan starting balance" />
        </div>
      </Card>
      <div style={{ fontSize: 12, color: C.faint, textAlign: 'center', padding: '4px 0 8px' }}>
        Changes sync to both devices automatically.
      </div>
    </>
  );
}
