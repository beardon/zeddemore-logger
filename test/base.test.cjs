const assert = require('node:assert/strict');
const test = require('node:test');
const ZeddemoreBase = require('../dist/cjs/ZeddemoreBase.js').default;
const ZeddemoreLogger = require('../dist/cjs/ZeddemoreLogger.js').default;

test('base options and metadata produce the expected prefix', () => {
    const base = new ZeddemoreBase({
        colorize: false,
        defaultLabel: 'Service',
        customCallerSettings: [ { caller: 'alice', logPrefix: 'user:' } ],
        logLevel: 2,
    });
    const prefix = base._buildLogMessagePrefix('info', {
        caller: 'alice',
        id: 'abcdefgh-1234',
        ip: '192.0.2.1',
        prefix: 'api',
        timestamp: 'now',
    });
    assert.match(prefix, /^now \[Service\] info: /);
    assert.ok(prefix.endsWith('abcdefgh <user:alice@192.0.2.1> [api]'));
    assert.equal(base.logLevel, 'info');
    assert.doesNotThrow(() => base._buildLogMessagePrefix('info', { timestamp: 'now' }, true));
});

test('default user lookup preserves priority', () => {
    const base = new ZeddemoreBase();
    const req = { locals: { user: { username: 'request-locals' } }, user: { username: 'request' } };
    const res = { locals: { user: { username: 'response' } } };
    assert.equal(base.userGetFn(req, res), res.locals.user);
    assert.equal(base.userGetFn(req, { }), req.locals.user);
    assert.equal(base.userGetFn({ user: req.user }, { }), req.user);
    assert.equal(base.userGetFn({ }, { }), null);
});

test('custom user lookup accepts callbacks regardless of declared arity', () => {
    const req = { user: { username: 'request' } };
    const res = { locals: { user: { username: 'response' } } };
    let received;
    const callbacks = [
        [ () => ({ username: 'constant' }), 'constant' ],
        [ (request) => request.user, 'request' ],
        [ (_request, response = {}) => response.locals.user, 'response' ],
        [ (...args) => { received = args; return args[ 1 ].locals.user; }, 'response' ],
    ];
    for (const [ callback, expected ] of callbacks) {
        const base = new ZeddemoreBase({ userGetFn: callback });
        assert.equal(base.userGetFn, callback);
        assert.equal(base.values.userGetFn(req, res).username, expected);
    }
    assert.deepEqual(received, [ req, res ]);

    const base = new ZeddemoreBase();
    base.userGetFn = (request) => request.user;
    assert.equal(base.userGetFn(req, res), req.user);
    base.userGetFn = null;
    assert.equal(base.userGetFn(req, res), req.user);
});

test('user middleware uses single-argument user lookup callbacks', () => {
    const logger = new ZeddemoreLogger({ userGetFn: (req) => req.user });
    const req = { requestId: 'request-id', user: { username: 'custom' }, socket: { remoteAddress: '192.0.2.1' } };
    const res = { locals: { user: { username: 'default' } } };
    let captured;
    logger.createUserLogger = (...args) => { captured = args; return {}; };
    let nextCalls = 0;
    logger.userLoggerMiddleware(req, res, () => { nextCalls++; });
    assert.equal(captured[ 1 ], 'custom');
    assert.equal(captured[ 3 ], '192.0.2.1');
    assert.equal(nextCalls, 1);
});

test('negative numeric string user levels use the default logger level', () => {
    const logger = new ZeddemoreLogger({ userGetFn: (_req, _res) => ({ username: 'alice', ipAddress: '192.0.2.1', logLevel: '-1' }) });
    let captured;
    logger.createUserLogger = (...args) => { captured = args; return { }; };
    logger.userLoggerMiddleware({ requestId: 'request-id' }, { locals: { } }, () => { });
    assert.equal(captured[ 2 ], logger.logLevel);
});
