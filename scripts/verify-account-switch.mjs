import assert from 'node:assert/strict';
import { canUseBook } from '../src/lib/bookAccess.js';

assert.equal(canUseBook({ role: 'owner', permissions: ['book:read', 'book:write'] }), true);
assert.equal(canUseBook({ role: 'manager', permissions: ['book:read'] }), true);
assert.equal(canUseBook({ role: 'staff', permissions: ['order:read'] }), false, 'staff never get the offline book');
assert.equal(canUseBook({ role: 'staff' }), false, 'older session shape: decided by role');
assert.equal(canUseBook({ role: 'owner' }), true);
assert.equal(canUseBook(undefined), false, 'no membership, no book');
console.log('✓ Account switch: the offline book opens only for members who may read it.');
