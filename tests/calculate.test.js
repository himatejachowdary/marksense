import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, readNumber } from '../client/src/calculate.js';

test('the calculator knows the order of operations, and never runs text as code', () => {
  for (const [text, want] of [
    ['2+3×4', 14],
    ['(2+3)*4', 20],
    ['2^3', 8],
    ['√16+1', 5],
    ['7÷2', 3.5],
    ['-3+5', 2],
    ['0.1+0.2', 0.3],
  ])
    assert.ok(Math.abs(calculate(text) - want) < 1e-9, `${text} is ${calculate(text)}`);
  for (const bad of ['', '2+', '1÷0', '(2', 'alert(1)', 'process.exit()', '2..3']) {
    let got;
    try {
      got = calculate(bad);
    } catch {
      got = null;
    }
    assert.ok(got === null || got === undefined || Number.isNaN(got), `${bad} gave ${got}`);
  }
});
test('a typed number is read the way people write it, or not at all', () => {
  assert.equal(readNumber('3.5'), 3.5);
  assert.equal(readNumber(' -2 '), -2);
  assert.equal(readNumber(''), null);
  for (const bad of ['abc', '1/0', '5 apples']) assert.equal(readNumber(bad), undefined, bad);
});
