import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {MODES, slotOf, reading, blend, decide, hotSides, pairGames, norm, isDraw} from './sports-engine.mjs';
import {createSports, openSports, sportsSources, parseGame, parseKalshi, parseScore, validCall, openPast} from './sports.mjs';
import {payPrice} from './hyper5-engine.mjs';
const T0 = 1798000200, HOUR = 3600, RULE = {kind: 'mix', bw: .5, bk: .5, need: 1, cuts: {strict: .92, main: .85, max: .80}, maxAsk: .97, spread: .04, gap: .10};
const MODEL = {rule: RULE, leagues: {WXNBA: {name: 'NBA', sport: 'basketball', kalshi: 'KXNBAGAME'}, WXEPL: {name: 'Premier League', sport: 'soccer', kalshi: 'KXEPLGAME'}}, alias: {WXNBA: {'gs warriors': 'golden st'}, WXEPL: {}}};
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + ' vs ' + b), money = x => x === null ? null : String(x);

// A small pretend World and Kalshi. price(game, secondsFromStart) -> chance of each side; the books are built around it.
function stage({games, from, every = 25, model = MODEL, history = [], onRow, tweak = {}}) {
  let now = from * 1000; const calls = {book: 0, world: 0, kalshi: 0, results: 0}, rows = [], s = () => now / 1000;
  const quote = (g, i, half) => { const p = g.price(s() - g.t)?.[i]; return p === undefined || p === null ? [null, null] : [Math.max(.001, p - half), Math.min(.999, p + half)]; };
  const live = l => games.filter(g => g.l === l && s() < (g.ends ?? Infinity) && s() > (g.listed ?? 0));
  const sources = {
    async world(l) { calls.world++; if (tweak.worldDown?.(s())) throw Error('HTTP 500'); return live(l).map(g => ({ticker: g.k, strikeDate: g.t, markets: g.names.map((n, i) => { const [b, a] = quote(g, i, .0075); return {ticker: g.k + '-' + i, title: n, status: 'active', yesBid: money(b), yesAsk: money(a), metadata: {home_or_away: isDraw(n) ? undefined : i ? 'home' : 'away', team_color: '#112233'}, imageUrl: 'https://m.world.xyz/nba/x.png'}; })})); },
    async book(t) { calls.book++; if (tweak.bookDown?.(s())) throw Error('HTTP 500'); const g = games.find(x => t.startsWith(x.k + '-')), i = +t.split('-').pop(), [b, a] = tweak.book?.(g, i, s()) ?? quote(g, i, .0075), other = g.names.length === 2; return {status: 'active', yes: {ts: s() - (tweak.age ?? 1), bid: b, ask: a, bidQty: 12, askQty: tweak.size ?? 12}, no: other ? {ts: s(), bid: 1 - a, ask: 1 - b, bidQty: 12, askQty: 12} : null}; },
    async results(k) { calls.results++; const g = games.find(x => x.k === k); if (!g.over || s() < g.over) return g.names.map((_, i) => ({ticker: k + '-' + i, status: 'active', result: ''})); return g.names.map((_, i) => ({ticker: k + '-' + i, status: 'finalized', result: g.won === null ? '' : i === g.won ? 'yes' : 'no'})); },
    async kalshiOpen(series) { calls.kalshi++; if (tweak.kalshiDown) throw Error('HTTP 429'); const l = Object.keys(model.leagues).find(x => model.leagues[x].kalshi === series); return live(l).filter(g => !g.solo).flatMap(g => (g.other ?? g.names).map((n, i) => ({...mark(g, i, n)}))); },
    async kalshiQuotes(t) { calls.kalshi++; if (tweak.kalshiDown) throw Error('HTTP 429'); return t.map(k => { const g = games.find(x => k.startsWith('K' + x.k + '-')); return mark(g, +k.split('-').pop()); }); },
    async milestone(e) { return {id: 'm' + e, home: 'team1', away: 'team0'}; },
    async scores(ids) { return new Map(ids.map(i => [i, {widget_status: 'live', home_points: 30, away_points: 41, period: 2, period_type: 'quarter', period_remaining_time: '04:12'}])); },
  };
  const mark = (g, i, n) => { const p = (g.second ?? g.price)(s() - g.t)?.[i], [b, a] = p === undefined || p === null ? [null, null] : [p - .005, p + .005]; return {ticker: 'K' + g.k + '-' + i, event_ticker: 'K' + g.k, yes_sub_title: n, status: 'active', occurrence_datetime: new Date((g.t + 3 * HOUR) * 1000).toISOString(), yes_bid_dollars: money(b), yes_ask_dollars: money(a), custom_strike: {basketball_team: 'team' + i}}; };
  const app = createSports({model, sources, clock: () => now, history, onRow: r => { rows.push(r); onRow?.(r); }});
  return {app, rows, calls, now: s, async run(to) { for (; now < to * 1000; now += every * 1000) { await app.tick(); await app.settle(); } }};
}
const climb = (...points) => x => { let p = points[0][1]; for (const [at, v] of points) if (x >= at) p = v; return [p, 1 - p]; };   // a step-by-step price path for the first side
const game = (o = {}) => ({l: 'WXNBA', k: 'WXNBA-G1', t: T0, names: ['GS Warriors', 'LA Clippers'], other: ['Golden State', 'LA Clippers'], price: climb([-1e9, .60], [600, .82], [1500, .87], [2400, .935], [4000, .30]), over: T0 + 2.6 * HOUR, ends: T0 + 2.6 * HOUR, won: 0, ...o});

