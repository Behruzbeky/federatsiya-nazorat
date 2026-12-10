// Demo dataset + business rules for Federatsiya Nazorat.
// Everything is generated deterministically from a seed so every reload shows the same numbers.

// "Today" is the real calendar date. For a rehearsal of another day open the app with ?today=2026-12-25.
function startDate() {
  const q = typeof location === 'undefined' || AUTH.server ? null : new URLSearchParams(location.search).get('today');
  const m = q && /^(\d{4})-(\d{2})-(\d{2})$/.exec(q);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
export const TODAY = startDate();
// The demo holds one financial year. In January the work is closing December (its transfers fall due in
// January), so January still shows the previous year in full; from February the new year starts.
const closingPrevYear = TODAY.getMonth() === 0;
export const YEAR = closingPrevYear ? TODAY.getFullYear() - 1 : TODAY.getFullYear();
export const MONTHS = closingPrevYear ? 12 : TODAY.getMonth() + 1; // open periods: January .. MONTHS
/** A month can be closed only after it has ended (from the 1st of the next month): receipts may still arrive until then. */
export const monthEnded = (m) => new Date(YEAR, m + 1, 1) <= TODAY;
/** The latest month that has ended: the natural one to reconcile and close. */
export const LAST_ENDED = monthEnded(MONTHS - 1) ? MONTHS - 1 : MONTHS - 2;

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// The extra Bukhara societies (pilot region) draw from their own sequence, so adding them leaves every number of
// the other societies, and therefore the presenter script, exactly as before.
const R0 = rng(20261031), RX = rng(20261208);
let rngNow = R0;
const R = () => rngNow();
const useRng = (extra) => { rngNow = extra ? RX : R0; };
const pick = (a) => a[Math.floor(R() * a.length)];
const int = (a, b) => a + Math.floor(R() * (b - a + 1));

/* ---------- Working-day calendar (Uzbekistan) ---------- */
// Fixed public holidays repeat every year. Ramazon and Qurbon Hayit move and are announced each year, and the
// President adds extra days off by decree (e.g. PF-257, 24.12.2025): those go to MOVABLE, or are entered by the
// administrator in Settings → Holidays without a code change. A holiday that falls on Saturday or Sunday moves the
// day off to the next working day (Labour Code art. 208: 08.03.2026 Sunday → 09.03.2026 Monday off).
const FIXED = ['01-01', '03-08', '03-21', '05-09', '09-01', '10-01', '12-08', '12-31'];
const MOVABLE = ['2026-03-20', '2026-05-27', '2026-05-28', '2026-05-29', '2026-08-31'];
// Not announced yet: astronomical estimates, to be confirmed by the Muslim Board / decree and corrected in Settings.
export const PROVISIONAL = ['2027-03-09', '2027-05-16'];
import { STATE, saveServer } from './server-state.js';
/** Real work: the administrator switched the site from the sample data to the organisation's own records. */
export const LIVE = !!(STATE && STATE.dataset === 'live');
import { AUTH } from './config.js';
const ADMIN_KEY = 'fn.holidays';
/** Holidays entered or removed by the administrator: { add: [iso], remove: [iso] } */
export const HOLIDAY_EDITS = (() => {
  try { const v = JSON.parse((AUTH.server ? STATE && STATE.holidays : localStorage.getItem(ADMIN_KEY)) || '{}'); return { add: Array.isArray(v.add) ? v.add : [], remove: Array.isArray(v.remove) ? v.remove : [] }; }
  catch (e) { return { add: [], remove: [] }; }
})();
/** Server: resolves to true once saved. Local development: saved in this browser. */
export function saveHolidayEdits(edits) {
  if (AUTH.server) return STATE ? saveServer('holidays', JSON.stringify(edits), 'Bayram kunlari oʻzgartirildi') : Promise.resolve(false);
  try { localStorage.setItem(ADMIN_KEY, JSON.stringify(edits)); return Promise.resolve(true); } catch (e) { return Promise.resolve(false); }
}
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** iso date -> { kind: 'fixed' | 'movable' | 'provisional' | 'admin' | 'transfer', of?: iso } */
export const HOLIDAY_INFO = new Map();
{
  const base = [];
  // fixed holidays recur every year: the financial year, the one before and the deadline years after it
  for (let y = Math.min(2025, YEAR - 1); y <= Math.max(2028, YEAR + 2); y++) for (const d of FIXED) base.push([`${y}-${d}`, 'fixed']);
  for (const d of MOVABLE) base.push([d, 'movable']);
  for (const d of PROVISIONAL) base.push([d, 'provisional']);
  for (const d of HOLIDAY_EDITS.add) if (/^\d{4}-\d{2}-\d{2}$/.test(d)) base.push([d, 'admin']);
  for (const [d, kind] of base) if (!HOLIDAY_EDITS.remove.includes(d)) HOLIDAY_INFO.set(d, { kind });
  const off = (x) => x.getDay() === 0 || x.getDay() === 6 || HOLIDAY_INFO.has(isoOf(x));
  for (const [d, h] of [...HOLIDAY_INFO].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
    if (x.getDay() !== 0 && x.getDay() !== 6) continue;
    while (off(x)) x.setDate(x.getDate() + 1);
    const t = isoOf(x);
    if (!HOLIDAY_EDITS.remove.includes(t)) HOLIDAY_INFO.set(t, { kind: 'transfer', of: d });
  }
}
const HOLIDAYS = new Set(HOLIDAY_INFO.keys());
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const isWorkday = (d) => d.getDay() !== 0 && d.getDay() !== 6 && !HOLIDAYS.has(iso(d));
/** n-th working day of the month after `m` (0-based month of YEAR) */
/** The n-th working day after month m of `year` (the deadline of that month's transfers). */
export function nthWorkday(m, n, year = YEAR) {
  const d = new Date(year, m + 1, 1);
  let c = 0;
  while (true) { if (isWorkday(d)) { c++; if (c === n) return new Date(d); } d.setDate(d.getDate() + 1); }
}
export function workdaysBetween(a, b) {
  if (b <= a) return 0;
  const d = new Date(a); let c = 0;
  d.setDate(d.getDate() + 1);
  while (d <= b) { if (isWorkday(d)) c++; d.setDate(d.getDate() + 1); }
  return c;
}
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/* ---------- Distribution rules (versioned) ---------- */
export const RULES = [
  { id: 'R-5.9', source: 'society', ver: 'v2014.1', basis: 'Ustav 5.9 · Tartib 2.4', from: '2014-04-29',
    parts: [['region', 20], ['center', 10], ['society', 60], ['groups', 10]] },
  { id: 'R-5.10', source: 'regionDirect', ver: 'v2014.1', basis: 'Ustav 5.10 · Tartib 3.4', from: '2014-04-29',
    parts: [['groups', 10], ['center', 36], ['region', 54]] },
  { id: 'R-OTH', source: 'regionOther', ver: 'v2014.1', basis: 'Tartib 3.5', from: '2014-04-29',
    parts: null, blocked: 'separate' },
  { id: 'R-NO', source: 'regionFromSocieties', ver: '—', basis: 'Ustav 5.10', parts: null, blocked: 'redistribution' },
  { id: 'R-SEP', source: 'restricted', ver: '—', basis: 'Tartib 2.7', parts: null, blocked: 'separate' },
];
/** Split `amount` (whole so'm) by rule; rounding remainder goes to the last direction. */
export function distribute(amount, ruleId, groupRate = 10) {
  const rule = RULES.find((r) => r.id === ruleId);
  if (!rule || !rule.parts) return { rule, rows: [], total: 0, blocked: rule && rule.blocked };
  let acc = 0;
  const retained = ruleId === 'R-5.9' ? 'society' : 'region';
  const available = rule.parts.find(([key]) => key === retained)[1] + 10;
  if (!Number.isFinite(groupRate) || groupRate < 10 || groupRate > available) {
    return { rule, rows: [], total: 0, blocked: 'groupRate' };
  }
  const parts = rule.parts.map(([key, value]) => [key, key === 'groups' ? groupRate : key === retained ? available - groupRate : value]);
  const rows = parts.map(([to, pct], i) => {
    const last = i === rule.parts.length - 1;
    const sum = last ? amount - acc : Math.floor((amount * pct) / 100);
    acc += sum;
    return { to, pct, sum };
  });
  return { rule, rows, total: acc };
}

export const TARIFFS = [
  { id: 'T-24', from: '2024-01-01', to: '2025-12-31', monthly: 10000, entry: 20000, decision: 'Kengash qarori №3/23' },
  { id: 'T-26', from: '2026-01-01', to: null, monthly: 1360000 * 0.008, entry: 0, decision: '0,8%' },
];
// the tariff in force in the financial year shown (2025 and before: 10 000 a month + 20 000 entry)
export const TARIFF = TARIFFS.find((x) => x.from.slice(0, 4) <= String(YEAR) && (!x.to || x.to.slice(0, 4) >= String(YEAR))) || TARIFFS.at(-1);
export const BENEFITS = { pensioner: 0.5, disabled: 1, student: 0.5 };

/* ---------- Organisation tree ---------- */
const RAW = [
  ['Qoraqalpogʻiston Respublikasi', 'Республика Каракалпакстан', 'Republic of Karakalpakstan', ['Nukus sh.', 'Xoʻjayli', 'Toʻrtkoʻl', 'Chimboy']],
  ['Andijon viloyati', 'Андижанская область', 'Andijan region', ['Andijon sh.', 'Asaka', 'Xonobod sh.', 'Shahrixon']],
  ['Buxoro viloyati', 'Бухарская область', 'Bukhara region', ['Buxoro sh.', 'Gʻijduvon', 'Kogon sh.', 'Vobkent']],
  ['Fargʻona viloyati', 'Ферганская область', 'Fergana region', ['Fargʻona sh.', 'Margʻilon sh.', 'Qoʻqon sh.', 'Rishton']],
  ['Jizzax viloyati', 'Джизакская область', 'Jizzakh region', ['Jizzax sh.', 'Zomin', 'Gʻallaorol', 'Doʻstlik']],
  ['Xorazm viloyati', 'Хорезмская область', 'Khorezm region', ['Urganch sh.', 'Xiva', 'Xonqa', 'Gurlan']],
  ['Namangan viloyati', 'Наманганская область', 'Namangan region', ['Namangan sh.', 'Chust', 'Kosonsoy', 'Pop']],
  ['Navoiy viloyati', 'Навоийская область', 'Navoi region', ['Navoiy sh.', 'Zarafshon sh.', 'Karmana', 'Nurota']],
  ['Qashqadaryo viloyati', 'Кашкадарьинская область', 'Kashkadarya region', ['Qarshi sh.', 'Shahrisabz', 'Kitob', 'Gʻuzor']],
  ['Samarqand viloyati', 'Самаркандская область', 'Samarkand region', ['Samarqand sh.', 'Urgut', 'Kattaqoʻrgʻon', 'Pastdargʻom']],
  ['Sirdaryo viloyati', 'Сырдарьинская область', 'Syrdarya region', ['Guliston sh.', 'Yangiyer sh.', 'Boyovut', 'Sirdaryo']],
  ['Surxondaryo viloyati', 'Сурхандарьинская область', 'Surkhandarya region', ['Termiz sh.', 'Denov', 'Sherobod', 'Shoʻrchi']],
  ['Toshkent viloyati', 'Ташкентская область', 'Tashkent region', ['Nurafshon sh.', 'Chirchiq sh.', 'Olmaliq sh.', 'Zangiota']],
  ['Toshkent shahri', 'город Ташкент', 'Tashkent city', ['Yunusobod', 'Chilonzor', 'Mirzo Ulugʻbek', 'Yakkasaroy']],
];
export const REGIONS = [];
export const SOCIETIES = [];
export const GROUPS = [];
RAW.forEach(([uz, ru, en, ds], ri) => {
  const region = { id: `R${String(ri + 1).padStart(2, '0')}`, name: { uz, ru, en }, societies: [] };
  REGIONS.push(region);
  ds.forEach((d, di) => {
    const s = { id: `${region.id}-S${di + 1}`, region: region.id, name: d, groups: [],
      payRate: 0.62 + R() * 0.36, discipline: R(), account: `TEST0000${int(100000000000, 999999999999)}` };
    region.societies.push(s.id); SOCIETIES.push(s);
    const gn = int(2, 3);
    for (let g = 1; g <= gn; g++) {
      const grp = { id: `${s.id}-G${g}`, society: s.id, region: region.id, n: g, head: null };
      s.groups.push(grp.id); GROUPS.push(grp);
    }
  });
});
// Bukhara pilot: the region's 2 cities and 11 districts (the first four are in RAW above). Demo accounts and figures.
const PILOT = { R03: ['Buxoro tumani', 'Kogon tumani', 'Olot', 'Jondor', 'Qorakoʻl', 'Qorovulbozor', 'Peshku', 'Romitan', 'Shofirkon'] };
useRng(true);
for (const [rid, names] of Object.entries(PILOT)) {
  const region = REGIONS.find((r) => r.id === rid);
  for (const d of names) {
    const s = { id: `${rid}-S${region.societies.length + 1}`, region: rid, name: d, groups: [], extra: true,
      payRate: 0.62 + R() * 0.36, discipline: R(), account: `TEST0000${int(100000000000, 999999999999)}` };
    region.societies.push(s.id); SOCIETIES.push(s);
    const gn = int(2, 3);
    for (let g = 1; g <= gn; g++) {
      const grp = { id: `${s.id}-G${g}`, society: s.id, region: rid, n: g, head: null };
      s.groups.push(grp.id); GROUPS.push(grp);
    }
  }
}
useRng(false);
/** The societies of the original demo set (random picks below stay on them so the seeded story does not change). */
const BASE_SOCIETIES = SOCIETIES.filter((s) => !s.extra);
export const byId = {};
[...REGIONS, ...SOCIETIES, ...GROUPS].forEach((o) => { byId[o.id] = o; });

/* ---------- Members ---------- */
const LAST_M = ['Karimov', 'Rahimov', 'Toshmatov', 'Yusupov', 'Abdullayev', 'Ismoilov', 'Nazarov', 'Xolmatov', 'Ergashev', 'Saidov', 'Qodirov', 'Mirzayev', 'Usmonov', 'Haydarov', 'Sobirov', 'Normatov', 'Joʻrayev', 'Aliyev', 'Hamidov', 'Tursunov', 'Valiyev', 'Rasulov', 'Sharipov', 'Oripov'];
const FIRST_M = ['Aziz', 'Bekzod', 'Jasur', 'Sardor', 'Otabek', 'Dilshod', 'Rustam', 'Sherzod', 'Akmal', 'Bobur', 'Ulugʻbek', 'Farrux', 'Javlon', 'Shoxrux', 'Anvar', 'Doniyor', 'Ilhom', 'Murod', 'Nodir', 'Temur'];
const FIRST_F = ['Dilnoza', 'Gulnora', 'Madina', 'Nilufar', 'Shahnoza', 'Zarina', 'Malika', 'Feruza', 'Kamola', 'Sevara', 'Mohira', 'Nodira', 'Lola', 'Barno', 'Umida', 'Yulduz', 'Dildora', 'Ozoda'];
const PATR = ['Bahodir', 'Alisher', 'Rustam', 'Karim', 'Ergash', 'Shavkat', 'Abdulla', 'Mahmud', 'Odil', 'Tolib', 'Hamid', 'Salim'];

export const CODES = { R01:'QOR', R02:'AND', R03:'BUX', R04:'FAR', R05:'JIZ', R06:'XOR', R07:'NAM', R08:'NAV', R09:'QAS', R10:'SAM', R11:'SIR', R12:'SUR', R13:'TOV', R14:'TOS' };
export const MEMBERS = [];
export function nextCardNumber(region) {
  const prefix = CODES[region] + '-';
  const max = MEMBERS.reduce((n, m) => m.cardNo?.startsWith(prefix) ? Math.max(n, Number(m.cardNo.slice(prefix.length)) || 0) : n, 0);
  return prefix + String(max + 1).padStart(6, '0');
}
const regionSequences = {};
let seq = 1;
for (const s of SOCIETIES) {
  useRng(s.extra);
  const n = int(70, 190);
  for (let i = 0; i < n; i++) {
    const f = R() < 0.46;
    const last = pick(LAST_M);
    const joinedYear = R() < 0.14 ? YEAR : int(2016, 2025);
    const joinedMonth = joinedYear === YEAR ? int(0, MONTHS - 1) : int(0, 11);
    const joined = new Date(joinedYear, joinedMonth, int(1, 28));
    const st = R();
    const status = st < 0.9 ? 'active' : st < 0.95 ? 'suspended' : st < 0.98 ? 'transferred' : 'left';
    const b = R();
    const benefit = b < 0.08 ? 'pensioner' : b < 0.11 ? 'disabled' : b < 0.15 ? 'student' : null;
    const startM = joinedYear === YEAR ? joinedMonth : 0;
    const due = status === 'active' ? MONTHS - startM : Math.max(0, Math.min(MONTHS, int(2, 8)) - startM);
    const paid = benefit === 'disabled' ? due : Math.min(due, Math.round(due * (s.payRate + (R() - 0.5) * 0.5)));
    MEMBERS.push({
      cardNo: CODES[s.region] + '-' + String(regionSequences[s.region] = (regionSequences[s.region] || 0) + 1).padStart(6, '0'),
      id: `FN-${String(seq++).padStart(6, '0')}`,
      name: `${f ? last + 'a' : last} ${f ? pick(FIRST_F) : pick(FIRST_M)} ${pick(PATR)} ${f ? 'qizi' : 'oʻgʻli'}`,
      gender: f ? 'f' : 'm', doc: `XX-${int(100000, 999999)}`,
      joined, order: `№${int(1, 140)}-B`, region: s.region, society: s.id, group: pick(s.groups),
      status, benefit, startM, due, paid: Math.max(0, paid), ph: R(),
      phone: `+998 ${pick(['90', '91', '93', '94', '97', '99', '88'])} ••• •• ${int(10, 99)}`,
    });
  }
}
useRng(false);
// a member whose joining date is still ahead of today is not a member yet: the sample never shows the future
for (const m of MEMBERS) if (m.joined > TODAY) m.joined = new Date(TODAY);
for (const g of GROUPS) {
  const m = MEMBERS.find((x) => x.group === g.id && x.status === 'active');
  g.head = m ? m.name.split(' ').slice(0, 2).join(' ') : '—';
}
const tariffOf = (y) => TARIFFS.find((x) => x.from.slice(0, 4) <= String(y) && (!x.to || x.to.slice(0, 4) >= String(y))) || TARIFFS.at(-1);
export const memberRate = (m, y = YEAR) => (y === YEAR ? TARIFF : tariffOf(y)).monthly * (1 - (BENEFITS[m.benefit] || 0));
/** A member entered in the system (startYear/startMonth = month of entry) owes every month from entry to the last open
 *  month of the financial year shown. Entered in January while December is being closed: the charges belong to the new
 *  year, which this year's figures do not show. */
export function accrue(m) {
  // a new financial year: what the member still owed (or had paid ahead) at the end of the earlier one is carried over once,
  // at that year's rate, and the months of the new year start from zero
  if (m.yearOf !== undefined && m.yearOf < YEAR && m.startYear <= m.yearOf) {
    const left = Math.round((((m.due || 0) - (m.paid || 0)) * memberRate(m, m.yearOf) - (m.payrollCredit || 0)) * 100) / 100;
    m.carry = Math.round(((m.carry || 0) + left) * 100) / 100; m.paid = 0; m.payrollCredit = 0;
  }
  m.yearOf = YEAR;
  if (m.startYear > YEAR) { m.startM = MONTHS; if (m.status === 'active') m.due = 0; return m; }
  m.startM = m.startYear < YEAR ? 0 : Math.min(m.startMonth, MONTHS);
  if (m.status === 'active') m.due = Math.max(0, MONTHS - m.startM);
  return m;
}
/** The months a member entered today is charged for (none when the entry belongs to the next financial year). */
export const entryMonth = () => (TODAY.getFullYear() > YEAR ? null : TODAY.getMonth());
// carry: the balance brought from earlier years (owed > 0, paid ahead < 0)
const balance = (m) => (m.due - m.paid) * memberRate(m) - (m.payrollCredit || 0) + (m.carry || 0);
export const memberDebt = (m) => Math.max(0, balance(m));
/** Paid through payroll beyond what is owed: kept as an advance for the coming months, never dropped. */
export const memberAdvance = (m) => Math.max(0, Math.round(-balance(m) * 100) / 100);

/* ---------- Monthly aggregates per society ---------- */
// agg[societyId] = { charged:[10], received:[10], entry:[10] }
const LATE = [0.18, 0.04, 0.22, 0.06, 0.1, 0.16, 0.34, 0.3, 0.05, 0];
export const AGG = {};
for (const s of SOCIETIES) AGG[s.id] = { charged: Array(MONTHS).fill(0), received: Array(MONTHS).fill(0) };
for (const m of MEMBERS) {
  useRng(byId[m.society].extra);
  const a = AGG[m.society]; const rate = memberRate(m);
  for (let k = 0; k < m.due; k++) a.charged[m.startM + k] += rate;
  // paid months are spread across the member's due range (partial payers skip some months)
  for (let k = 0; k < m.paid; k++) {
    let mm = m.startM + Math.floor(((k + m.ph) * m.due) / m.paid);
    if (mm < MONTHS - 1 && R() < LATE[mm]) mm++; // seasonal lateness: holidays and summer push payments into the next month
    a.received[mm] += rate;
  }
  if (m.joined.getFullYear() === YEAR) { a.charged[m.startM] += TARIFF.entry; a.received[m.startM] += TARIFF.entry; }
}
useRng(false);

/* ---------- Transfer obligations ---------- */
// For each society & month: 20% to region, 10% to center (due 5th working day of next month).
/** Status and overdue days of an unsettled obligation as of TODAY (one rule for generated, saved and new rows). */
/** Needs attention: overdue, ordered but not confirmed after the due date, or partly paid AND past the due date.
 *  A part payment made before the due date is not a problem yet. One definition for every page. */
export const isProblem = (o) => o.status === 'overdue' || o.status === 'unconfirmed' || (o.status === 'partial' && o.dueDate < TODAY);
export function refreshDeadline(o) {
  if (['done', 'doneLate', 'voided'].includes(o.status)) return o;
  const late = o.dueDate < TODAY;
  o.overdueDays = late ? workdaysBetween(o.dueDate, TODAY) : 0;
  o.status = o.paid > 0 ? 'partial' : late ? (o.orderDate ? 'unconfirmed' : 'overdue') : (o.orderDate ? 'ordered' : 'pending');
  return o;
}

// For each region & month: 36% of direct collections to center (due 3rd working day).
export const OBLIGATIONS = [];
let oseq = 1, xoseq = 1;
function makeOb(o) {
  const dueDate = nthWorkday(o.month, o.dueN);
  const closed = dueDate < TODAY;
  const disc = o.discipline;
  let paid = 0, orderDate = null, bankDate = null;
  const roll = R();
  if (closed) {
    if (roll < 0.70 + disc * 0.2) { paid = o.amount; orderDate = addDays(dueDate, -int(1, 4)); bankDate = addDays(orderDate, int(0, 1)); }
    else if (roll < 0.86 + disc * 0.1) { paid = o.amount; orderDate = addDays(dueDate, int(1, 9)); bankDate = addDays(orderDate, 1); }
    else if (roll < 0.94) { paid = Math.round(o.amount * (0.3 + R() * 0.5)); orderDate = addDays(dueDate, int(-2, 6)); bankDate = addDays(orderDate, 1); }
    else if (roll < 0.97) { orderDate = addDays(dueDate, int(0, 3)); } // order issued, bank not confirmed
  } else if (roll < 0.22) { orderDate = addDays(TODAY, -int(0, 2)); }
  if (bankDate && bankDate > TODAY) { bankDate = null; paid = 0; }
  if (orderDate && orderDate > TODAY) orderDate = null;
  const status = !closed && !paid ? (orderDate ? 'ordered' : 'pending')
    : paid >= o.amount ? (bankDate <= dueDate ? 'done' : 'doneLate')
    : paid > 0 ? 'partial' : orderDate ? 'unconfirmed' : 'overdue';
  const overdueDays = closed && status !== 'done' ? workdaysBetween(dueDate, bankDate && paid >= o.amount ? bankDate : TODAY) : 0;
  const { extra, ...ob } = o;
  OBLIGATIONS.push({ ...ob, id: extra ? `OB-B${String(xoseq++).padStart(4, '0')}` : `OB-${String(oseq++).padStart(5, '0')}`, dueDate, paid, orderDate, bankDate, status, overdueDays,
    orderNo: orderDate ? `PT-${int(1000, 9999)}` : null, bankRef: bankDate ? `TXN${int(10000000, 99999999)}` : null });
}
for (let m = 0; m < MONTHS; m++) {
  for (const s of SOCIETIES) {
    useRng(s.extra);
    const base = Math.round(AGG[s.id].received[m]);
    const { rows } = distribute(base, 'R-5.9');
    makeOb({ from: s.id, to: s.region, kind: 'society', month: m, dueN: 5, amount: rows[0].sum, rule: 'R-5.9', pct: 20, discipline: s.discipline, extra: s.extra });
    makeOb({ from: s.id, to: 'CENTER', kind: 'society', month: m, dueN: 5, amount: rows[1].sum, rule: 'R-5.9', pct: 10, discipline: s.discipline, extra: s.extra });
  }
  useRng(false);
  for (const r of REGIONS) {
    const direct = Math.round(1800000 + R() * 4200000);
    const { rows } = distribute(direct, 'R-5.10');
    makeOb({ from: r.id, to: 'CENTER', kind: 'region', month: m, dueN: 3, amount: rows[1].sum, base: direct, rule: 'R-5.10', pct: 36, discipline: 0.6 });
  }
}

/* ---------- Bank statements, Jan–Oct ---------- */
// Matched receipts of a society in a month add up exactly to AGG.received, so every total in the UI
// can be drilled down to the bank lines it came from.
export const BANK = [];
let tseq = 1, xtseq = 1;
const XBANK = []; // pilot societies' lines, added after the seeded repeats below so those stay the same
const MON_UZ = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktyabr', 'noyabr', 'dekabr'];
const lastDay = (m) => (YEAR === TODAY.getFullYear() && m === TODAY.getMonth() ? TODAY.getDate() : new Date(YEAR, m + 1, 0).getDate());
for (let m = 0; m < MONTHS; m++) {
  for (const s of SOCIETIES) {
    useRng(s.extra);
    let left = Math.round(AGG[s.id].received[m]);
    AGG[s.id].received[m] = left;
    const parts = int(2, 5);
    for (let p = 0; p < parts && left > 0; p++) {
      const amt = p === parts - 1 ? left : Math.min(left, Math.round(left * (0.2 + R() * 0.3) / 1000) * 1000);
      left -= amt;
      const cnt = Math.max(1, Math.round(amt / TARIFF.monthly));
      (s.extra ? XBANK : BANK).push({ id: s.extra ? `TXN${String(70000000 + xtseq++)}` : `TXN${String(60000000 + tseq++)}`, date: new Date(YEAR, m, int(1, lastDay(m))), month: m, amount: amt,
        payer: `${s.name} tayanch guruhi (roʻyxat ${cnt} nafar)`, account: s.account, society: s.id, region: s.region,
        purpose: `Aʼzolik badali, ${MON_UZ[m]} ${YEAR}, ${cnt} aʼzo`, status: 'matched' });
    }
  }
  useRng(false);
}
const UNKNOWN = ['Jismoniy shaxs', 'XK «Baraka Savdo»', 'Naqd pul topshirish', 'P2P oʻtkazma', 'MChJ «Ishonch Servis»'];
for (let i = 0; i < 14; i++) {
  const s = pick(BASE_SOCIETIES);
  const um = Math.max(0, MONTHS - 2); // unclear receipts sit in the previous month
  BANK.push({ id: `TXN${String(60000000 + tseq++)}`, date: new Date(YEAR, um, int(1, 28)), month: um, amount: int(1, 40) * 12000,
    payer: pick(UNKNOWN), account: s.account, society: s.id, region: s.region, purpose: pick(['badal', 'toʻlov', 'aʼzolik uchun', '—']), status: 'unclear' });
}
for (let i = 0; i < 4; i++) { const src = BANK[int(0, 200)]; BANK.push({ ...src, status: 'duplicate', dupOf: src.id }); }
BANK.push(...XBANK);
BANK.sort((a, b) => b.date - a.date);

/* ---------- Registers & reports submission ---------- */
export const REGISTERS = [];
for (let m = 0; m < MONTHS; m++) {
  for (const s of SOCIETIES) {
    useRng(s.extra);
    const due = new Date(YEAR, m + 1, 5);
    const closed = due < TODAY;
    const late = R() < 0.12 + (1 - s.discipline) * 0.12;
    const sub = closed ? (late ? (R() < 0.3 ? null : addDays(due, int(1, 9))) : addDays(due, -int(0, 4))) : (R() < 0.15 ? addDays(TODAY, -int(0, 3)) : null);
    REGISTERS.push({ kind: 'society', org: s.id, region: s.region, month: m, due, submitted: sub, ver: sub ? int(1, 3) : 0 });
  }
  useRng(false);
  for (const r of REGIONS) {
    const due = new Date(YEAR, m + 1, 7);
    const closed = due < TODAY;
    const sub = closed ? addDays(due, R() < 0.15 ? int(1, 5) : -int(0, 2)) : null;
    REGISTERS.push({ kind: 'region', org: r.id, region: r.id, month: m, due, submitted: sub, ver: sub ? int(1, 2) : 0 });
  }
}

// nothing is submitted after today
for (const r of REGISTERS) if (r.submitted && r.submitted > TODAY) { r.submitted = null; r.ver = 0; }
/* ---------- Support group expenses ---------- */
export const EXPENSES = [];
const EXP = ['Tushuntirish varaqalari chop etish', 'Iste’molchilar uchun seminar', 'Bozor monitoringi (transport)', 'Ofis jihozlari', 'Huquqiy maslahat kuni', 'Aloqa xizmatlari'];
for (const g of GROUPS) {
  useRng(byId[g.society].extra);
  const n = int(1, 4);
  for (let i = 0; i < n; i++) {
    EXPENSES.push({ id: `EX-${g.id}-${i}`, group: g.id, society: g.society, region: g.region, title: pick(EXP),
      date: new Date(YEAR, int(0, Math.max(0, MONTHS - 2)), int(1, 28)), amount: int(2, 18) * 25000, doc: R() < 0.84 ? `Dalolatnoma №${int(10, 99)}` : null });
  }
}
useRng(false);

/* ---------- Audit journal (seed) ---------- */
export const USERS = ['A. Karimov (markaziy moliya)', 'D. Rahimova (buxgalter)', 'S. Yusupov (rais)', 'N. Saidova (auditor)', 'tizim'];
export const AUDIT = [];
const BASE_MEMBERS = MEMBERS.filter((m) => !byId[m.society].extra);
const ACT = [['import', 'Bank koʻchirmasi yuklandi'], ['confirm', 'Toʻlov bank tomonidan tasdiqlandi'], ['member', 'Aʼzo maʼlumoti oʻzgartirildi'],
  ['order', 'Toʻlov topshiriqnomasi yaratildi'], ['rule', 'Qoida versiyasi koʻrib chiqildi'], ['login', 'Tizimga kirish'], ['register', 'Reyestr yuborildi']];
for (let i = 0; i < 60; i++) {
  const [k, t] = pick(ACT); const s = pick(BASE_SOCIETIES);
  AUDIT.push({ at: new Date(YEAR, TODAY.getMonth(), TODAY.getDate() - 1 - Math.floor(i / 3), int(8, 18), int(0, 59)), user: pick(USERS), kind: k, text: t,
    obj: k === 'member' ? pick(BASE_MEMBERS).id : k === 'confirm' || k === 'order' ? `OB-${String(int(1, 1200)).padStart(5, '0')}` : s.id,
    basis: k === 'confirm' ? `TXN${int(60000000, 60000300)}` : k === 'member' ? 'Ariza №' + int(10, 99) : '—', ip: `10.12.${int(1, 40)}.${int(2, 250)}` });
}

// In real work nothing is generated: the structure (regions, societies, groups) stays, every record comes from the server.
if (LIVE) {
  // the organisation directory the administrator loaded replaces the built-in societies and groups (the 14 regions stay)
  const O = STATE.orgs;
  if (O && Array.isArray(O.societies) && Array.isArray(O.groups)) {
    for (const o of [...SOCIETIES, ...GROUPS]) delete byId[o.id];
    for (const id of Object.keys(AGG)) delete AGG[id];
    SOCIETIES.length = 0; GROUPS.length = 0;
    for (const r of REGIONS) r.societies = [];
    for (const o of O.societies) {
      const region = byId[o.region]; if (!region) continue;
      const s = { id: o.id, region: o.region, name: o.name, groups: [], account: o.account || '', payRate: 0, discipline: 0 };
      region.societies.push(s.id); SOCIETIES.push(s); byId[s.id] = s;
      AGG[s.id] = { charged: Array(MONTHS).fill(0), received: Array(MONTHS).fill(0) };
    }
    for (const o of O.groups) {
      const s = byId[o.society]; if (!s) continue;
      const g = { id: o.id, society: s.id, region: s.region, n: Number(o.id.split('-G')[1]), name: o.name || '', head: '—' };
      s.groups.push(g.id); GROUPS.push(g); byId[g.id] = g;
    }
  }
  for (const a of [MEMBERS, BANK, OBLIGATIONS, REGISTERS, EXPENSES, AUDIT]) a.length = 0;
  for (const id of Object.keys(AGG)) AGG[id] = { charged: Array(MONTHS).fill(0), received: Array(MONTHS).fill(0) };
  for (const g of GROUPS) g.head = '—';
}
