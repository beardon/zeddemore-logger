const assert = require('node:assert/strict');
const test = require('node:test');
const { extractToken, getRequestResponseTime, parseRequest } = require('../dist/cjs/request.js');

test('request IP parsing uses the framework address or socket, not client input', () => {
    const req = {
        body: { ipAddress: ' 192.0.2.1, 192.0.2.2 ' },
        header: () => undefined,
        get: (name) => {
            if (name === 'X-Forwarded-For') throw new Error('unexpected forwarded-for lookup');
            return undefined;
        },
        socket: { remoteAddress: '192.0.2.3' },
    };
    assert.equal(parseRequest(req).ipAddress, '192.0.2.3');

    req.ip = '198.51.100.7';
    assert.equal(parseRequest(req).ipAddress, '198.51.100.7');
    req.ip = '::1';
    assert.equal(parseRequest(req).ipAddress, 'localhost');

    req.ip = ' ';
    assert.equal(parseRequest(req).ipAddress, '192.0.2.3');
    req.socket.remoteAddress = undefined;
    assert.equal(parseRequest(req).ipAddress, null);
    delete req.socket;
    assert.equal(parseRequest(req).ipAddress, null);
});

test('query token and missing timing retain their existing values', () => {
    const token = [ 'one', 'two' ];
    assert.equal(extractToken({ header: () => undefined, query: { token } }), token);
    assert.equal(getRequestResponseTime({ }, { }), null);
    assert.deepEqual(parseRequest(null), { });
});