test('checks run every 15 minutes for a day, then every minute for five hours', () => {
  assert.equal(slotOf(T0 - 86401, T0), null); assert.equal(slotOf(T0 - 86400, T0), 0); assert.equal(slotOf(T0 - 1, T0), 95); assert.equal(slotOf(T0, T0), 96); assert.equal(slotOf(T0 + 59, T0), 96);
  assert.equal(slotOf(T0 + 60, T0), 97); assert.equal(slotOf(T0 + 300 * 60, T0), 396); assert.equal(slotOf(T0 + 301 * 60, T0), null);
});
test('a reading needs a two-sided price no wider than 4 cents', () => {
  const r = reading([[.70, .72], [.29, .31]], .04); near(r[0], .705); near(r[1], .295); near(reading([[.70, .72], null], .04)[0], .71); near(reading([null, [.30, .34]], .04)[0], .68);
  assert.equal(reading([[.70, .75], null], .04), null); assert.equal(reading([[.70, null], [null, .31]], .04), null); assert.equal(reading([[.72, .70], null], .04), null);
  const s = reading([[.49, .51], [.29, .31], [.24, .26]], .04); near(s.reduce((a, b) => a + b, 0), 1); near(s[0], .5 / 1.05); assert.equal(reading([[.49, .51], [.29, .31], null], .04), null);
});
test('two sources more than 10 points apart give no reading, and one source works alone', () => {
  assert.deepEqual(blend([.8, .2], [.69, .31], RULE), {p: null, from: 'apart'}); const b = blend([.90, .10], [.94, .06], RULE); assert.equal(b.from, 'both'); assert.ok(b.p[0] > .90 && b.p[0] < .94); near(b.p[0] + b.p[1], 1);
  assert.equal(blend([.9, .1], null, RULE).from, 'world'); assert.equal(blend(null, [.9, .1], RULE).from, 'kalshi'); assert.equal(blend(null, null, RULE).p, null);
  assert.equal(blend(null, [.9, .1], {...RULE, kind: 'world'}).p, null); near(blend([.9, .1], [.93, .07], {...RULE, kind: 'kalshi'}).p[0], .93); near(blend([1, 0], null, RULE).p[0], .999);
});
test('a call needs the cut-off, 97 cents or less and at least $1 on offer', () => {
  const d = (p, ask, n, rule = RULE, before) => decide([p, 1 - p], [[ask - .015, ask, n], [null, null, null]], rule, before);
  assert.deepEqual(d(.93, .93, 5), {strict: 0, main: 0, max: 0}); assert.deepEqual(d(.86, .85, 5), {strict: null, main: 0, max: 0}); assert.deepEqual(d(.79, .78, 5), {strict: null, main: null, max: null});
  assert.equal(d(.99, .98, 50).max, null); assert.equal(d(.99, .97, 50).strict, 0); assert.equal(d(.93, .93, 1).max, null); assert.equal(d(.93, .93, null).max, null); assert.equal(d(.93, .93).max, 0);
  const twice = {...RULE, need: 2}; assert.equal(d(.93, .93, 5, twice).strict, null); assert.deepEqual(d(.93, .93, 5, twice, hotSides([.86, .14], RULE)), {strict: null, main: 0, max: 0});
});
test('games are joined by names, aliases and start times, never by a guess', () => {
  const w = (k, t, ...names) => ({k, t, names}), z = (e, t, ...names) => ({e, t, sides: names.map((n, i) => ({k: e + i, n}))}), run = (...a) => Object.fromEntries([...pairGames(...a)].map(([k, v]) => [k, [v.e, ...v.sides.map(s => s.n)]]));
  assert.equal(norm('Reg Time: São Paulo State'), 'sao paulo st'); assert.ok(isDraw('Draw') && isDraw('Tie') && !isDraw('Drew'));
  assert.deepEqual(run([w('a', T0, 'GS Warriors', 'LA Clippers')], [z('x', T0, 'LA Clippers', 'Golden State')], {'gs warriors': 'golden st'}), {a: ['x', 'Golden State', 'LA Clippers']});
  assert.deepEqual(run([w('a', T0, 'Arsenal', 'Draw', 'Chelsea')], [z('x', T0, 'Tie', 'Chelsea', 'Arsenal')]), {a: ['x', 'Arsenal', 'Tie', 'Chelsea']});
  assert.deepEqual(run([w('a', T0, 'Arsenal', 'Draw', 'Chelsea')], [z('x', T0, 'Chelsea', 'Arsenal')]), {});                                             // no draw price, so no pair
  assert.deepEqual(run([w('a', T0, 'A', 'B')], [z('x', T0 + 7200, 'A', 'B')]), {}); assert.deepEqual(run([w('a', T0, 'A', 'B')], [z('x', T0 + 7200, 'A', 'B')], {}, true), {a: ['x', 'A', 'B']});
  assert.deepEqual(run([w('a', T0, 'A', 'B'), w('b', T0 + 9000, 'A', 'B')], [z('y', T0 + 9000, 'A', 'B'), z('x', T0 + 60, 'A', 'B')]), {a: ['x', 'A', 'B'], b: ['y', 'A', 'B']});   // a doubleheader
  assert.deepEqual(run([w('a', T0, 'A', 'New Club FC')], [z('x', T0, 'A', 'New Club')]), {a: ['x', 'A', 'New Club']});                                    // one team can only be in one game
  assert.deepEqual(run([w('a', T0, 'A', 'Q')], [z('x', T0, 'A', 'R'), z('y', T0 + 600, 'A', 'S')]), {}); assert.deepEqual(run([w('a', T0, 'P', 'Q')], [z('x', T0, 'R', 'S')]), {});
});
test('one call per setting at the first check that qualifies, never changed, then settled by World', async () => {
  const s = stage({games: [game()], from: T0 - 2 * HOUR}); await s.run(T0 + 3 * HOUR);
  const calls = s.rows.filter(r => r.c), res = s.rows.filter(r => r.r); assert.deepEqual(calls.map(r => r.m), ['max', 'main', 'strict']); assert.equal(res.length, 1); assert.equal(res[0].y, 0);
  for (const [r, from, p] of [[calls[0], 600, .82], [calls[1], 1500, .87], [calls[2], 2400, .935]]) { assert.ok(r.at - T0 >= from && r.at - T0 < from + 85, r.m + ' ' + (r.at - T0)); near(r.p, p, .002); near(r.ask, p + .0075, 1e-4); assert.equal(r.i, 0); assert.deepEqual(r.names, ['GS Warriors', 'LA Clippers']); }
  const {record} = s.app.snapshot(); for (const m of MODES) { const r = calls.find(c => c.m === m); assert.equal(record[m].all.n, 1); assert.equal(record[m].all.w, 1); assert.equal(record[m].open, 0); near(record[m].all.net, 1 - payPrice(r.ask)); assert.deepEqual(record[m].all.by, {WXNBA: {n: 1, w: 1}}); }
  assert.deepEqual(s.app.list('strict').rows[0].slice(0, 5), [T0, 'WXNBA', 'WXNBA-G1', ['GS Warriors', 'LA Clippers'], 0]); assert.equal(s.app.list('strict').rows[0][8], true); assert.equal(s.app.snapshot().games.length, 0);
});
test('a call before the start works, and the other side can be the pick', async () => {
  const s = stage({games: [game({price: climb([-1e9, .05], [0, .5]), won: 0})], from: T0 - 30 * HOUR, every: 60}); await s.run(T0 + 3 * HOUR);
  const calls = s.rows.filter(r => r.c); assert.equal(calls.length, 3); for (const r of calls) { assert.equal(r.i, 1); assert.ok(r.at >= T0 - 86400 && r.at < T0 - 86400 + 900, 'first check of the day'); }
  assert.equal(s.app.snapshot().record.strict.all.w, 0); assert.equal(s.app.snapshot().record.strict.all.n, 1);
});
test('the live order book has the last word on price, size and freshness', async () => {
  const at = (tweak, to = T0 + 3000) => { const s = stage({games: [game({over: null, ends: null})], from: T0 - 600, tweak}); return s.run(to).then(() => s); };
  assert.equal((await at({book: () => [.70, .715]})).rows.length, 0); assert.equal((await at({size: 1.05})).rows.length, 0); assert.equal((await at({age: 600})).rows.length, 0);
  const late = await at({bookDown: x => x < T0 + 660}); assert.equal(late.rows.length, 3); assert.ok(late.rows[0].at >= T0 + 660 && late.rows[0].at < T0 + 720, 'tried again within the minute');
  assert.ok((await at({})).calls.book < 60, 'the book is only read when a call is close');
});
test('World alone still works when Kalshi is down, and disagreement blocks calls', async () => {
  const s = stage({games: [game()], from: T0 - 600, tweak: {kalshiDown: true}}); await s.run(T0 + 2500); assert.equal(s.rows.length, 3); assert.equal(s.app.snapshot().games[0].from, 'world');
  const far = stage({games: [game({second: climb([-1e9, .60])})], from: T0 - 600}); await far.run(T0 + 2500); assert.equal(far.rows.length, 0); assert.equal(far.app.snapshot().games[0].from, 'apart');
});
test('a restart keeps every call and never makes a second one', async () => {
  const first = stage({games: [game()], from: T0 - 600}); await first.run(T0 + 1200); assert.deepEqual(first.rows.map(r => r.m), ['max']); const saved = first.rows.map(r => JSON.parse(JSON.stringify(r)));
  const second = stage({games: [game()], from: T0 + 1250, history: [...saved, ...saved, {c: 1, junk: true}, null, 7]}); assert.equal(second.app.snapshot().record.max.open, 1); await second.run(T0 + 3 * HOUR);
  assert.deepEqual(second.rows.filter(r => r.c).map(r => r.m), ['main', 'strict']); const all = [...saved, ...second.rows], again = stage({games: [], from: T0 + 4 * HOUR, history: all}).app.snapshot().record;
  assert.deepEqual(again, second.app.snapshot().record); assert.equal(again.max.all.n, 1);
});
test('cancelled games count neither way, and a broken feed backs off', async () => {
  const s = stage({games: [game({won: null})], from: T0 - 600}); await s.run(T0 + 3 * HOUR); const r = s.app.snapshot().record.max; assert.deepEqual([r.all.n, r.all.void, r.open], [0, 1, 0]); assert.equal(s.app.list('max').rows[0][9], 1); assert.equal(s.app.list('max').rows[0][8], null);
  const down = stage({games: [game()], from: T0, tweak: {worldDown: () => true}}); await down.run(T0 + 1800); assert.ok(down.calls.world < 20, 'requests ' + down.calls.world); assert.equal(down.app.snapshot().down, true);
});
test('a called game keeps its card after World closes it, and leaves when the result is in', async () => {
  const s = stage({games: [game({ends: T0 + 2.5 * HOUR, over: T0 + 2.8 * HOUR}), game({k: 'WXNBA-G9', price: climb([-1e9, .6]), ends: T0 + 2.5 * HOUR, over: null})], from: T0 - 600}); await s.run(T0 + 2.4 * HOUR); assert.deepEqual(s.app.snapshot().games.map(g => [g.k, g.gone]), [['WXNBA-G1', false], ['WXNBA-G9', false]]);
  await s.run(T0 + 2.7 * HOUR); const g = s.app.snapshot().games; assert.deepEqual(g.map(x => [x.k, x.gone]), [['WXNBA-G1', true]], 'a game without a call just goes'); assert.deepEqual([g[0].sides[0].img, g[0].sides[0].c, g[0].sides[0].ask, g[0].sides[0].bid, g[0].sides[0].need], ['nba/x.png', '#112233', null, null, null]); assert.equal(Object.keys(g[0].calls).length, 3);
  const before = s.rows.length, again = stage({games: [], from: T0 + 2.7 * HOUR, history: s.rows}); assert.equal(again.app.snapshot().games[0].gone, false, 'not called closed before World has been asked'); await again.run(T0 + 2.7 * HOUR + 30); assert.equal(again.app.snapshot().games[0].gone, true);
  await s.run(T0 + 3 * HOUR); assert.equal(s.app.snapshot().games.length, 0); assert.equal(s.rows.length, before + 1); assert.equal(s.app.snapshot().record.max.all.n, 1);
});
test('soccer reads three prices and can call the draw', async () => {
  const p = x => x < 3000 ? [.4, .3, .3] : [.03, .94, .03], s = stage({games: [{l: 'WXEPL', k: 'WXEPL-S1', t: T0, names: ['Arsenal', 'Draw', 'Chelsea'], other: ['Arsenal', 'Tie', 'Chelsea'], price: p, over: T0 + 7000, ends: T0 + 7000, won: 1}], from: T0 - 600}); await s.run(T0 + 2 * HOUR);
  const calls = s.rows.filter(r => r.c); assert.equal(calls.length, 3); assert.ok(calls.every(r => r.i === 1)); assert.equal(s.app.snapshot().record.strict.all.w, 1);
});
test('the page gets scores, sides and prices for live and coming games', async () => {
  const s = stage({games: [game(), game({k: 'WXNBA-G2', t: T0 + 20 * HOUR, over: null, ends: null}), game({k: 'WXNBA-G3', t: T0 + 60 * HOUR, over: null, ends: null})], from: T0 - 600}); await s.run(T0 + 700); const x = s.app.snapshot();
  assert.deepEqual(x.games.map(g => g.k), ['WXNBA-G1', 'WXNBA-G2']); assert.equal(x.leagues[0].later, 1); const g = x.games[0]; assert.deepEqual(g.score, {st: 'live', clock: '2nd quarter, 4:12', pts: [41, 30]}); assert.equal(g.sides[0].img, 'nba/x.png'); near(g.sides[0].p, .82, .003); near(g.sides[0].need, payPrice(g.sides[0].ask), 1e-3); assert.ok(g.sides[0].need > g.sides[0].ask); assert.ok(g.calls.max && !g.calls.strict);
});
test('score feeds read the same way in every sport', () => {
  const c = (d, s) => parseScore({widget_status: 'live', ...d}, s).clock;
  assert.equal(c({period: 1, period_type: 'half', period_remaining_time: '12:03'}, 'basketball'), '1st half, 12:03'); assert.equal(c({period: 5, period_type: 'quarter', period_remaining_time: '2:00'}, 'basketball'), 'Overtime, 2:00'); assert.equal(c({period: 6, period_type: 'quarter'}, 'basketball'), '2nd overtime');
  assert.equal(c({quarter: 3, clock: '09:41'}, 'football'), '3rd quarter, 9:41'); assert.equal(c({period: 4, period_remaining_time: '03:10'}, 'hockey'), 'Overtime, 3:10'); assert.equal(c({half: '2nd', time: "52'"}, 'soccer'), "52'"); assert.equal(c({half: 'HT', time: ''}, 'soccer'), 'Half time');
  assert.equal(c({inning: 7, inning_half: 2}, 'baseball'), 'Bottom 7th'); assert.deepEqual(parseScore({widget_status: 'finished', home_same_game_score: 2, away_same_game_score: 1}, 'soccer'), {st: 'over', home: 2, away: 1, clock: 'Final'}); assert.equal(parseScore(null, 'soccer'), null);
});
test('odd replies are refused', () => {
  const m = (t, n = 'A', o = {}) => ({ticker: t, title: n, status: 'active', yesBid: '0.5', yesAsk: '0.51', ...o}); assert.equal(parseGame({ticker: 'e', strikeDate: T0, markets: [m('a')]}), null); assert.equal(parseGame({ticker: 'e', strikeDate: '5', markets: [m('a'), m('b')]}), null); assert.equal(parseGame({ticker: 'e', strikeDate: T0, markets: [m('a'), m('b'), m('c')]}), null); assert.equal(parseGame(null), null);
  const g = parseGame({ticker: 'e', strikeDate: T0, markets: [m('a', 'A', {imageUrl: 'https://evil.example/x.png', metadata: {team_color: 'red;}'}, yesAsk: '7'}), m('b', 'B')]}); assert.deepEqual([g.sides[0].img, g.sides[0].c, g.sides[0].ask], [null, null, null]);
  assert.deepEqual(parseKalshi([{}, null, {event_ticker: 'x', ticker: 'y', yes_sub_title: 'z', occurrence_datetime: 'soon'}]), []); assert.equal(validCall({c: 1}, MODEL.leagues), false);
});
const HERE = new URL('./', import.meta.url), FROZEN = JSON.parse(fs.readFileSync(new URL('sports-model.json', HERE), 'utf8'));
test('the shipped rule is the one that was frozen before its test', () => {
  assert.equal(FROZEN.v, 1); assert.equal(FROZEN.made, '2026-12-22T10:08:19Z');
  assert.deepEqual(FROZEN.rule, {kind: 'mix', bw: .492, bk: .624, need: 2, cuts: {strict: .92, main: .85, max: .80}, maxAsk: .97, spread: .04, gap: .10});
  assert.equal(Object.keys(FROZEN.leagues).length, 18); for (const [id, l] of Object.entries(FROZEN.leagues)) { assert.match(id, /^WX[A-Z0-9]+$/); assert.match(l.kalshi, /^KX[A-Z0-9]+GAME$/); assert.ok(l.name && ['basketball', 'football', 'hockey', 'baseball', 'soccer'].includes(l.sport)); assert.equal(typeof FROZEN.alias[id], 'object'); }
  assert.match(FROZEN.how, /\{cut\}/); assert.match(FROZEN.how, /two checks in a row/);
});
test('the past calls add up to the win rates on the page', () => {
  const past = openPast(new URL('sports-past.json.gz', HERE));
  for (const m of MODES) {
    const t = FROZEN.tested[m], all = past(m, 0, 1e6), by = {}; assert.equal(all.n, t.n); assert.equal(all.w, t.w); assert.equal(all.total, t.n); let net = 0;
    for (const [start, l, k, names, i, , p, ask, won, cancelled] of all.rows) { const b = by[l] ??= {n: 0, w: 0}; b.n++; if (won) b.w++; net += (won ? 1 : 0) - payPrice(ask); assert.ok(Number.isInteger(start) && k.startsWith(l) && names[i] && p >= FROZEN.rule.cuts[m] - 1e-3 && ask <= FROZEN.rule.maxAsk + 1e-3 && cancelled === 0); }
    assert.deepEqual(by, t.by); near(net / t.n, t.ev, 2e-3); const when = all.rows.map(r => r[0] + 60 * r[5]); assert.ok(when.every((x, i) => !i || x <= when[i - 1]), 'newest first'); assert.equal(new Set(all.rows.map(r => r[2])).size, t.n, 'one call a game');
    const two = past(m, 1); assert.equal(two.rows.length, 20); assert.deepEqual(two.rows, all.rows.slice(20, 40));
  }
});
test('the record is append-only, survives a restart and refuses nonsense', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sports-')), file = path.join(dir, 'sports-calls.ndjson'), world = {worldBase: 'https://world.example/', worldHeaders: {Origin: 'https://world.example'}, kalshiBase: 'https://kalshi.example'};
  try {
    let now = (T0 - 1000) * 1000, over = false; const asked = [], p = .95, K = 'WXNBA-T1';
    const m = (i, x) => ({ticker: K + '-' + i, title: ['Boston', 'Miami'][i], status: over ? 'finalized' : 'active', result: over ? (i ? 'no' : 'yes') : '', yesBid: String((x - .005).toFixed(3)), yesAsk: String((x + .005).toFixed(3))});
    const get = async (url, o) => {
      asked.push(url); const u = new URL(url);
      if (u.host === 'world.example') { assert.equal(o.headers.Origin, 'https://world.example'); if (u.pathname === '/events') return {events: u.searchParams.get('seriesTicker') === 'WXNBA' && !over ? [{ticker: K, strikeDate: T0, markets: [m(0, p), m(1, 1 - p)]}] : [], cursor: ''}; if (u.pathname.endsWith('/orderbook')) return {status: 'active', yes: {ts: now / 1000, bid: p - .005, ask: p + .005, bidQty: 9, askQty: 9}, no: {ts: now / 1000, bid: 1 - p - .005, ask: 1 - p + .005, bidQty: 9, askQty: 9}}; if (u.pathname === '/markets') return {markets: [m(0, p), m(1, 1 - p)]}; }
      assert.equal(o.headers, undefined, 'nothing of ours goes to Kalshi'); if (u.pathname === '/markets') return {markets: []}; throw Error('unexpected ' + url);
    };
    const open = () => openSports({file, get, clock: () => now, ...world}), run = async (s, to) => { for (; now < to * 1000; now += 30000) { await s.tick(); await s.settle(); } };
    const one = open(); assert.equal(fs.existsSync(file), false, 'nothing is written before a call'); assert.equal(one.snapshot().record.max.all.n, 0); assert.equal(one.snapshot().tested.strict.n, FROZEN.tested.strict.n); await run(one, T0 + 300);
    const lines = () => fs.readFileSync(file, 'utf8').trim().split('\n').map(x => JSON.parse(x)); assert.deepEqual(lines().map(r => r.m), MODES); assert.equal(one.snapshot().record.strict.open, 1);
    fs.appendFileSync(file, '{"c":1,"k":"half a li'); fs.appendFileSync(file, '\nnot json\n');
    const two = open(); assert.equal(two.snapshot().record.strict.open, 1); over = true; await run(two, T0 + 2 * HOUR); const r = two.snapshot().record.strict; assert.deepEqual([r.open, r.all.n, r.all.w], [0, 1, 1]);
    const text = fs.readFileSync(file, 'utf8'); assert.equal(text.match(/"c":1,"k":"WXNBA-T1"/g).length, 3); assert.equal(text.match(/"r":1/g).length, 1); assert.deepEqual(open().snapshot().record.strict.all, r.all);
    const c = two.calls('strict', 'live', 0); assert.deepEqual([c.mode, c.list, c.page, c.total, c.n, c.w], ['strict', 'live', 0, 1, 1, 1]); assert.equal(two.calls('strict', 'past', 0).n, FROZEN.tested.strict.n);
    for (const bad of [['x', 'live', 0], ['strict', 'other', 0], ['strict', 'live', -1], ['strict', 'live', 1.5], ['strict', 'live', NaN], ['__proto__', 'past', 0]]) assert.equal(two.calls(...bad), null);
    assert.ok(asked.every(u => /^https:\/\/(world|kalshi)\.example\//.test(u)));
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});
test('the sports code holds no wallet, signing or order path', () => {
  for (const f of ['sports.mjs', 'sports-engine.mjs']) { const s = fs.readFileSync(new URL(f, HERE), 'utf8'); assert.doesNotMatch(s, /process\.env|Keypair|secretKey|privateKey|sendTransaction|\/order\b|method:\s*['"]POST/i); }
});
