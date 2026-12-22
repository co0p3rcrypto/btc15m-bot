// SPOTTER Sports: live calls on World's game-winner markets. Reads public prices, scores and official results only.
// There is no wallet, signing or order code here, and nothing here can reach any.
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {MODES, slotOf, reading, blend, decide, hotSides, pairGames, isDraw} from './sports-engine.mjs';
import {payPrice} from './hyper5-engine.mjs';
export {MODES};
const HOUR = 3600, DAY = 86400, PLAY = 6 * HOUR, FRESH = 90, IMG = 'https://m.world.xyz/';
const num = x => { if (x === null || x === undefined || x === '') return null; const n = Number(x); return Number.isFinite(n) ? n : null; };
const price = x => { const n = num(x); return n !== null && n >= 0 && n <= 1 ? n : null; };
const round = (x, d = 4) => x === null ? null : +x.toFixed(d);

// World's event -> one game, or null when it is not a two-team game with a start time.
export function parseGame(event) {
  const markets = Array.isArray(event?.markets) ? event.markets : [], k = event?.ticker, t = event?.strikeDate;
  if (typeof k !== 'string' || !Number.isInteger(t) || markets.length < 2 || markets.length > 3 || markets.some(m => typeof m?.ticker !== 'string' || typeof m.title !== 'string')) return null;
  if (markets.filter(m => !isDraw(m.title)).length !== 2) return null;
  return {k, t, sides: markets.map(m => ({
    k: m.ticker, n: m.title.slice(0, 60), at: isDraw(m.title) ? 'draw' : ['home', 'away'].includes(m.metadata?.home_or_away) ? m.metadata.home_or_away : null,
    c: /^#[0-9a-f]{6}$/i.test(m.metadata?.team_color ?? '') ? m.metadata.team_color : null,
    img: typeof m.imageUrl === 'string' && m.imageUrl.startsWith(IMG) && /^[\w/.-]+$/.test(m.imageUrl.slice(IMG.length)) ? m.imageUrl.slice(IMG.length) : null,
    open: m.status === 'active', bid: price(m.yesBid), ask: price(m.yesAsk),
  }))};
}
// Kalshi's open markets for one league -> games with their sides. A game's listed time is three hours after its start.
export function parseKalshi(markets) {
  const games = new Map();
  for (const m of Array.isArray(markets) ? markets : []) {
    const start = Date.parse(m?.occurrence_datetime) / 1000 - 3 * HOUR; if (!m?.event_ticker || !m.ticker || !m.yes_sub_title || !Number.isFinite(start)) continue;
    const g = games.get(m.event_ticker) ?? {e: m.event_ticker, t: start, sides: []};
    g.sides.push({k: m.ticker, n: m.yes_sub_title, team: Object.values(m.custom_strike ?? {})[0] ?? null, ...kalshiQuote(m)}); games.set(m.event_ticker, g);
  }
  return [...games.values()];
}
const kalshiQuote = m => ({q: m.status === 'active' ? [price(m.yes_bid_dollars), price(m.yes_ask_dollars)] : null});
// Kalshi's score feed for one game -> {st: 'soon'|'live'|'over', home, away, clock}
export function parseScore(d, sport) {
  if (!d || typeof d !== 'object') return null;
  const st = d.widget_status === 'live' ? 'live' : d.widget_status === 'finished' ? 'over' : 'soon', home = num(d.home_points ?? d.home_same_game_score), away = num(d.away_points ?? d.away_same_game_score);
  const tidy = s => typeof s === 'string' ? s.replace(/^0(\d:)/, '$1').slice(0, 12) : '', nth = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'), left = tidy(d.period_remaining_time ?? d.clock), n = num(d.period ?? d.quarter);
  let clock = '';
  if (st === 'over') clock = 'Final';
  else if (st === 'live') {
    if (sport === 'soccer') clock = d.half === 'HT' ? 'Half time' : tidy(d.time) || (d.half ? d.half + ' half' : '');
    else if (sport === 'baseball') clock = num(d.inning) ? (d.inning_half === 2 ? 'Bottom ' : 'Top ') + nth(d.inning) : '';
    else if (n) { const last = sport === 'hockey' ? 3 : d.period_type === 'half' ? 2 : 4, name = n > last ? (n > last + 1 ? nth(n - last) + ' overtime' : 'Overtime') : nth(n) + (sport === 'hockey' ? ' period' : d.period_type === 'half' ? ' half' : ' quarter'); clock = name + (left ? ', ' + left : ''); }
  }
  return {st, home, away, clock};
}

