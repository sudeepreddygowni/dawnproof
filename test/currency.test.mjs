import assert from 'node:assert/strict';
import { toCents } from '../src/currency.ts';

assert.equal(toCents(3), 300, 'three dollars must be 300 cents');
assert.equal(toCents(0), 0);
assert.equal(toCents(-2), -200);
console.log('Three currency assertions passed');
