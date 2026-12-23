const assert = require('node:assert/strict');
const test = require('node:test');
const { areHeadersSent } = require('../dist/cjs/response.js');

test('prefers the boolean headersSent value', () => {
    assert.equal(areHeadersSent({ headersSent: true }), true);
    assert.equal(areHeadersSent({ headersSent: false, _header: 'HTTP/1.1 200 OK' }), false);
});

test('falls back to the legacy _header value', () => {
    assert.equal(areHeadersSent({ _header: 'HTTP/1.1 200 OK' }), true);
    assert.equal(areHeadersSent({ _header: '' }), false);
    assert.equal(areHeadersSent({ }), false);
});
