'use strict';

/**
 * Currency conversion from Frankfurter API v2 (https://frankfurter.dev, free, no key). The rates are reference rates
 * (published by central banks and other providers), NOT the buy/sell rates of a Vietnamese bank, and the answer says
 * so together with the effective date the API reports.
 */

const { fetchData, cached, vnNow, isNum, ProviderError } = require('./infoCore');

const API = 'https://api.frankfurter.dev/v2/rates';

// what people type (accent-free) -> ISO code
const ALIASES = {
  usd: 'USD', do: 'USD', dola: 'USD', dollar: 'USD', 'do la': 'USD', 'do la my': 'USD', 'my kim': 'USD', 'do my': 'USD',
  eur: 'EUR', euro: 'EUR', 'o ro': 'EUR',
  jpy: 'JPY', yen: 'JPY', 'yen nhat': 'JPY',
  krw: 'KRW', won: 'KRW', 'won han': 'KRW',
  vnd: 'VND', dong: 'VND', 'viet nam dong': 'VND', 'tien viet': 'VND', 'tien viet nam': 'VND',
  gbp: 'GBP', 'bang anh': 'GBP',
  cny: 'CNY', rmb: 'CNY', 'nhan dan te': 'CNY', 'tien trung': 'CNY',
  thb: 'THB', baht: 'THB', 'bat thai': 'THB',
  sgd: 'SGD', aud: 'AUD', cad: 'CAD', chf: 'CHF', hkd: 'HKD', twd: 'TWD', myr: 'MYR', idr: 'IDR', inr: 'INR', php: 'PHP', nzd: 'NZD',
};
const NAMES = { VND: 'đồng', USD: 'USD', EUR: 'EUR', JPY: 'yên', KRW: 'won', GBP: 'bảng Anh', CNY: 'nhân dân tệ', THB: 'baht' };

/** ISO code for a typed currency word (accent-free), or '' when unknown. */
function currencyCode(word) {
  const w = String(word || '').trim().toLowerCase();
  if (ALIASES[w]) return ALIASES[w];
  return /^[a-z]{3}$/.test(w) ? w.toUpperCase() : '';
}

const fmt = (n, maxDigits) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: maxDigits });
const money = (n, code) => (code === 'VND' || code === 'KRW' || code === 'JPY' || code === 'IDR' ? fmt(Math.round(n), 0) : fmt(n, n >= 100 ? 2 : 4));

async function loadRate(from, to, deps) {
  return cached(`fx:${from}:${to}`, 3600, async () => {
    const data = await fetchData('frankfurter', `${API}?base=${from}&quotes=${to}`, deps);
    const row = Array.isArray(data) ? data.find((r) => r && r.quote === to) : null;
    if (!row || !isNum(row.rate) || row.rate <= 0 || !/^\d{4}-\d\d-\d\d$/.test(String(row.date))) throw new ProviderError('frankfurter', 'unexpected payload');
    return { rate: row.rate, date: row.date, fetchedAt: Date.now() };
  }, deps);
}

/** "100 USD ≈ 2.600.000 VND" with the reference-rate notice. */
async function currencyAnswer({ amount = 1, from = 'USD', to = 'VND' } = {}, deps = {}) {
  if (!isNum(amount) || amount < 0 || amount > 1e15) return 'Số tiền này mình chưa tính được, bạn ghi lại giúp mình nha.';
  if (from === to) return `${money(amount, from)} ${from} thì bằng chính nó thôi 😄`;
  let r;
  try { r = await loadRate(from, to, deps); } catch (err) {
    const unsupported = err && /HTTP (404|422)/.test(String(err.reason));
    return unsupported
      ? `Mình chưa hỗ trợ đổi ${from} sang ${to}. Bạn thử các đồng phổ biến như USD, EUR, JPY, KRW, GBP, CNY nha.`
      : 'Mình chưa lấy được tỷ giá lúc này (Frankfurter đang bận), bạn thử lại sau ít phút nha 🙏';
  }
  const [d, m, y] = [r.date.slice(8), r.date.slice(5, 7), r.date.slice(0, 4)];
  return [
    `💱 ${money(amount, from)} ${from} ≈ ${money(amount * r.rate, to)} ${to}`,
    `📈 Tỷ giá tham chiếu: 1 ${from} = ${money(r.rate, to)} ${to}`,
    `📅 Tỷ giá ngày ${d}/${m}/${y} · lấy lúc ${vnNow(r.fetchedAt).label} (giờ VN)`,
    'ℹ️ Nguồn: Frankfurter (tỷ giá tham chiếu, không phải giá mua/bán của ngân hàng). Muốn đổi tiền thật nên xem tỷ giá ngân hàng nha.',
  ].join('\n');
}

module.exports = { currencyAnswer, currencyCode, ALIASES, NAMES };