// sources: world(league) -> events, book(market) -> World's order book, results(event) -> that event's markets,
// kalshiOpen(series) -> markets, kalshiQuotes(tickers) -> markets, milestone(event) -> score id, scores(ids) -> Map(id -> details)
export function createSports({model, sources, clock = Date.now, history = [], onRow = () => {}}) {
  const {rule, leagues: LEAGUES, alias} = model, secs = () => clock() / 1000;
  const leagues = new Map(Object.entries(LEAGUES).map(([id, l]) => [id, {id, ...l, games: new Map(), kalshi: [], kalshiAt: 0, at: 0, next: 0, fails: 0, error: null, series: l.kalshi}]));
  const record = new Map(), total = Object.fromEntries(MODES.map(m => [m, blank()]));   // record: every game with a call, by World event
  let since = null, busy = false, settling = false;
  for (const row of history) apply(row);

  function blank() { return {n: 0, w: 0, void: 0, priced: 0, paid: 0, net: 0, by: {}}; }
  function count(r, m, into) {
    const c = r.calls[m], b = into.by[r.l] ??= {n: 0, w: 0}; if (r.y === null) { into.void++; return; }
    const won = c.i === r.y; into.n++; b.n++; if (won) { into.w++; b.w++; } into.priced++; into.paid += c.ask; into.net += (won ? 1 : 0) - payPrice(c.ask);
  }
  // One line of the record. Calls and results are only ever added; a repeat or a nonsense line is ignored.
  function apply(row) {
    if (validCall(row, LEAGUES)) {
      const r = record.get(row.k) ?? {k: row.k, l: row.l, t: row.t, names: row.names, ks: row.ks, calls: {}, y: undefined}; if (r.calls[row.m] || r.y !== undefined) return false;
      r.calls[row.m] = {i: row.i, p: row.p, ask: row.ask, at: row.at}; record.set(row.k, r); since = since === null ? row.at : Math.min(since, row.at); return true;
    }
    if (row?.r === 1 && record.has(row.k)) {
      const r = record.get(row.k); if (r.y !== undefined || !(row.y === null || (Number.isInteger(row.y) && row.y >= 0 && row.y < r.ks.length))) return false;
      r.y = row.y; r.done = row.at; for (const m of MODES) if (r.calls[m]) count(r, m, total[m]); return true;
    }
    return false;
  }
  const save = row => { if (apply(row)) try { onRow(row); } catch { /* a full disk must never stop the calls */ } };

  const near = (g, now) => g.t - now < DAY + 900 && now < g.t + PLAY;
  function read(g) {
    const w = reading(g.sides.map(s => s.open ? [s.bid, s.ask] : null), rule.spread), q = g.pair?.sides.map(s => s.q) ?? null;
    const k = q && secs() - g.pair.at <= (g.t - secs() < DAY ? 300 : 1500) ? reading(q, rule.spread) : null, b = blend(w, k, rule);
    g.p = b.p; g.from = b.from; g.seen = secs();
  }
  async function refresh(l) {
    const now = secs(), events = await sources.world(l.id), games = new Map();
    for (const e of events) { const g = parseGame(e); if (!g || now > g.t + 4 * DAY) continue; const old = l.games.get(g.k); games.set(g.k, {...g, pair: old?.pair ?? null, score: old?.score ?? null, mile: old?.mile ?? null, mileAt: old?.mileAt ?? 0, slot: old?.slot ?? null, hot: old?.hot ?? null, sold: Boolean(old?.sold) || g.sides.some(s => s.ask !== null)}); }
    // World stops listing a game once it closes. One with an open call keeps its card, without prices, until the result.
    for (const [k, old] of l.games) if (!games.has(k) && record.has(k) && record.get(k).y === undefined) games.set(k, {...old, gone: true, sides: old.sides.map(s => ({...s, open: false, bid: null, ask: null}))});
    l.games = games; l.at = now; l.error = null;
    const all = [...games.values()], soon = all.filter(g => near(g, now));
    if (l.series && all.length) try { await second(l, all, soon, now); l.second = null; } catch (e) { l.second = e?.message || 'unavailable'; }   // World alone still works
    for (const g of all) read(g);
    for (const g of soon) await check(l, g);
    if (l.series) try { await follow(l, soon, now); } catch { /* scores are only for show */ }
    const times = all.filter(g => now < g.t + PLAY && g.score?.st !== 'over').map(g => g.t - now), first = times.length ? Math.min(...times) : Infinity;
    l.next = now + (first < 1800 ? 25 : first < DAY ? 120 : all.length ? 600 : 1800);
  }
  // Kalshi's prices: every open game each ten minutes, and the games that matter now every time.
  async function second(l, all, soon, now) {
    let fresh = false;
    if (now - l.kalshiAt >= 600) {
      l.kalshiAt = now - 540;                                       // if this fails, wait a minute before asking again
      const list = parseKalshi(await sources.kalshiOpen(l.series)); l.kalshiAt = now; fresh = true;
      const pairs = pairGames(all.map(g => ({k: g.k, t: g.t, names: g.sides.map(s => s.n)})), list, alias[l.id], l.sport === 'football');
      for (const g of all) { const p = pairs.get(g.k); if (p) { if (g.pair?.e !== p.e) g.mile = null; g.pair = {...p, sides: p.sides.map(s => ({...s})), at: now}; } }   // a game that has just closed keeps its old pair
    }
    const want = fresh ? [] : soon.filter(g => g.pair), two = g => g.sides.length === 2, tickers = want.flatMap(g => two(g) ? [g.pair.sides[0].k] : g.pair.sides.map(s => s.k)), got = new Map();
    for (let i = 0; i < tickers.length; i += 100) for (const m of await sources.kalshiQuotes(tickers.slice(i, i + 100)) ?? []) got.set(m?.ticker, kalshiQuote(m).q);
    for (const g of want) {
      const s = g.pair.sides; if (!got.has(s[0].k)) continue;
      if (two(g)) { const q = got.get(s[0].k); s[0].q = q; s[1].q = q && q[0] !== null && q[1] !== null ? [1 - q[1], 1 - q[0]] : null; } else for (const x of s) x.q = got.get(x.k) ?? null;
      g.pair.at = now;
    }
  }
  // One look per check. A call needs the live order book to confirm the price, the size and the confidence.
  async function check(l, g) {
    const now = secs(), slot = slotOf(now, g.t); if (slot === null || slot === g.slot || !g.p || record.get(g.k)?.y !== undefined) return;
    const made = record.get(g.k)?.calls ?? {}, before = g.hot, sides = g.sides.map(s => s.open ? [s.bid, s.ask] : null), first = decide(g.p, sides, rule, before);
    const i = MODES.filter(m => !made[m]).map(m => first[m]).find(x => x !== null) ?? null;
    if (i !== null) {
      let b; try { b = await sources.book(g.sides[i].k); } catch { return; }        // try again at the next refresh
      const y = b?.yes, n = b?.no; if (!y || !(Math.abs(secs() - y.ts) <= FRESH) || b.status !== 'active') return;
      g.sides[i].bid = price(y.bid); g.sides[i].ask = price(y.ask);
      if (g.sides.length === 2 && n) { g.sides[1 - i].bid = price(n.bid); g.sides[1 - i].ask = price(n.ask); }
      read(g); if (!g.p) return;
      const quotes = g.sides.map((s, j) => j === i ? [s.bid, s.ask, num(y.askQty)] : null), go = decide(g.p, quotes, rule, before), at = Math.floor(secs());
      for (const m of MODES) if (go[m] === i && !made[m]) save({c: 1, k: g.k, l: l.id, t: g.t, names: g.sides.map(s => s.n), ks: g.sides.map(s => s.k), m, i, p: Math.min(.9999, round(g.p[i])), ask: round(g.sides[i].ask), at});
    }
    g.slot = slot; g.hot = hotSides(g.p, rule);
  }
  // Scores: find each game's score id once, then read all live games together.
  async function follow(l, soon, now) {
    const on = soon.filter(g => g.pair && now > g.t - 1800 && g.score?.st !== 'over'); let looks = 0;
    for (const g of on) if (!g.mile && now - g.mileAt > 300 && looks < 8) { looks++; g.mileAt = now; try { g.mile = await sources.milestone(g.pair.e); } catch { /* later */ } }
    const ready = on.filter(g => g.mile);
    for (let i = 0; i < ready.length; i += 40) {
      const part = ready.slice(i, i + 40), got = await sources.scores(part.map(g => g.mile.id));
      for (const g of part) {
        const s = parseScore(got.get(g.mile.id), l.sport); if (!s) continue;
        const team = j => { const id = g.pair.sides[j].team; return g.sides[j].at === 'draw' ? null : id && id === g.mile.home ? s.home : id && id === g.mile.away ? s.away : g.sides[j].at === 'home' ? s.home : g.sides[j].at === 'away' ? s.away : null; };
        g.score = {st: s.st, clock: s.clock, pts: g.sides.map((_, j) => team(j))};
      }
    }
  }
  async function tick() {
    if (busy) return; busy = true;
    try {
      const now = secs();
      for (const l of [...leagues.values()].filter(l => now >= l.next).sort((a, b) => a.next - b.next)) {
        try { await refresh(l); l.fails = 0; } catch (e) { l.fails++; l.error = e?.message || 'unavailable'; l.next = secs() + Math.min(600, 15 * 2 ** l.fails); }   // 30, 60, 120 ... so a limit is respected
      }
    } finally { busy = false; }
  }
  // World's official result decides every call. A game without exactly one winner is void and counts neither way.
  async function settle() {
    if (settling) return; settling = true;
    try {
      const now = secs();
      for (const r of record.values()) {
        if (r.y !== undefined || now < (r.look ?? r.t + 1.5 * HOUR)) continue;
        r.look = now + (now < r.t + 8 * HOUR ? 60 : 900);
        let m; try { m = await sources.results(r.k); } catch { continue; }
        const got = new Map((Array.isArray(m) ? m : []).map(x => [x?.ticker, x])), mine = r.ks.map(k => got.get(k)); if (mine.some(x => !x || x.status !== 'finalized')) continue;
        const won = mine.map((x, i) => x.result === 'yes' ? i : -1).filter(i => i >= 0); save({r: 1, k: r.k, y: won.length === 1 ? won[0] : null, at: Math.floor(secs())});
      }
    } finally { settling = false; }
  }
  const sorted = m => [...record.values()].filter(r => r.calls[m]).sort((a, b) => b.calls[m].at - a.calls[m].at || (a.k < b.k ? -1 : 1));
  // One setting's live calls, newest first: [start, league, event, names, side, minutes from the start, confidence, ask, right|wrong|null, cancelled]
  function list(mode, page = 0, size = 20) {
    const all = sorted(mode);
    return {total: all.length, n: total[mode].n, w: total[mode].w, from: all.at(-1)?.calls[mode].at ?? null, to: all[0]?.calls[mode].at ?? null,
      rows: all.slice(page * size, (page + 1) * size).map(r => { const c = r.calls[mode]; return [r.t, r.l, r.k, r.names, c.i, Math.round((c.at - r.t) / 60), c.p, c.ask, Number.isInteger(r.y) ? r.y === c.i : null, r.y === null ? 1 : 0]; })};
  }
  function snapshot() {
    const now = secs(), games = [];
    for (const l of leagues.values()) for (const g of l.games.values()) {
      const r = record.get(g.k), waiting = r && r.y === undefined; if (r && !waiting) continue;                                    // decided: it is in the history now
      if (!waiting && (g.t - now > 36 * HOUR || now > g.t + PLAY || g.score?.st === 'over' || !g.sold)) continue;   // World has never priced it
      games.push({k: g.k, l: l.id, t: g.t, from: g.from, gone: Boolean(g.gone), stale: now - (g.seen ?? 0) > (g.t - now < 1800 ? 120 : g.t - now < DAY ? 600 : 1500), sides: g.sides.map((s, i) => ({k: s.k, n: s.n, at: s.at, c: s.c, img: s.img, bid: round(s.bid), ask: round(s.ask), p: g.p ? round(g.p[i], 3) : null, need: s.ask === null ? null : round(payPrice(s.ask), 3)})), score: g.score, calls: r?.calls ?? {}});
    }
    const listed = new Set(games.map(g => g.k));   // a called game World has stopped listing still waits for its result
    for (const r of record.values()) if (r.y === undefined && !listed.has(r.k)) games.push({k: r.k, l: r.l, t: r.t, from: null, gone: Boolean(leagues.get(r.l)?.at), stale: true, sides: r.names.map((n, i) => ({k: r.ks[i], n, at: isDraw(n) ? 'draw' : null, c: null, img: null, bid: null, ask: null, p: null, need: null})), score: null, calls: r.calls});
    games.sort((a, b) => a.t - b.t || (a.k < b.k ? -1 : 1));
    const day = Object.fromEntries(MODES.map(m => [m, blank()])); let open = Object.fromEntries(MODES.map(m => [m, 0])), made = {...open};
    for (const r of record.values()) for (const m of MODES) if (r.calls[m]) { if (r.y === undefined) open[m]++; else if (r.done >= now - DAY) count(r, m, day[m]); if (r.calls[m].at >= now - DAY) made[m]++; }
    const active = [...leagues.values()].filter(l => l.games.size), err = [...leagues.values()].filter(l => l.error);
    return {now: Math.floor(now * 1000), cuts: rule.cuts, maxAsk: rule.maxAsk, names: Object.fromEntries([...leagues.values()].map(l => [l.id, l.name])), ready: [...leagues.values()].some(l => l.at), down: Boolean(err.length) && err.length === leagues.size,
      leagues: active.map(l => ({id: l.id, name: l.name, sport: l.sport, later: [...l.games.values()].filter(g => g.t - now > 36 * HOUR).length})), games,
      record: Object.fromEntries(MODES.map(m => [m, {all: total[m], day: day[m], open: open[m], made: made[m]}])), since};
  }
  return {tick, settle, snapshot, list, record, leagues};
}
export function validCall(r, LEAGUES) {
  return r?.c === 1 && typeof r.k === 'string' && Object.hasOwn(LEAGUES, r.l) && Number.isInteger(r.t) && Number.isInteger(r.at) && MODES.includes(r.m) && Array.isArray(r.names) && Array.isArray(r.ks) && r.names.length === r.ks.length &&
    [2, 3].includes(r.ks.length) && [...r.names, ...r.ks].every(x => typeof x === 'string') && Number.isInteger(r.i) && r.i >= 0 && r.i < r.ks.length && r.p > .5 && r.p < 1 && r.ask > 0 && r.ask < 1;
}
// Every call from the later-half test, written once by research/sports/later.py. Read only when someone opens the list.
export function openPast(file) {
  const j = JSON.parse(gunzipSync(fs.readFileSync(file)).toString()); if (j.v !== 1 || j.modes.join() !== MODES.join()) throw Error('Past calls file is not readable');
  const by = MODES.map((_, k) => { const rows = j.rows.filter(r => r[5][k]).map(([t, l, e, names, y, q]) => { const [i, min, p, ask] = q[k]; return [t, l, e, names, i, min, p, ask, i === y, 0]; }).sort((a, b) => b[0] + 60 * b[5] - a[0] - 60 * a[5]); return {rows, w: rows.filter(r => r[8]).length}; });
  return (mode, page = 0, size = 20) => { const {rows, w} = by[MODES.indexOf(mode)], when = r => r ? r[0] + 60 * r[5] : null; return {total: rows.length, n: rows.length, w, from: when(rows.at(-1)), to: when(rows[0]), rows: rows.slice(page * size, (page + 1) * size)}; };
}
// Public, read-only sources. get(url, options) -> parsed JSON.
export function sportsSources(get, {worldBase, worldHeaders, kalshiBase}) {
  const world = p => get(worldBase + p, {timeoutMs: 9000, headers: worldHeaders}), kalshi = p => get(kalshiBase + p, {timeoutMs: 8000}), q = encodeURIComponent;
  const pages = async (first, key) => { const out = []; let cursor = ''; for (let i = 0; i < 5; i++) { const j = await first(cursor); if (!Array.isArray(j?.[key])) throw Error('Unexpected reply'); out.push(...j[key]); cursor = j.cursor; if (!cursor || !j[key].length) break; } return out; };
  return {
    world: league => pages(c => world(`events?seriesTicker=${q(league)}&status=active&limit=200&withNestedMarkets=true${c ? '&cursor=' + q(c) : ''}`), 'events'),
    book: async ticker => world(`market/${q(ticker)}/orderbook`),
    results: async event => (await world(`markets?eventTicker=${q(event)}&limit=10`))?.markets,
    kalshiOpen: series => pages(c => kalshi(`/markets?series_ticker=${q(series)}&status=open&limit=1000${c ? '&cursor=' + q(c) : ''}`), 'markets'),
    kalshiQuotes: async tickers => (await kalshi(`/markets?limit=1000&tickers=${tickers.map(q).join(',')}`))?.markets,
    milestone: async event => { const m = (await kalshi(`/milestones?limit=5&related_event_ticker=${q(event)}`))?.milestones?.find(x => x?.id && x.details?.home_team_id); return m ? {id: m.id, home: m.details.home_team_id, away: m.details.away_team_id} : null; },
    scores: async ids => new Map(((await kalshi('/live_data/batch?' + ids.map(i => 'milestone_ids=' + q(i)).join('&')))?.live_datas ?? []).map(x => [x.milestone_id, x.details])),
  };
}
// Server wiring. The record is append-only, starts empty and is never filled from a test.
export function openSports({file, modelFile = new URL('./sports-model.json', import.meta.url), pastFile = new URL('./sports-past.json.gz', import.meta.url), get, worldBase, worldHeaders, kalshiBase, clock = Date.now}) {
  let history = []; try { history = fs.readFileSync(file, 'utf8').split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { /* first run */ }
  const model = JSON.parse(fs.readFileSync(modelFile, 'utf8')), s = createSports({model, history, clock, sources: sportsSources(get, {worldBase, worldHeaders, kalshiBase}), onRow: row => fs.appendFileSync(file, JSON.stringify(row) + '\n')});
  let past = null;
  return {
    tick: s.tick, settle: s.settle, snapshot: () => ({...s.snapshot(), how: model.how, tested: model.tested}),
    // One page of a setting's calls for the history list. Null when the request makes no sense.
    calls(mode, which, page) {
      if (!MODES.includes(mode) || !['live', 'past'].includes(which) || !Number.isInteger(page) || page < 0 || page > 1e5) return null;
      return {mode, list: which, page, ...(which === 'live' ? s.list(mode, page) : (past ||= openPast(pastFile))(mode, page))};
    },
  };
}
