const test = require('node:test');
const assert = require('node:assert');
const { num, perDay, daysLeft, dateAfter, cuts } = require('../static/js/sapa-math.js');
const food = { name: 'Food', price: 1000, times: 7 };
const taxi = { name: 'Taxi', price: 700, times: 5 };

test('weekly habits become a daily cost', () => assert.equal(perDay([food, taxi]), 1500));
test('counts only whole days the money covers', () => {
  assert.equal(daysLeft(10000, [food]), 10);
  assert.equal(daysLeft(10999, [food]), 10);
  assert.equal(daysLeft(999, [food]), 0);
  assert.equal(daysLeft(0, [food]), 0);
});
test('no spending means the money never runs out', () => assert.equal(daysLeft(5000, []), Infinity));
test('dates roll over months and years', () => {
  assert.equal(dateAfter(new Date(2026, 11, 26), 26).toDateString(), 'Thu Jan 21 2027');
  assert.equal(dateAfter(new Date(2028, 1, 28), 1).toDateString(), 'Tue Feb 29 2028');
});
test('cuts are real gains, best first', () => {
  const list = cuts(30000, [food, taxi]);
  assert.equal(list[0].index, 0);
  assert.ok(list.every((c, i) => c.gain > 0 && (!i || list[i - 1].gain >= c.gain)));
  const after = [{ ...food, times: food.times - list[0].less }, taxi];
  assert.equal(daysLeft(30000, after) - daysLeft(30000, [food, taxi]), list[0].gain);
});
test('bad input is made safe', () => { assert.equal(num('abc', 10), 0); assert.equal(num(-5, 10), 0); assert.equal(num(99, 10), 10); });
