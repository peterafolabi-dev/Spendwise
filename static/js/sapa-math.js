/* The money maths behind "When will sapa catch you?". No DOM, so it can be tested on its own. */
(function (root) {
  const DAY = 86400000;
  const num = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));

  /** What the weekly habits cost per day, in naira. */
  const perDay = (habits) => habits.reduce((t, h) => t + h.price * h.times, 0) / 7;

  /** Whole days the money lasts. Infinity when nothing is being spent. */
  function daysLeft(money, habits) {
    const daily = perDay(habits);
    if (money <= 0) return 0;
    return daily > 0 ? Math.floor(money / daily + 1e-9) : Infinity;
  }

  /** Calendar date that many days after `from`, safe across clock changes. */
  function dateAfter(from, days) {
    return new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  }

  /** One small cut per habit, with the extra days each one buys. Best first. */
  function cuts(money, habits) {
    const now = daysLeft(money, habits);
    if (!Number.isFinite(now)) return [];
    return habits.map((h, i) => {
      if (!h.times || !h.price) return null;
      const less = Math.min(h.times, h.times > 4 ? 2 : 1);
      const next = habits.map((x, j) => (j === i ? { ...x, times: x.times - less } : x));
      return { index: i, less, gain: daysLeft(money, next) - now };
    }).filter((c) => c && c.gain > 0).sort((a, b) => b.gain - a.gain);
  }

  const api = { DAY, num, perDay, daysLeft, dateAfter, cuts };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SapaMath = api;
})(typeof self !== 'undefined' ? self : this);
