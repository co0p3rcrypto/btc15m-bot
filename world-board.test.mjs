import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoard,priceToBeat,eventUrl,BOARD_SERIES} from './world-board.mjs';
import {tickerAt} from './world-quotes.mjs';

const T = Date.UTC(2026, 11, 21, 9, 37, 10);
const market = (series, at, extra = {}) => {
  const e = tickerAt(series, at);
  return { ticker: e.ticker, openTime: e.open / 1000, closeTime: e.close / 1000, status: 'active', title: 'Up?',
    yesSubTitle: 'Price to beat: $45,288.15', yesBid: '0.68', yesAsk: '0.735', noBid: '0.2646', noAsk: '0.32', ...extra };
};

test('price to beat parses the World subtitle', () => {
  assert.equal(priceToBeat({ yesSubTitle: 'Price to beat: $45,288.15' }), 45288.15);
  assert.equal(priceToBeat({ yesSubTitle: 'Price to beat: $0.5123' }), 0.5123);
  assert.equal(priceToBeat({ yesSubTitle: 'none' }), null);
});

test('board reads every 15m series and links to its World event page', async () => {
  let now = T;
  const board = createBoard({ clock: () => now, fetchMarket: async ticker => market(ticker.split('-')[0], now) });
  await board.tick();
  const rows = board.snapshot();
  assert.deepEqual(rows.map(r => r.asset), ['BTC', 'ETH', 'SOL', 'XRP', 'HYPE']);
  for (const [i, r] of rows.entries()) {
    assert.equal(r.url, 'https://world.xyz/event/' + BOARD_SERIES[i]);
    assert.equal(r.stale, false);
    assert.equal(r.yesAsk, 0.735);
    assert.equal(r.priceToBeat, 45288.15);
  }
  assert.equal(eventUrl('WXBTC15M'), 'https://world.xyz/event/WXBTC15M');
});

test('board rejects the wrong market and drops rows after the window rolls', async () => {
  let now = T;
  const board = createBoard({ clock: () => now, series: ['WXBTC15M'],
    fetchMarket: async () => market('WXBTC15M', now - 900000) });
  await board.tick();
  assert.equal(board.snapshot()[0].yesAsk, undefined);
  assert.equal(board.snapshot()[0].stale, true);
  const good = createBoard({ clock: () => now, series: ['WXBTC15M'], fetchMarket: async () => market('WXBTC15M', now) });
  await good.tick();
  assert.equal(good.snapshot()[0].yesAsk, 0.735);
  now += 900000;
  const rolled = good.snapshot()[0];
  assert.equal(rolled.yesAsk, undefined);
  assert.equal(rolled.ticker, tickerAt('WXBTC15M', now).ticker);
});

test('board keeps the last good row through a failed fetch, then marks it stale', async () => {
  let now = T, fail = false;
  const board = createBoard({ clock: () => now, series: ['WXETH15M'],
    fetchMarket: async () => { if (fail) throw Error('down'); return market('WXETH15M', now); } });
  await board.tick();
  fail = true; now += 20000;
  await board.tick();
  const r = board.snapshot()[0];
  assert.equal(r.yesAsk, 0.735);
  assert.equal(r.stale, true);
});
