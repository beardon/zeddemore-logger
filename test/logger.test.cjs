const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, rmdirSync } = require('node:fs');
const http = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');
const { Writable } = require('node:stream');
const test = require('node:test');
const { stripVTControlCharacters } = require('node:util');
const axios = require('axios');
const { AxiosHeaders } = axios;
const chalk = require('chalk').default;
const morgan = require('morgan');
const { DataTypes, Sequelize } = require('sequelize');
const winston = require('winston');
const ZeddemoreLogger = require('../dist/cjs/ZeddemoreLogger.js').default;
const ZeddemoreLoggerController = require('../dist/cjs/ZeddemoreLoggerController.js').default;

async function request(server, path, headers = {}, method = 'GET') {
    await new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: server.address().port, path, headers, method }, (res) => {
            res.resume();
            res.on('end', resolve);
        });
        req.on('error', reject);
        req.end();
    });
}

test('request middleware forwards request ID and address to the logger', () => {
    const logger = new ZeddemoreLogger();
    const assigned = {};
    let captured;
    logger.createRequestLogger = (id, ip) => { captured = { id, ip }; return assigned; };
    const req = { body: {}, get: () => undefined, header: () => undefined, socket: { remoteAddress: '192.0.2.1' } };
    const res = { locals: {}, header: (name, value) => { res.requestId = value; } };
    let nextCalled = false;
    logger.requestLoggerMiddleware(req, res, () => { nextCalled = true; });
    assert.equal(captured.id, req.requestId);
    assert.equal(captured.id, res.requestId);
    assert.match(captured.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(captured.ip, '192.0.2.1');
    assert.equal(res.locals.user.logger, assigned);
    assert.equal(nextCalled, true);
});

test('request logger placeholders do not hide authenticated users', () => {
    const logger = new ZeddemoreLogger();
    logger.createRequestLogger = () => ({});
    let captured;
    logger.createUserLogger = (...args) => { captured = args; return {}; };
    const request = () => ({
        body: {},
        get: () => undefined,
        header: () => undefined,
        socket: { remoteAddress: '192.0.2.1' },
    });
    const response = () => ({ locals: {}, header: () => {} });

    const req = request();
    const res = response();
    logger.requestLoggerMiddleware(req, res, () => {});
    const placeholder = res.locals.user;
    assert.equal(logger.userGetFn(req, res), placeholder);
    req.user = { id: 42, username: 'alice' };
    const lookup = logger.userGetFn;
    assert.equal(lookup(req, res), req.user);
    logger.userLoggerMiddleware(req, res, () => {});
    assert.equal(captured[ 1 ], 'alice');
    assert.equal(res.locals.user, placeholder);
    assert.equal(logger.userGetFn(req, res), req.user);

    req.locals = { user: { username: 'request-locals' } };
    assert.equal(logger.userGetFn(req, res), req.locals.user);
    req.locals.user = placeholder;
    assert.equal(logger.userGetFn(req, res), req.user);
    placeholder.username = 'response-user';
    assert.equal(logger.userGetFn(req, res), placeholder);

    const before = request();
    before.user = { username: 'authenticated-before' };
    const beforeRes = response();
    logger.requestLoggerMiddleware(before, beforeRes, () => {});
    assert.equal(logger.userGetFn(before, beforeRes), before.user);

    const explicit = request();
    explicit.user = { username: 'request-user' };
    const explicitUser = { username: 'explicit-response' };
    const explicitRes = { locals: { user: explicitUser }, header: () => {} };
    logger.requestLoggerMiddleware(explicit, explicitRes, () => {});
    assert.equal(logger.userGetFn(explicit, explicitRes), explicitUser);
});

test('request and user loggers use the request IP rather than client-supplied values', () => {
    const logger = new ZeddemoreLogger();
    const captured = [];
    logger.createRequestLogger = (id, ip) => { captured.push(ip); return {}; };
    logger.createUserLogger = (id, username, level, ip) => { captured.push(ip); return {}; };
    const req = {
        body: { ipAddress: '203.0.113.1' },
        get: () => '203.0.113.2',
        header: () => undefined,
        ip: '198.51.100.7',
        socket: { remoteAddress: '192.0.2.3' },
    };
    const res = { locals: { user: { username: 'alice', ipAddress: '203.0.113.3' } }, header: () => {} };
    logger.requestLoggerMiddleware(req, res, () => {});
    logger.userLoggerMiddleware(req, res, () => {});
    assert.deepEqual(captured, [ '198.51.100.7', '198.51.100.7' ]);

    delete req.ip;
    logger.userLoggerMiddleware(req, res, () => {});
    assert.equal(captured[ 2 ], '192.0.2.3');
});

test('logger values report configured API routes independently of route logging', () => {
    const routes = [ { path: '/users', regexp: /^\/users$/ } ];
    const logger = new ZeddemoreLogger({ apiRoutes: routes, doConsoleLog: false });
    assert.equal(logger.values.apiRoutes, routes);
    assert.equal(logger.values.routeSequelizeLogging, false);

    logger.routeSequelizeLogging = true;
    assert.equal(logger.values.apiRoutes, routes);
    assert.equal(logger.values.routeSequelizeLogging, true);

    const replacement = [ { path: '/health', regexp: '^/health$' } ];
    logger.apiRoutes = replacement;
    assert.equal(logger.values.apiRoutes, replacement);
    assert.deepEqual(new ZeddemoreLogger({ doConsoleLog: false }).values.apiRoutes, []);
});

test('lazy shared logger uses constructor creation options', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(stripVTControlCharacters(chunk.toString()));
            callback();
        },
    });
    let formatCalls = 0;
    const logger = new ZeddemoreLogger({
        colorize: false,
        doConsoleLog: false,
        level: 'debug',
        label: 'configured',
        id: 'abcdefgh-1234',
        ip: '192.0.2.1',
        user: 'alice',
        formats: () => {
            formatCalls++;
            return winston.format((info) => { info.message = `custom:${ info.message }`; return info; })();
        },
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    assert.equal(formatCalls, 0);
    logger.log('debug')('message');
    const shared = logger.logger;
    assert.equal(formatCalls, 1);
    assert.equal(logger.values.logger, shared);
    assert.equal(shared.logger.level, 'debug');
    assert.equal(messages.length, 1);
    assert.match(messages[ 0 ], /\[configured\] debug: .*abcdefgh.*<alice@192\.0\.2\.1> custom:message/);
});

test('lazy logger honors legacy transports and explicit empty transport lists', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const logger = new ZeddemoreLogger({
        colorize: false,
        doConsoleLog: false,
        transports: undefined,
        winstonTransports: [ new winston.transports.Stream({ stream }) ],
    });
    logger.logger.info('legacy transport');
    assert.match(messages[ 0 ], /legacy transport/);

    const defaultTransport = new ZeddemoreLogger({ transports: undefined, level: 0 }).logger.logger;
    assert.equal(defaultTransport.level, 'error');
    assert.equal(defaultTransport.transports.length, 1);
    assert.equal(defaultTransport.transports[ 0 ].level, 'error');
    const empty = new ZeddemoreLogger({ transports: [] }).logger.logger;
    assert.equal(empty.transports.length, 0);
});

test('a supplied shared controller is reused until explicitly replaced', () => {
    const supplied = new ZeddemoreLoggerController({ logger: winston.createLogger({ silent: true }) });
    const logger = new ZeddemoreLogger({
        doConsoleLog: false,
        logger: supplied,
        formats: () => { throw new Error('must not create a logger'); },
    });
    assert.equal(logger.logger, supplied);
    assert.equal(logger.values.logger, supplied);
    const replacement = logger.createLogger({ level: 'warn', transports: [] });
    assert.notEqual(replacement, supplied);
    assert.equal(logger.logger, replacement);
    assert.equal(replacement.logger.level, 'warn');
});

test('request and user loggers do not replace or mix the shared context', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const transport = () => new winston.transports.Stream({ stream });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false });
    const shared = logger.createLogger({ transports: [ transport() ] });
    const first = logger.createRequestLogger('aaaaaaaa-1111');
    const second = logger.createRequestLogger('bbbbbbbb-2222');
    const user = logger.createUserLogger('cccccccc-3333', 'alice', 'info');
    first.logger.add(transport());
    second.logger.add(transport());
    user.logger.add(transport());

    assert.equal(logger.logger, shared);
    first.info('first request');
    second.info('second request');
    user.info('user request');
    logger.log('info')('shared message');
    assert.equal(messages.length, 4);
    assert.match(messages[ 0 ], /aaaaaaaa.*first request/);
    assert.doesNotMatch(messages[ 0 ], /bbbbbbbb|cccccccc/);
    assert.match(messages[ 1 ], /bbbbbbbb.*second request/);
    assert.doesNotMatch(messages[ 1 ], /aaaaaaaa|cccccccc/);
    assert.match(messages[ 2 ], /cccccccc.*user request/);
    assert.doesNotMatch(messages[ 2 ], /aaaaaaaa|bbbbbbbb/);
    assert.match(messages[ 3 ], /shared message/);
    assert.doesNotMatch(messages[ 3 ], /aaaaaaaa|bbbbbbbb|cccccccc/);

    const replacement = logger.createLoggerController();
    assert.equal(logger.logger, replacement);
    const lazyLogger = new ZeddemoreLogger({ doConsoleLog: false });
    const isolated = lazyLogger.createRequestLogger('dddddddd-4444');
    assert.notEqual(lazyLogger.logger, isolated);
});

test('user levels control Winston and built-in transport filtering', () => {
    const messages = [];
    const consoleMessages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, logLevel: 'warn' });
    const debug = logger.createUserLogger('aaaaaaaa', 'alice', 'debug');
    const error = logger.createUserLogger('bbbbbbbb', 'bob', 0);
    const fallback = logger.createUserLogger('cccccccc', 'carol');

    for (const [ controller, level ] of [ [ debug, 'debug' ], [ error, 'error' ], [ fallback, 'warn' ] ]) {
        assert.equal(controller.logger.level, level);
        assert.equal(controller.logger.transports[ 0 ].level, level);
        controller.logger.transports[ 0 ].log = (info, callback) => {
            consoleMessages.push(info.message);
            callback();
        };
        controller.logger.add(new winston.transports.Stream({ stream }));
    }

    debug.debug('debug-visible');
    debug.silly('debug-hidden');
    error.error('error-visible');
    error.warn('error-hidden');
    fallback.warn('fallback-visible');
    fallback.info('fallback-hidden');
    for (const output of [ messages.join(''), consoleMessages.join('') ]) {
        assert.match(output, /debug-visible/);
        assert.match(output, /error-visible/);
        assert.match(output, /fallback-visible/);
        assert.doesNotMatch(output, /debug-hidden|error-hidden|fallback-hidden/);
    }
});

test('user middleware applies configured defaults and forced levels', () => {
    for (const [ forceLogLevel, userLevel, expected ] of [
        [ false, undefined, 'debug' ],
        [ false, 0, 'error' ],
        [ false, -1, 'warn' ],
        [ true, 'debug', 'warn' ],
    ]) {
        const logger = new ZeddemoreLogger({ logLevel: 'warn', userLogLevel: 'debug', forceLogLevel });
        const res = { locals: { user: { username: 'alice', ipAddress: '192.0.2.1', logLevel: userLevel } } };
        let nextCalled = false;
        logger.userLoggerMiddleware({ requestId: 'request-id' }, res, () => { nextCalled = true; });
        const winstonLogger = res.locals.user.logger.logger;
        assert.equal(nextCalled, true);
        assert.equal(winstonLogger.level, expected);
        assert.equal(winstonLogger.transports[ 0 ].level, expected);
    }
});

test('explicit custom transport levels retain Winston precedence', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ doConsoleLog: false }).createLogger({
        level: 'debug',
        transports: [ new winston.transports.Stream({ stream, level: 'error' }) ],
    });
    logger.debug('hidden');
    logger.error('visible');
    assert.equal(messages.length, 1);
    assert.match(messages[ 0 ], /visible/);
});

test('changing logLevel updates the shared logger and its built-in transport only', () => {
    const builtinMessages = [];
    const customMessages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            customMessages.push(chunk.toString());
            callback();
        },
    });
    const custom = new winston.transports.Stream({ stream, level: 'error' });
    const logger = new ZeddemoreLogger({ colorize: false, logLevel: 'warn', winstonTransports: [ custom ] });
    const shared = logger.logger;
    const builtin = shared.logger.transports.find((transport) => transport !== custom);
    builtin.log = (info, callback) => {
        builtinMessages.push(info.message);
        callback();
    };
    const user = logger.createUserLogger('request', 'alice', 'debug');
    const request = logger.createRequestLogger('request');

    shared.info('initially hidden');
    logger.logLevel = 'debug';
    shared.debug('now visible');
    shared.error('custom visible');
    assert.equal(shared.logger.level, 'debug');
    assert.equal(builtin.level, 'debug');
    assert.equal(custom.level, 'error');
    assert.deepEqual(builtinMessages, [ 'now visible', 'custom visible' ]);
    assert.equal(customMessages.length, 1);
    assert.match(customMessages[ 0 ], /custom visible/);
    assert.equal(user.logger.level, 'debug');
    assert.equal(user.logger.transports[ 0 ].level, 'debug');
    assert.equal(request.logger.level, 'warn');
    assert.equal(request.logger.transports[ 0 ].level, 'warn');

    logger.logLevel = 0;
    shared.warn('now hidden');
    shared.error('still visible');
    assert.equal(shared.logger.level, 'error');
    assert.equal(builtin.level, 'error');
    assert.deepEqual(builtinMessages, [ 'now visible', 'custom visible', 'still visible' ]);
    logger.logLevel = 'invalid';
    assert.equal(logger.logLevel, 'error');
    assert.equal(shared.logger.level, 'error');
});

test('changing logLevel preserves lazy creation and works with supplied controllers', () => {
    let formatCalls = 0;
    const lazy = new ZeddemoreLogger({
        doConsoleLog: false,
        formats: () => { formatCalls++; return winston.format.json(); },
    });
    lazy.logLevel = 'debug';
    assert.equal(formatCalls, 0);
    assert.equal(lazy.logger.logger.level, 'debug');
    assert.equal(formatCalls, 1);

    const explicit = new ZeddemoreLogger({ doConsoleLog: false, level: 'warn' });
    explicit.logLevel = 'debug';
    assert.equal(explicit.logger.logger.level, 'warn');

    const supplied = new ZeddemoreLoggerController({ logger: winston.createLogger({ transports: [] }) });
    const logger = new ZeddemoreLogger({ logger: supplied });
    logger.logLevel = 'error';
    assert.equal(supplied.logger.level, 'error');
    const unconfigured = new ZeddemoreLogger({ logger: new ZeddemoreLoggerController() });
    unconfigured.logLevel = 'debug';
    assert.equal(unconfigured.logLevel, 'debug');
});

test('numeric log level zero selects error and preserves default fallback', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false, logLevel: 'warn' });
    const controller = logger.createLogger({
        transports: [ new winston.transports.Stream({ stream, level: 'error' }) ],
    });

    assert.equal(logger.log(0), controller.error);
    assert.equal(logger.log('error'), controller.error);
    assert.equal(logger.log(1), controller.warn);
    assert.equal(logger.log(''), controller.warn);
    assert.equal(logger.log(undefined), controller.warn);
    assert.equal(logger.log(null), controller.warn);
    logger.log(0)('numeric error');
    logger.log(1)('filtered warning');
    logger.logServerStartup({ showInfo: false, showListening: false, showPackages: false }, 0);

    assert.equal(messages.length, 2);
    assert.match(stripVTControlCharacters(messages[ 0 ]), /error: numeric error/);
    assert.match(stripVTControlCharacters(messages[ 1 ]), /error: 0 routes/);
});

test('default Winston level colors follow the logger colorize setting', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false });
    const controller = logger.createLogger({ transports: [ new winston.transports.Stream({ stream }) ] });
    controller.info('plain info');
    controller.error('plain error');
    assert.match(messages[ 0 ], /info: plain info/);
    assert.match(messages[ 1 ], /error: plain error/);
    assert.equal(messages[ 0 ], stripVTControlCharacters(messages[ 0 ]));
    assert.equal(messages[ 1 ], stripVTControlCharacters(messages[ 1 ]));

    logger.colorize = true;
    controller.info('colored info');
    assert.notEqual(messages[ 2 ], stripVTControlCharacters(messages[ 2 ]));
    assert.match(stripVTControlCharacters(messages[ 2 ]), /info: colored info/);

    logger.colorize = false;
    controller.warn('plain again');
    assert.equal(messages[ 3 ], stripVTControlCharacters(messages[ 3 ]));
    assert.match(messages[ 3 ], /warn: plain again/);

    const explicit = logger.createLogger({
        formats: 'colorize',
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    explicit.info('explicit color');
    assert.notEqual(messages[ 4 ], stripVTControlCharacters(messages[ 4 ]));

    controller.info('\x1b[31muser color\x1b[39m');
    assert.ok(messages[ 5 ].includes('\x1b[31muser color\x1b[39m'));
});

test('formats non-string messages without losing existing string formatting', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false }).createLogger({
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    const circular = { name: 'cycle' };
    circular.self = circular;
    const values = [
        [ 42, '42' ],
        [ 0, '0' ],
        [ false, 'false' ],
        [ null, 'null' ],
        [ undefined, 'undefined' ],
        [ 123n, '123' ],
        [ Symbol('example'), 'Symbol(example)' ],
        [ { z: 1, a: 2 }, '{"z":1,"a":2}' ],
        [ { amount: 9007199254740993n }, '{"amount":"9007199254740993"}' ],
        [ { value: Object(42) }, '{"value":42}' ],
        [ circular, '{"name":"cycle","self":"[Circular]"}' ],
        [ [ 'first', Symbol('second') ], '"first\\nSymbol(second)"' ],
    ];
    for (const [ value ] of values) logger.info(value);
    assert.equal(messages.length, values.length);
    for (const [ index, [ , expected ] ] of values.entries()) {
        assert.ok(messages[ index ].trimEnd().endsWith(expected), messages[ index ]);
    }

    const noJson = Object.create(null);
    noJson.toJSON = () => undefined;
    logger.info(noJson);
    assert.match(messages[ values.length ], /toJSON/);

    logger.info('first\n  second');
    logger.error('first\n  second');
    logger.info('first\n  second', { raw: true });
    assert.ok(messages[ values.length + 1 ].trimEnd().endsWith('first second'));
    assert.ok(messages[ values.length + 2 ].trimEnd().endsWith('first\n  second'));
    assert.ok(messages[ values.length + 3 ].trimEnd().endsWith('first\n  second'));
});

test('preserves error messages and stack traces without dumping error properties', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(stripVTControlCharacters(chunk.toString()));
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false }).createLogger({
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    function failure() {
        const error = new TypeError('database unavailable');
        error.stack = 'TypeError: database unavailable\n    at database.js:42';
        error.secret = 'must-not-log';
        return error;
    }

    logger.error(failure());
    logger.error('operation failed', failure());
    logger.error('operation failed', { err: failure() });
    logger.error('operation failed', { error: failure() });
    logger.log({ level: 'error', message: 'operation failed', err: failure() });
    logger.error('operation failed', { metadata: { err: failure() } });
    logger.warn('retrying', { err: failure() });
    logger.log({ level: 'warn', message: failure() });
    logger.error('operation failed', { err: failure(), stack: failure().stack });

    assert.equal(messages.length, 9);
    for (const message of messages) {
        assert.ok(message.includes('TypeError: database unavailable\n    at database.js:42'), message);
        assert.equal(message.split('    at database.js:42').length - 1, 1);
        assert.doesNotMatch(message, /must-not-log/);
    }
    assert.match(messages[ 0 ], /error: TypeError: database unavailable/);
    assert.match(messages[ 1 ], /operation failed database unavailable/);
    assert.match(messages[ 6 ], /warn: retrying/);
    assert.match(messages[ 7 ], /warn: TypeError: database unavailable/);
});

test('error metadata falls back to messages when stacks are unavailable', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(stripVTControlCharacters(chunk.toString()));
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false }).createLogger({
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    const error = new Error('without stack');
    error.stack = undefined;
    logger.error(error);
    logger.error('context', { err: error });
    logger.error('context', { error: { name: 'RemoteError', message: 'remote failure', secret: 'must-not-log' } });
    logger.error('context', { err: 'plain failure' });
    logger.error('unchanged', { other: 'not logged' });

    assert.match(messages[ 0 ], /error: Error: without stack/);
    assert.match(messages[ 1 ], /context\nError: without stack/);
    assert.match(messages[ 2 ], /context\nRemoteError: remote failure/);
    assert.match(messages[ 3 ], /context\nplain failure/);
    assert.match(messages[ 4 ], /unchanged/);
    assert.doesNotMatch(messages.join(''), /must-not-log|not logged/);
});

test('custom Winston format instances and factories run before defaults in order', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const instance = winston.format((info) => {
        info.message = `instance:${ info.message }`;
        return info;
    })();
    let factoryCalls = 0;
    const factory = () => {
        factoryCalls++;
        return winston.format((info) => {
            info.message = `factory:${ info.message }`;
            return info;
        })();
    };
    const callable = Object.assign(() => { throw new Error('must not call format instance'); }, {
        transform(info) {
            info.message = `callable:${ info.message }`;
            return info;
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false }).createLogger({
        formats: [ instance, factory, callable, 'timestamp' ],
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    logger.info('first');
    logger.info('second');
    assert.equal(factoryCalls, 1);
    assert.equal(messages.length, 2);
    assert.match(messages[ 0 ], /callable:factory:instance:first/);
    assert.match(messages[ 1 ], /callable:factory:instance:second/);
});

test('invalid format factories and instances fail explicitly', () => {
    const logger = new ZeddemoreLogger({ doConsoleLog: false });
    assert.throws(() => logger.createLogger({ formats: () => null }), /format factory must return a format/);
    assert.throws(() => logger.createLogger({ formats: { transform: 'invalid' } }), /format must have a transform/);
    const failure = new Error('format creation failed');
    assert.throws(() => logger.createLogger({ formats: () => { throw failure; } }), (error) => error === failure);
});

test('startup logging respects selected options', () => {
    const logger = new ZeddemoreLogger();
    const messages = [];
    logger.log = (level) => (message) => messages.push({ level, message });
    logger.logServerStartup({
        categories: [ 'users' ],
        routes: [ '/users' ],
        showInfo: false,
        showListening: false,
        showPackages: false,
    }, 'debug');
    assert.equal(messages.length, 1);
    assert.equal(messages[ 0 ].level, 'debug');
    assert.match(messages[ 0 ].message, /1 route/);
    assert.match(messages[ 0 ].message, /users/);
});

test('startup logging includes single-digit PM2 instances except zero', (t) => {
    const original = process.env.NODE_APP_INSTANCE;
    t.after(() => {
        if (original === undefined) delete process.env.NODE_APP_INSTANCE;
        else process.env.NODE_APP_INSTANCE = original;
    });
    const logger = new ZeddemoreLogger({ colorize: false });
    for (const [ value, expected ] of [
        [ undefined, null ],
        [ '', null ],
        [ '0', null ],
        [ '1', '1' ],
        [ '9', '9' ],
        [ '10', '10' ],
        [ '00', '00' ],
    ]) {
        if (value === undefined) delete process.env.NODE_APP_INSTANCE;
        else process.env.NODE_APP_INSTANCE = value;
        assert.equal(logger.serverInstance, expected);
    }

    const messages = [];
    logger.log = () => (message) => messages.push(stripVTControlCharacters(message));
    const options = { name: 'service', environment: 'test', family: 'IPv4', showInfo: false, showPackages: false, showRoutes: false };
    process.env.NODE_APP_INSTANCE = '1';
    logger.logServerStartup(options);
    process.env.NODE_APP_INSTANCE = '0';
    logger.logServerStartup(options);
    assert.match(messages[ 0 ], /\[service:test:1\]/);
    assert.match(messages[ 1 ], /\[service:test\]/);
});

test('startup logging respects colorize without removing user-supplied colors', (t) => {
    const previousColorLevel = chalk.level;
    chalk.level = 1;
    t.after(() => { chalk.level = previousColorLevel; });
    const messages = [];
    const logger = new ZeddemoreLogger({ colorize: false, forceLogLevel: true });
    logger.log = () => (message) => messages.push(message);
    const options = {
        name: 'service',
        environment: 'test',
        address: '::1',
        port: 3000,
        url: 'http://example.test',
        packages: [
            { name: 'Node.js', version: '1.0' },
            { name: 'custom', version: '2.0', style: { format: 'ansi', fore: 31 } },
        ],
        routes: [ '/api' ],
        categories: [ 'api' ],
    };
    logger.logServerStartup(options);
    assert.equal(messages.length, 4);
    for (const message of messages) assert.equal(message, stripVTControlCharacters(message));
    assert.match(messages[ 0 ], /\[service:test\].*Node\.js.*::1:3000.*IPv4\/IPv6/);
    assert.match(messages[ 1 ], /custom@2\.0.*Node\.js@1\.0/);
    assert.match(messages[ 2 ], /1 route added.*api/);
    assert.match(messages[ 3 ], /Server is live with log level INFO \(forced\) at http:\/\/example\.test/);

    logger.colorize = true;
    logger.logServerStartup(options);
    for (let index = 0; index < 4; index++) {
        assert.notEqual(messages[ index + 4 ], stripVTControlCharacters(messages[ index + 4 ]));
        assert.equal(stripVTControlCharacters(messages[ index + 4 ]), messages[ index ]);
    }

    logger.colorize = false;
    logger.logServerStartup({
        showListening: false,
        showPackages: false,
        showRoutes: false,
        url: 'http://example.test/\x1b[31muser\x1b[39m',
    });
    assert.ok(messages[ 8 ].includes('\x1b[31muser\x1b[39m'));
});

test('external response logging forwards the formatted message and level', () => {
    let captured;
    const logger = { info: (message) => { captured = message; } };
    ZeddemoreLogger.writeAxiosResponseLog({
        status: 200,
        request: { method: 'GET', path: '/users' },
        data: { ok: true },
    }, { prefix: 'upstream', response: true, logLevel: 'info' }, { logger });
    assert.match(captured, /\[upstream\]/);
    assert.match(captured, /\/users/);
    assert.match(captured, /"ok":true/);
});

test('Axios responses without request details use available configuration', () => {
    const messages = [];
    const logger = {
        info: (message) => messages.push(stripVTControlCharacters(message)),
        error: (message) => messages.push(stripVTControlCharacters(message)),
    };
    const response = {
        status: 201,
        config: { method: 'post', url: '/configured?detail=1' },
        headers: { 'content-length': '12' },
        duration: 5,
        data: { secret: 'private-body' },
    };
    const logOptions = { prefix: 'upstream', logLevel: 'info' };
    ZeddemoreLogger.writeAxiosResponseLog(response, logOptions, { logger });
    ZeddemoreLogger.writeAxiosErrorLog({ response }, logOptions, { logger });
    for (const message of messages) {
        assert.match(message, /^\[upstream\] POST \/configured\?detail=1 201/);
        assert.match(message, /5\.00ms - 12\.00B/);
        assert.doesNotMatch(message, /private-body/);
    }

    ZeddemoreLogger.writeAxiosResponseLog({ ...response, request: { method: 'PUT', path: '/actual' } }, logOptions, { logger });
    assert.match(messages[ 2 ], /PUT \/actual 201/);
    ZeddemoreLogger.writeAxiosResponseLog({ ...response, request: {} }, logOptions, { logger });
    assert.match(messages[ 3 ], /POST \/configured\?detail=1 201/);
    ZeddemoreLogger.writeAxiosErrorLog({ response: { status: 503 }, config: { method: 'get', url: '/error-config' } }, {}, { logger });
    assert.match(messages[ 4 ], /^GET \/error-config 503/);
    ZeddemoreLogger.writeAxiosErrorLog({ response: { status: 500 }, request: { method: 'PATCH', path: '/error-request' } }, {}, { logger });
    assert.match(messages[ 5 ], /^PATCH \/error-request 500/);
    ZeddemoreLogger.writeAxiosErrorLog({ response: { status: 500, request: {} }, request: { method: 'PATCH', path: '/error-request' } }, {}, { logger });
    assert.match(messages[ 6 ], /^PATCH \/error-request 500/);
    ZeddemoreLogger.writeAxiosResponseLog({ status: 204 }, logOptions, { logger });
    ZeddemoreLogger.writeAxiosErrorLog({ response: { status: 500 } }, {}, { logger });
    assert.match(messages[ 7 ], /^\[upstream\] 204/);
    assert.match(messages[ 8 ], /^500/);
});

test('Axios-generated colors follow the controller and per-call setting', (t) => {
    const previousColorLevel = chalk.level;
    chalk.level = 1;
    t.after(() => { chalk.level = previousColorLevel; });
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const instance = new ZeddemoreLogger({ colorize: false, doConsoleLog: false });
    const controller = instance.createLogger({ transports: [ new winston.transports.Stream({ stream }) ] });
    const response = { status: 500, request: { method: 'GET', path: '/api' } };
    const error = { request: { method: 'GET', path: '/api' }, message: 'network failure' };
    function logAll(options = {}) {
        ZeddemoreLogger.writeAxiosResponseLog(response, { logLevel: 'info' }, { logger: controller, ...options });
        ZeddemoreLogger.writeAxiosErrorLog({ response }, {}, { logger: controller, ...options });
        ZeddemoreLogger.writeAxiosErrorLog(error, {}, { logger: controller, ...options });
    }

    logAll();
    for (const message of messages) {
        assert.equal(message, stripVTControlCharacters(message));
        assert.match(message, /GET \/api/);
    }
    instance.colorize = true;
    logAll();
    for (const message of messages.slice(3)) assert.notEqual(message, stripVTControlCharacters(message));
    instance.colorize = false;
    logAll({ colorize: true });
    for (const message of messages.slice(6)) assert.notEqual(message, stripVTControlCharacters(message));

    const raw = [];
    const logger = { colorize: true, info: (message) => raw.push(message), error: (message) => raw.push(message) };
    ZeddemoreLogger.writeAxiosResponseLog(response, { logLevel: 'info' }, { logger, colorize: false });
    ZeddemoreLogger.writeAxiosErrorLog({ response }, {}, { logger, colorize: false });
    ZeddemoreLogger.writeAxiosErrorLog(error, {}, { logger, colorize: false });
    for (const message of raw) assert.equal(message, stripVTControlCharacters(message));
    ZeddemoreLogger.writeAxiosResponseLog({ ...response, request: { method: 'GET', path: '/\x1b[31muser\x1b[39m' } }, { logLevel: 'info' }, { logger, colorize: false });
    assert.ok(raw[ 3 ].includes('\x1b[31muser\x1b[39m'));

    const manuallyConfigured = new ZeddemoreLoggerController({ colorize: false });
    assert.equal(manuallyConfigured.colorize, false);
});

test('Axios error logs omit response bodies unless explicitly requested', () => {
    let captured;
    const logger = { error: (message) => { captured = message; } };
    const response = {
        status: 401,
        request: { method: 'POST' },
        config: { url: '/auth' },
        headers: { 'content-length': '12' },
        data: { accessToken: 'sensitive-token' },
    };

    for (const logOptions of [ undefined, {}, { response: false }, { response: 'yes' } ]) {
        ZeddemoreLogger.writeAxiosErrorLog({ response }, logOptions, { logger });
        assert.doesNotMatch(captured, /accessToken|sensitive-token/);
        assert.match(captured, /POST.*\/auth.*401/);
        assert.match(captured, /- 12\.00B/);
    }

    ZeddemoreLogger.writeAxiosErrorLog({ response }, { response: true, prefix: 'upstream' }, { logger });
    assert.match(captured, /\[upstream\]/);
    assert.match(captured, /"accessToken":"sensitive-token"/);

    response.data = 'sensitive-string';
    ZeddemoreLogger.writeAxiosErrorLog({ response }, { response: true }, { logger });
    assert.match(captured, /"sensitive-string"/);

    response.data = {};
    response.data.self = response.data;
    assert.doesNotThrow(() => ZeddemoreLogger.writeAxiosErrorLog({ response }, undefined, { logger }));
});

test('Axios request and response bodies require literal true opt-ins', () => {
    const messages = [];
    const logger = { info: (message) => messages.push(message), error: (message) => messages.push(message) };
    for (const [ requestBody, responseBody ] of [
        [ 'request-secret', 'response-secret' ],
        [ { secret: 'request-secret' }, { secret: 'response-secret' } ],
    ]) {
        const response = { status: 200, request: { method: 'POST', path: '/api' }, data: responseBody };
        for (const value of [ undefined, null, false, 'false', 'true', 1, {}, new Boolean(true) ]) {
            const options = { logLevel: 'info', axios: { data: requestBody }, data: value, response: value };
            ZeddemoreLogger.writeAxiosResponseLog(response, options, { logger });
            ZeddemoreLogger.writeAxiosErrorLog({ response }, options, { logger });
            for (const message of messages.slice(-2)) assert.doesNotMatch(message, /request-secret|response-secret/);
        }
        ZeddemoreLogger.writeAxiosResponseLog(response, { logLevel: 'info', axios: { data: requestBody }, data: true, response: false }, { logger });
        assert.match(messages.at(-1), /request-secret/);
        assert.doesNotMatch(messages.at(-1), /response-secret/);
        ZeddemoreLogger.writeAxiosResponseLog(response, { logLevel: 'info', axios: { data: requestBody }, data: false, response: true }, { logger });
        assert.doesNotMatch(messages.at(-1), /request-secret/);
        assert.match(messages.at(-1), /response-secret/);
        messages.length = 0;
    }
});

test('Axios string bodies are included only when requested', () => {
    const messages = [];
    const logger = { info: (message) => messages.push(message), error: (message) => messages.push(message) };
    const response = { status: 200, request: { method: 'POST', path: '/api' }, data: 'response "secret"\nline' };
    const options = { logLevel: 'info', axios: { data: 'request "secret"\nline' } };

    ZeddemoreLogger.writeAxiosResponseLog(response, options, { logger });
    ZeddemoreLogger.writeAxiosErrorLog({ response }, {}, { logger });
    for (const message of messages) assert.doesNotMatch(message, /secret/);

    ZeddemoreLogger.writeAxiosResponseLog(response, { ...options, data: true }, { logger });
    assert.ok(messages[ 2 ].includes(JSON.stringify(options.axios.data)));
    assert.doesNotMatch(messages[ 2 ], /response/);
    ZeddemoreLogger.writeAxiosResponseLog(response, { ...options, response: true }, { logger });
    assert.ok(messages[ 3 ].includes(JSON.stringify(response.data)));
    assert.doesNotMatch(messages[ 3 ], /request/);
    ZeddemoreLogger.writeAxiosErrorLog({ response }, { response: true }, { logger });
    assert.ok(messages[ 4 ].includes(JSON.stringify(response.data)));

    response.data = '';
    ZeddemoreLogger.writeAxiosResponseLog(response, { ...options, axios: { data: '' }, data: true, response: true }, { logger });
    assert.equal((messages[ 5 ].match(/""/g) || []).length, 2);
    ZeddemoreLogger.writeAxiosErrorLog({ response }, { response: true }, { logger });
    assert.match(messages[ 6 ], /""/);
});

test('opt-in Axios body logging handles circular references and BigInts', () => {
    const requestData = { z: 'request-secret', amount: 9007199254740993n };
    requestData.self = requestData;
    const responseData = { z: 'response-secret', nested: { amount: 123n } };
    responseData.self = responseData;
    const response = {
        status: 500,
        request: { method: 'POST', path: '/api' },
        config: { url: '/api' },
        data: responseData,
    };
    const messages = [];
    const logger = { info: (message) => messages.push(message), error: (message) => messages.push(message) };
    const axiosOptions = { axios: { data: requestData }, logLevel: 'info' };

    ZeddemoreLogger.writeAxiosResponseLog(response, { ...axiosOptions, data: true, response: true }, { logger });
    assert.ok(messages[ 0 ].includes('{"z":"request-secret","amount":"9007199254740993","self":"[Circular]"}'));
    assert.ok(messages[ 0 ].includes('{"z":"response-secret","nested":{"amount":"123"},"self":"[Circular]"}'));

    ZeddemoreLogger.writeAxiosErrorLog({ response }, { response: true }, { logger });
    assert.ok(messages[ 1 ].includes('{"z":"response-secret","nested":{"amount":"123"},"self":"[Circular]"}'));

    ZeddemoreLogger.writeAxiosResponseLog(response, axiosOptions, { logger });
    ZeddemoreLogger.writeAxiosErrorLog({ response }, {}, { logger });
    for (const message of messages.slice(2)) assert.doesNotMatch(message, /request-secret|response-secret|\[Circular\]/);

    response.data = 123n;
    ZeddemoreLogger.writeAxiosErrorLog({ response }, { response: true }, { logger });
    assert.match(messages[ 4 ], /"123"/);
});

test('Axios errors without a response include available failure details', () => {
    const messages = [];
    const logger = { responseTimeDigits: 1, error: (message) => messages.push(stripVTControlCharacters(message)) };
    const error = {
        code: 'ECONNABORTED',
        message: 'timeout exceeded',
        config: { method: 'post', url: '/upstream', data: 'secret-body', headers: { authorization: 'secret-token' } },
        duration: 12.345,
    };

    ZeddemoreLogger.writeAxiosErrorLog(error, { prefix: 'upstream', response: true, data: true }, { logger, responseTimeDigits: 3 });
    assert.match(messages[ 0 ], /^\[upstream\] POST \/upstream ECONNABORTED timeout exceeded 12\.345ms$/);
    assert.doesNotMatch(messages[ 0 ], /secret-body|secret-token/);

    ZeddemoreLogger.writeAxiosErrorLog({ request: { method: 'GET', path: '/fallback' }, duration: 0 }, {}, { logger });
    assert.equal(messages[ 1 ], 'GET /fallback Axios request failed 0.0ms');
    ZeddemoreLogger.writeAxiosErrorLog({ message: 'Network Error' }, {}, { logger });
    assert.equal(messages[ 2 ], 'Network Error -');
    ZeddemoreLogger.writeAxiosErrorLog(null, {}, { logger });
    assert.equal(messages.length, 3);
});

test('Axios connection failures without a response are logged', async (t) => {
    const server = http.createServer((req) => req.socket.destroy());
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    let error;
    try {
        await axios.get(`http://127.0.0.1:${ server.address().port }/network-failure`, { proxy: false });
        assert.fail('Expected the connection to fail');
    } catch (caught) {
        error = caught;
    }
    assert.equal(axios.isAxiosError(error), true);
    assert.equal(error.response, undefined);
    let message;
    ZeddemoreLogger.writeAxiosErrorLog(error, {}, { logger: { error: (value) => { message = stripVTControlCharacters(value); } } });
    assert.match(message, /GET .*\/network-failure/);
    assert.match(message, /ECONNRESET/);
    assert.match(message, /socket hang up/);
});

test('Axios logs apply response-time precision and retain zero durations', () => {
    for (const kind of [ 'response', 'error' ]) {
        let captured;
        const logger = {
            responseTimeDigits: 1,
            info: (message) => { captured = message; },
            error: (message) => { captured = message; },
        };
        const response = {
            status: 200,
            request: { method: 'GET', path: '/users' },
            config: { url: '/users' },
            duration: 12.345,
        };
        let errorDuration;
        function log(responseTimeDigits) {
            const options = { logger, responseTimeDigits };
            if (kind === 'error') ZeddemoreLogger.writeAxiosErrorLog({ response, duration: errorDuration }, { logLevel: 'info' }, options);
            else ZeddemoreLogger.writeAxiosResponseLog(response, { logLevel: 'info' }, options);
            return captured;
        }

        assert.match(log(), /12\.3ms/);
        assert.match(log(3), /12\.345ms/);
        assert.match(log(0), /12ms/);
        assert.match(log(101), /12\.35ms/);
        logger.responseTimeDigits = 0;
        assert.match(log(), /12ms/);
        logger.responseTimeDigits = undefined;
        assert.match(log(), /12\.35ms/);
        response.duration = 0;
        assert.match(log(3), /0\.000ms/);
        response.duration = undefined;
        assert.match(log(0), / -$/);
        response.duration = Infinity;
        assert.match(log(0), / -$/);
        if (kind === 'error') {
            response.duration = 12.345;
            errorDuration = 0;
            assert.match(log(0), /0ms/);
        }
    }
});

test('Axios logs use the precision of a Zeddemore logger controller', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false, responseTimeDigits: 3 }).createLogger({
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    const response = {
        status: 200,
        request: { method: 'GET', path: '/users' },
        config: { url: '/users' },
        duration: 12.345,
    };
    ZeddemoreLogger.writeAxiosResponseLog(response, {}, { logger });
    ZeddemoreLogger.writeAxiosErrorLog({ response }, {}, { logger });
    assert.equal(messages.length, 2);
    assert.match(messages[ 0 ], /12\.345ms/);
    assert.match(messages[ 1 ], /12\.345ms/);
});

test('LDAP logs use named and numeric levels, defaulting to http', () => {
    const calls = [];
    const logger = {};
    for (const level of [ 'error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly' ]) {
        logger[ level ] = (message, metadata) => calls.push({ level, message, metadata });
    }
    const response = { req: { type: 'SearchRequest' } };
    for (const level of [ 'error', 'warn', 'debug', 0, 3, undefined, 'invalid', -1 ]) {
        ZeddemoreLogger.writeLdapResponseLog(response, { logLevel: level }, { logger });
    }
    assert.deepEqual(calls.map((call) => call.level), [ 'error', 'warn', 'debug', 'error', 'http', 'http', 'http', 'http' ]);
    for (const call of calls) {
        assert.match(stripVTControlCharacters(call.message), /SEARCH/);
        assert.deepEqual(call.metadata, { ldap: true });
    }

    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const instance = new ZeddemoreLogger({ colorize: false, doConsoleLog: false, logLevel: 'info' });
    const controller = instance.createLogger({ transports: [ new winston.transports.Stream({ stream }) ] });
    ZeddemoreLogger.writeLdapResponseLog(response, { logLevel: 'error' }, { logger: controller });
    ZeddemoreLogger.writeLdapResponseLog(response, {}, { logger: controller });
    assert.equal(messages.length, 1);
    assert.match(messages[ 0 ], /ldap: SEARCH/);
});

test('LDAP-generated colors follow controller and per-call settings', (t) => {
    const previousColorLevel = chalk.level;
    chalk.level = 1;
    t.after(() => { chalk.level = previousColorLevel; });
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const instance = new ZeddemoreLogger({ colorize: false, doConsoleLog: false, logLevel: 'http' });
    const controller = instance.createLogger({ transports: [ new winston.transports.Stream({ stream }) ] });
    const response = { req: { type: 'SearchRequest' }, dn: 'dc=example', filter: '(uid=alice)' };
    ZeddemoreLogger.writeLdapResponseLog(response, {}, { logger: controller });
    assert.equal(messages[ 0 ], stripVTControlCharacters(messages[ 0 ]));
    assert.match(messages[ 0 ], /SEARCH dc=example \(uid=alice\) 0 OK/);
    instance.colorize = true;
    ZeddemoreLogger.writeLdapResponseLog(response, {}, { logger: controller });
    assert.notEqual(messages[ 1 ], stripVTControlCharacters(messages[ 1 ]));
    assert.match(stripVTControlCharacters(messages[ 1 ]), /SEARCH dc=example \(uid=alice\) 0 OK/);

    const raw = [];
    const logger = { colorize: true, http: (message) => raw.push(message) };
    const error = { ...response, res: { code: 49, name: 'InvalidCredentials' } };
    ZeddemoreLogger.writeLdapResponseLog(error, {}, { logger, colorize: false });
    assert.equal(raw[ 0 ], stripVTControlCharacters(raw[ 0 ]));
    assert.match(raw[ 0 ], /49 InvalidCredentials/);
    logger.colorize = false;
    ZeddemoreLogger.writeLdapResponseLog(error, {}, { logger, colorize: true });
    assert.notEqual(raw[ 1 ], stripVTControlCharacters(raw[ 1 ]));
    ZeddemoreLogger.writeLdapResponseLog({ ...response, dn: '\x1b[31muser\x1b[39m' }, {}, { logger });
    assert.ok(raw[ 2 ].includes('\x1b[31muser\x1b[39m'));
});

test('LDAP content length uses configured precision, including zero', () => {
    let captured;
    const logger = {
        contentLengthDigits: 1,
        http: (message) => { captured = stripVTControlCharacters(message); },
    };
    const response = { req: { type: 'SearchRequest' }, content: Buffer.alloc(1536) };
    function log(contentLengthDigits) {
        ZeddemoreLogger.writeLdapResponseLog(response, { contentLengthDigits }, { logger });
        return captured;
    }

    assert.match(log(), /- 1\.5KB$/);
    assert.match(log(0), /- 2KB$/);
    assert.match(log(3), /- 1\.536KB$/);
    for (const invalid of [ -1, 1.5, 101, Infinity ]) assert.match(log(invalid), /- 1\.54KB$/);
    logger.contentLengthDigits = 0;
    assert.match(log(), /- 2KB$/);
    logger.contentLengthDigits = undefined;
    assert.match(log(), /- 1\.54KB$/);
    response.content = Buffer.alloc(0);
    assert.match(log(0), /- 0B$/);
});

test('LDAP and Axios content lengths use a Zeddemore controller creation-time setting', () => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(stripVTControlCharacters(chunk.toString()));
            callback();
        },
    });
    const instance = new ZeddemoreLogger({ colorize: false, doConsoleLog: false, logLevel: 'http', contentLengthDigits: 3 });
    const logger = instance.createLogger({ transports: [ new winston.transports.Stream({ stream }) ] });
    const response = { req: { type: 'SearchRequest' }, content: Buffer.alloc(1536) };
    instance.contentLengthDigits = 1;
    ZeddemoreLogger.writeLdapResponseLog(response, {}, { logger });
    ZeddemoreLogger.writeLdapResponseLog(response, { contentLengthDigits: 0 }, { logger });
    assert.match(messages[ 0 ], /- 1\.536KB/);
    assert.match(messages[ 1 ], /- 2KB/);

    const axiosResponse = { status: 200, request: { method: 'GET' }, headers: { 'content-length': '1536' } };
    ZeddemoreLogger.writeAxiosResponseLog(axiosResponse, { logLevel: 'info' }, { logger });
    ZeddemoreLogger.writeAxiosResponseLog(axiosResponse, { logLevel: 'info', contentLengthDigits: 0 }, { logger });
    assert.match(messages[ 2 ], /- 1\.536KB/);
    assert.match(messages[ 3 ], /- 2KB/);

    ZeddemoreLogger.writeLdapResponseLog(response, {}, {
        colorize: false,
        contentLengthDigits: 0,
        doConsoleLog: false,
        logLevel: 'http',
        transports: [ new winston.transports.Stream({ stream }) ],
    });
    assert.match(messages[ 4 ], /- 2KB/);
});

test('Axios logs normalize content lengths and fall back to response data', () => {
    for (const kind of [ 'response', 'error' ]) {
        let captured;
        const logger = {
            contentLengthDigits: 1,
            info: (message) => { captured = message; },
            error: (message) => { captured = message; },
        };
        function log(headers, data, contentLengthDigits) {
            const response = {
                status: 200,
                request: { method: 'GET', path: '/users' },
                config: { url: '/users' },
                headers,
                data,
            };
            const options = { logLevel: 'info', contentLengthDigits };
            if (kind === 'error') ZeddemoreLogger.writeAxiosErrorLog({ response }, options, { logger });
            else ZeddemoreLogger.writeAxiosResponseLog(response, options, { logger });
            return captured;
        }

        assert.match(log({ 'content-length': '1536' }), /- 1\.5KB/);
        assert.match(log({ 'content-length': ' 1536\t' }), /- 1\.5KB/);
        assert.match(log({ 'CONTENT-LENGTH': 1200 }), /- 1\.2KB/);
        assert.match(log(new AxiosHeaders({ 'CoNtEnT-LeNgTh': 1500 }), null, 3), /- 1\.500KB/);
        assert.match(log({ 'Content-Length': 0 }, { payload: true }, 0), /- 0B/);
        assert.match(log({ 'Content-Length': '0' }, { payload: true }, 2), /- 0\.00B/);

        const fallback = log(undefined, Buffer.from('abc'), 2);
        assert.match(fallback, /- 3\.00B/);
        assert.match(log({ 'CONTENT-LENGTH': 'invalid' }, Buffer.from('abc'), 2), /- 3\.00B/);
        for (const invalid of [ '', ' ', '-1', '1.5', '1e3', '12bytes', '10\n', '\u00a010', '9007199254740992', [ '10', '10' ], Infinity ]) {
            const message = log({ 'content-length': invalid });
            assert.doesNotMatch(message, /(?:null|NaN|Infinity|undefined|[0-9](?:B|KB))/);
        }
    }
});

test('accepts inherited Sequelize model methods and rejects non-functions', () => {
    class BaseModel {
        static create() {}
        static findOne() {}
        static findCreateFind() {}
        static update() {}
    }
    class Model extends BaseModel {}

    const logger = new ZeddemoreLogger({
        apiCallSequelizeLogging: true,
        apiCallSequelizeModel: Model,
        routeSequelizeLogging: true,
        routeSequelizeModel: Model,
    });
    assert.equal(logger.canSequelizeLogApiCall, true);
    assert.equal(logger.canSequelizeLogRoute, true);
    assert.equal(logger.apiCallSequelizeModel, Model);
    assert.equal(logger.routeSequelizeModel, Model);

    const legacy = new ZeddemoreLogger({ apiCallModel: Model, routeModel: Model });
    assert.equal(legacy.apiCallSequelizeModel, Model);
    assert.equal(legacy.routeSequelizeModel, Model);

    const invalid = new ZeddemoreLogger({
        apiCallSequelizeModel: { create: true, findOne() {} },
    });
    assert.equal(invalid.apiCallSequelizeModel, null);
    assert.throws(() => new ZeddemoreLogger({
        routeSequelizeModel: { create() {}, findOne() {} },
    }), /Route Sequelize model must implement findCreateFind/);
    assert.throws(() => new ZeddemoreLogger({
        routeModel: { create() {}, findOne() {} },
    }), /Route Sequelize model must implement findCreateFind/);
    assert.throws(() => new ZeddemoreLogger({
        routeSequelizeModel: { findCreateFind() {} },
    }), /findCreateFind and update/);
});

test('reports rejected route writes without blocking the request', async (t) => {
    const errors = [];
    t.mock.method(console, 'error', (error) => errors.push(error));

    for (const operation of [ 'findCreateFind', 'increment', 'update' ]) {
        const failure = new Error(`${ operation } failed`);
        const model = {
            findCreateFind: async () => {
                if (operation === 'findCreateFind') throw failure;
                return [ {
                    increment: async () => { if (operation === 'increment') throw failure; },
                }, false ];
            },
            update: async () => { if (operation === 'update') throw failure; },
        };
        const logger = new ZeddemoreLogger({
            apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
            routeSequelizeLogging: true,
            routeSequelizeModel: model,
        });
        let nextCalled = false;
        logger.routeLoggingMiddleware({ path: '/api', method: 'GET' }, {}, () => { nextCalled = true; });
        assert.equal(nextCalled, true);

        await new Promise(setImmediate);
        assert.equal(errors.shift(), failure);
        assert.equal(errors.shift(), 'Route logging failed, moving on');
    }

    const logger = new ZeddemoreLogger({
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        routeSequelizeLogging: true,
        routeSequelizeModel: { findCreateFind: async () => [ null, false ], update: async () => {} },
    });
    logger.routeLoggingMiddleware({ path: '/api', method: 'GET' }, {}, () => {});
    await new Promise(setImmediate);
    assert.match(errors.shift().message, /did not return a route/);
    assert.equal(errors.shift(), 'Route logging failed, moving on');
});

test('reports route matching and request errors without blocking the request', async (t) => {
    const errors = [];
    t.mock.method(console, 'error', (error) => errors.push(error));
    const writes = [];
    const logger = new ZeddemoreLogger({
        apiRoutes: [ { path: '/api', regexp: '[' } ],
        routeSequelizeLogging: true,
        routeSequelizeModel: { findCreateFind: async (options) => { writes.push(options); return [ {}, true ]; }, update: async () => {} },
    });
    let nextCalls = 0;
    logger.routeLoggingMiddleware({ path: '/api', method: 'GET' }, {}, () => { nextCalls++; });
    assert.equal(nextCalls, 1);
    await new Promise(setImmediate);
    assert.ok(errors.shift() instanceof SyntaxError);
    assert.equal(errors.shift(), 'Route logging failed, moving on');
    assert.equal(writes.length, 0);

    const failure = new Error('request path failed');
    logger.routeLoggingMiddleware({ get path() { throw failure; } }, {}, () => { nextCalls++; });
    assert.equal(nextCalls, 2);
    assert.equal(errors.shift(), failure);
    assert.equal(errors.shift(), 'Route logging failed, moving on');

    logger.apiRoutes = [ { path: '/api', regexp: '^/api$' } ];
    logger.routeLoggingMiddleware({ path: '/api', method: 'GET' }, {}, () => { nextCalls++; });
    await new Promise(setImmediate);
    assert.equal(nextCalls, 3);
    assert.equal(writes.length, 1);
    assert.equal(writes[ 0 ].where.route, '/api');
    assert.deepEqual(errors, []);
});

test('Sequelize supports UUID defaults and transactions with its patched dependency', async (t) => {
    const sequelize = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
    t.after(() => sequelize.close());
    const model = sequelize.define('UuidRecord', {
        first: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV1 },
        second: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4 },
    });
    await model.sync();
    const record = await sequelize.transaction((transaction) => model.create({}, { transaction }));
    assert.match(record.first, /^[0-9a-f]{8}-[0-9a-f]{4}-1[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.match(record.second, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(await model.count(), 1);
});

test('concurrent route logging uses atomic database increments', async (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'zeddemore-route-'));
    const storage = join(directory, 'routes.sqlite');
    const connections = [ 1, 2 ].map(() => new Sequelize({ dialect: 'sqlite', storage, logging: false }));
    t.after(async () => {
        await Promise.all(connections.map((connection) => connection.close()));
        rmSync(storage, { force: true });
        rmdirSync(directory);
    });
    const models = connections.map((connection) => connection.define('Route', {
        route: { type: DataTypes.STRING, allowNull: false, unique: true },
        count: { type: DataTypes.INTEGER, allowNull: false },
        lastCalledAt: { type: DataTypes.DATE, allowNull: false },
        method: { type: DataTypes.STRING },
    }, { timestamps: false }));
    await models[ 0 ].sync();

    let completed = 0;
    let notify = () => {};
    const errors = [];
    t.mock.method(console, 'error', (error) => { errors.push(error); notify(); });
    const markCompleted = () => { completed++; notify(); };
    for (const model of models) {
        model.addHook('afterCreate', markCompleted);
        model.addHook('afterBulkUpdate', markCompleted);
    }
    function waitForCompleted(expected) {
        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error(`Timed out after ${ completed } of ${ expected } route writes`)), 10000);
            notify = () => {
                if (errors.length || completed >= expected) {
                    clearTimeout(timeout);
                    if (errors.length) reject(errors[ 0 ]);
                    else resolve();
                }
            };
            notify();
        });
    }

    const options = {
        apiRoutes: [ { path: '/users/:id', regexp: /^\/users\/\d+$/ } ],
        routeSequelizeLogging: true,
    };
    const loggers = models.map((routeSequelizeModel) => new ZeddemoreLogger({ ...options, routeSequelizeModel }));
    let nextCalls = 0;
    function logRequests(count) {
        for (let i = 0; i < count; i++) {
            loggers[ i % loggers.length ].routeLoggingMiddleware(
                { path: '/users/7', method: 'POST' }, {}, () => { nextCalls++; },
            );
        }
    }

    logRequests(50);
    assert.equal(nextCalls, 50);
    await waitForCompleted(50);
    const oldTimestamp = new Date('2000-01-01T00:00:00.000Z');
    await models[ 0 ].update({ lastCalledAt: oldTimestamp }, { where: { route: '/users/:id' }, hooks: false });
    logRequests(20);
    assert.equal(nextCalls, 70);
    await waitForCompleted(70);
    await new Promise(setImmediate);

    assert.equal(await models[ 0 ].count(), 1);
    const route = await models[ 0 ].findOne({ where: { route: '/users/:id' } });
    assert.equal(route.count, 70);
    assert.equal(route.method, 'POST');
    assert.ok(route.lastCalledAt instanceof Date);
    assert.ok(route.lastCalledAt > oldTimestamp);
    assert.deepEqual(errors, []);
});

test('concurrent route timestamps retain the newest request time', { timeout: 10000 }, async (t) => {
    const sequelize = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
    t.after(() => sequelize.close());
    const model = sequelize.define('Route', {
        route: { type: DataTypes.STRING, allowNull: false, unique: true },
        count: { type: DataTypes.INTEGER, allowNull: false },
        lastCalledAt: { type: DataTypes.DATE, allowNull: true },
        method: { type: DataTypes.STRING },
    }, { timestamps: false });
    await model.sync();
    await model.create({ route: '/api', count: 1, lastCalledAt: null });

    function deferred() {
        let resolve;
        const promise = new Promise((done) => { resolve = done; });
        return { promise, resolve };
    }
    const firstStarted = deferred();
    const releaseFirst = deferred();
    const completed = [ deferred(), deferred(), deferred() ];
    const timestamps = [];
    const errors = [];
    t.mock.method(console, 'error', (error) => { errors.push(error); });
    const routeSequelizeModel = {
        findCreateFind: (options) => model.findCreateFind(options),
        async update(values, options) {
            const index = timestamps.push(values.lastCalledAt) - 1;
            if (index === 0) {
                firstStarted.resolve();
                await releaseFirst.promise;
            }
            try {
                return await model.update(values, options);
            } finally {
                completed[ index ].resolve();
            }
        },
    };
    const logger = new ZeddemoreLogger({
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        routeSequelizeLogging: true,
        routeSequelizeModel,
    });
    let nextCalls = 0;
    const logRequest = () => logger.routeLoggingMiddleware({ path: '/api', method: 'GET' }, {}, () => { nextCalls++; });

    logRequest();
    await firstStarted.promise;
    await new Promise((resolve) => setTimeout(resolve, 20));
    logRequest();
    await completed[ 1 ].promise;
    releaseFirst.resolve();
    await completed[ 0 ].promise;
    assert.ok(timestamps[ 1 ] > timestamps[ 0 ]);
    let route = await model.findOne({ where: { route: '/api' } });
    assert.equal(route.count, 3);
    assert.equal(route.lastCalledAt.getTime(), timestamps[ 1 ].getTime());

    const future = new Date(Date.now() + 60000);
    await model.update({ lastCalledAt: future }, { where: { route: '/api' } });
    logRequest();
    await completed[ 2 ].promise;
    route = await model.findOne({ where: { route: '/api' } });
    assert.equal(route.count, 4);
    assert.equal(route.lastCalledAt.getTime(), future.getTime());
    assert.equal(nextCalls, 3);
    assert.deepEqual(errors, []);
});

test('in-flight route writes keep their original model', async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const writes = [];
    const original = {
        findCreateFind: async () => {
            await pending;
            return [ { increment: async () => {} }, false ];
        },
        update: async () => { writes.push('original'); },
    };
    const replacement = {
        findCreateFind: async () => [ null, false ],
        update: async () => { writes.push('replacement'); },
    };
    const logger = new ZeddemoreLogger({
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        routeSequelizeLogging: true,
        routeSequelizeModel: original,
    });
    logger.routeLoggingMiddleware({ path: '/api' }, {}, () => {});
    logger.routeSequelizeModel = replacement;
    release();
    await new Promise(setImmediate);
    assert.deepEqual(writes, [ 'original' ]);
});

test('Morgan colors status codes without unescaping request data', async (t) => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const transport = () => new winston.transports.Stream({ stream });
    const colored = new ZeddemoreLogger({
        colorize: true,
        doConsoleLog: false,
        logLevel: 'http',
        transports: [ transport() ],
    });
    const plain = new ZeddemoreLogger({
        colorize: false,
        doConsoleLog: false,
        logLevel: 'http',
        transports: [ transport() ],
    });
    morgan.format('zeddemore-colored-status-test', 'CUSTOM :url :status-colored');
    const middleware = {
        colored: colored.morganMiddleware(),
        custom: colored.morganMiddleware({ morganFormat: 'zeddemore-colored-status-test' }),
        plain: plain.morganMiddleware(),
    };
    const server = http.createServer((req, res) => {
        res.locals = {};
        res.get = (name) => res.getHeader(name);
        const mode = req.url.startsWith('/plain') ? 'plain' : req.url.startsWith('/custom') ? 'custom' : 'colored';
        res.statusCode = req.url.startsWith('/302') ? 302 : req.url.startsWith('/404') ? 404 : req.url.startsWith('/500') ? 500 : 200;
        middleware[ mode ](req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    await request(server, '/200/%1B%5B31mSpoof%1B%5B39m');
    await request(server, '/302');
    await request(server, '/404');
    await request(server, '/500');
    await request(server, '/custom');
    await request(server, '/plain');

    assert.equal(messages.length, 6);
    assert.ok(messages[ 0 ].includes('\x1b[32m200\x1b[39m'));
    assert.ok(messages[ 1 ].includes('\x1b[36m302\x1b[39m'));
    assert.ok(messages[ 2 ].includes('\x1b[33m404\x1b[39m'));
    assert.ok(messages[ 3 ].includes('\x1b[31m500\x1b[39m'));
    assert.ok(messages[ 4 ].includes('CUSTOM /custom '));
    assert.ok(messages[ 4 ].includes('\x1b[32m200\x1b[39m'));
    assert.equal(messages[ 5 ], stripVTControlCharacters(messages[ 5 ]));
    assert.match(messages[ 5 ], /\/plain 200 /);
    assert.ok(messages[ 0 ].includes('\\u001b[31mSpoof\\u001b[39m'));
    assert.ok(!messages[ 0 ].includes('\x1b[31mSpoof'));
    for (const statusCode of [ '\x1b[31m200', NaN, Infinity, 200.5, 99, 1000 ]) {
        assert.equal(morgan[ 'status-colored' ]({}, { headersSent: true, statusCode }), '-');
    }
    assert.equal(morgan[ 'status-colored' ]({}, { headersSent: false, statusCode: 200 }), '-');
});

test('Morgan uses the instance format unless middleware options override it', async (t) => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString().trim());
            callback();
        },
    });
    const controller = new ZeddemoreLoggerController({
        logger: winston.createLogger({
            level: 'http',
            format: winston.format.printf((info) => info.message),
            transports: [ new winston.transports.Stream({ stream }) ],
        }),
    });
    const logger = new ZeddemoreLogger({ colorize: false, morganFormat: 'tiny' });
    const instanceFormat = logger.morganMiddleware();
    const overrideFormat = logger.morganMiddleware({ morganFormat: 'OVERRIDE :method :url' });
    const server = http.createServer((req, res) => {
        res.locals = { user: { logger: controller } };
        res.statusCode = 201;
        res.setHeader('content-length', '2');
        const middleware = req.headers[ 'x-override' ] ? overrideFormat : instanceFormat;
        middleware(req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    await request(server, '/format');
    await request(server, '/format', { 'x-override': 'yes' });
    assert.equal(messages.length, 2);
    assert.match(messages[ 0 ], /^GET \/format 201 2 - [\d.]+ ms$/);
    assert.equal(messages[ 1 ], 'OVERRIDE GET /format');
});

test('Morgan accepts custom and registered formats on the instance', async (t) => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString().trim());
            callback();
        },
    });
    const controller = new ZeddemoreLoggerController({
        logger: winston.createLogger({
            level: 'http',
            format: winston.format.printf((info) => info.message),
            transports: [ new winston.transports.Stream({ stream }) ],
        }),
    });
    const logger = new ZeddemoreLogger({ colorize: false, morganFormat: 'CUSTOM :method :url' });
    assert.equal(logger.values.morganFormat, 'CUSTOM :method :url');
    const custom = logger.morganMiddleware();
    logger.morganFormat = 'UPDATED :url';
    const updated = logger.morganMiddleware();
    morgan.format('zeddemore-registered-test', 'REGISTERED :method :url');
    logger.morganFormat = 'zeddemore-registered-test';
    const registered = logger.morganMiddleware();
    logger.morganFormat = '';
    logger.morganFormat = '   ';
    logger.morganFormat = null;
    assert.equal(logger.morganFormat, 'zeddemore-registered-test');
    const override = logger.morganMiddleware({ morganFormat: 'OVERRIDE :url' });
    const middleware = { '/custom': custom, '/updated': updated, '/registered': registered, '/override': override };
    const server = http.createServer((req, res) => {
        res.locals = { user: { logger: controller } };
        middleware[ req.url ](req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    for (const path of Object.keys(middleware)) await request(server, path);
    assert.deepEqual(messages, [
        'CUSTOM GET /custom',
        'UPDATED /updated',
        'REGISTERED GET /registered',
        'OVERRIDE /override',
    ]);
});

test('authenticated request users reach user, Morgan, and database logging', async (t) => {
    const records = [];
    const messages = [];
    const selectedUsers = [];
    const options = {
        apiCallSequelizeLogging: true,
        apiCallSequelizeModel: { create: (values) => records.push(values), findOne() {} },
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        colorize: false,
        doConsoleLog: false,
        logLevel: 'http',
    };
    const loggers = {
        default: new ZeddemoreLogger(options),
        custom: new ZeddemoreLogger({ ...options, userGetFn: (req) => req.user }),
    };
    function controller(kind, id) {
        const result = new ZeddemoreLoggerController();
        result.http = (message) => messages.push({ kind, id, message });
        return result;
    }
    for (const logger of Object.values(loggers)) {
        logger.createRequestLogger = (id) => controller('request', id);
        logger.createUserLogger = (id, username) => {
            selectedUsers.push(username);
            return controller('user', id);
        };
    }
    const middleware = {
        default: loggers.default.morganMiddleware(),
        custom: loggers.custom.morganMiddleware(),
    };
    const server = http.createServer((req, res) => {
        const mode = req.url === '/custom' ? 'custom' : 'default';
        const logger = loggers[ mode ];
        req.path = '/api';
        req.get = req.header = (name) => req.headers[ name.toLowerCase() ];
        res.locals = {};
        res.header = (name, value) => res.setHeader(name, value);
        res.get = (name) => res.getHeader(name);
        logger.requestLoggerMiddleware(req, res, () => {
            req.user = { id: 42, username: 'alice' };
            const finish = () => middleware[ mode ](req, res, () => res.end('ok'));
            if (req.url === '/request-only') finish();
            else logger.userLoggerMiddleware(req, res, finish);
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    for (const path of [ '/request-only', '/user', '/custom' ]) await request(server, path);
    assert.deepEqual(records.map((record) => record.userId), [ 42, 42, 42 ]);
    assert.deepEqual(selectedUsers, [ 'alice', 'alice' ]);
    assert.deepEqual(messages.map((message) => message.kind), [ 'request', 'user', 'user' ]);
    assert.ok(messages.every((message) => message.id && message.message.includes('GET ')));
});

test('Morgan prefers the request logger and otherwise uses the current instance logger', async (t) => {
    const sharedMessages = [];
    const requestMessages = [];
    const replacementMessages = [];
    const transport = (messages) => new winston.transports.Stream({
        stream: new Writable({
            write(chunk, encoding, callback) {
                messages.push(chunk.toString());
                callback();
            },
        }),
    });
    const logger = new ZeddemoreLogger({ colorize: false, doConsoleLog: false, logLevel: 'http' });
    const shared = logger.createLogger({ transports: [ transport(sharedMessages) ] });
    const requestLogger = logger.createRequestLogger('aaaaaaaa-1111');
    requestLogger.logger.add(transport(requestMessages));
    const middleware = logger.morganMiddleware();
    const server = http.createServer((req, res) => {
        res.locals = {};
        if (req.url === '/user') res.locals.user = { id: 1 };
        if (req.url === '/invalid') res.locals.user = { logger: {} };
        if (req.url === '/request') res.locals.user = { logger: requestLogger };
        res.get = (name) => res.getHeader(name);
        middleware(req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    for (const path of [ '/anonymous', '/user', '/invalid', '/request' ]) await request(server, path);
    assert.equal(logger.logger, shared);
    assert.equal(sharedMessages.length, 3);
    assert.match(sharedMessages[ 0 ], /GET \/anonymous/);
    assert.match(sharedMessages[ 1 ], /GET \/user/);
    assert.match(sharedMessages[ 2 ], /GET \/invalid/);
    assert.equal(requestMessages.length, 1);
    assert.match(requestMessages[ 0 ], /aaaaaaaa.*GET \/request/);

    shared.logger.level = 'info';
    await request(server, '/filtered');
    assert.equal(sharedMessages.length, 3);

    logger.createLogger({ transports: [ transport(replacementMessages) ] });
    await request(server, '/replacement');
    assert.equal(replacementMessages.length, 1);
    assert.match(replacementMessages[ 0 ], /GET \/replacement/);
});

test('Morgan formats response times with configured or explicit precision', async (t) => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString().trim());
            callback();
        },
    });
    const controller = new ZeddemoreLoggerController({
        logger: winston.createLogger({
            level: 'http',
            format: winston.format.printf((info) => info.message),
            transports: [ new winston.transports.Stream({ stream }) ],
        }),
    });
    const logger = new ZeddemoreLogger({ colorize: false, responseTimeDigits: 3 });
    morgan.format('zeddemore-test-response-time', ':url :response-time-format');
    const middleware = {
        configured: logger.morganMiddleware(),
        zero: new ZeddemoreLogger({ colorize: false, responseTimeDigits: 0 }).morganMiddleware(),
        custom: logger.morganMiddleware({ morganFormat: ':url :response-time-format' }),
        named: logger.morganMiddleware({ morganFormat: 'zeddemore-test-response-time' }),
        explicit: logger.morganMiddleware({ morganFormat: ':url :response-time-format[1]' }),
        explicitZero: logger.morganMiddleware({ morganFormat: ':url :response-time-format[0]' }),
        invalid: logger.morganMiddleware({ morganFormat: ':url :response-time-format[101]' }),
        noTime: logger.morganMiddleware({ morganFormat: ':url :response-time-format[3]' }),
        zeroTime: logger.morganMiddleware({ morganFormat: ':url :response-time-format[3]' }),
    };
    const server = http.createServer((req, res) => {
        const mode = req.url.slice(1);
        res.locals = { user: { logger: controller } };
        res.get = (name) => res.getHeader(name);
        middleware[ mode ](req, res, () => {
            res.writeHead(200, { 'content-length': '2' });
            req._startAt = [ 100, 0 ];
            res._startAt = mode === 'noTime' ? undefined : [ 100, mode === 'zeroTime' ? 0 : 12345000 ];
            res.end('ok');
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    await Promise.all([ request(server, '/configured'), request(server, '/zero') ]);
    for (const path of [ '/custom', '/named', '/explicit', '/explicitZero', '/invalid', '/noTime', '/zeroTime' ]) await request(server, path);
    const message = (path) => messages.find((entry) => entry.includes(path));
    assert.match(message('/configured'), /12\.345ms/);
    assert.match(message('/zero '), /12ms/);
    assert.equal(message('/custom'), '/custom 12.345ms');
    assert.equal(message('/named'), '/named 12.345ms');
    assert.equal(message('/explicit '), '/explicit 12.3ms');
    assert.equal(message('/explicitZero'), '/explicitZero 12ms');
    assert.equal(message('/invalid'), '/invalid 12ms');
    assert.equal(message('/noTime'), '/noTime -');
    assert.equal(message('/zeroTime'), '/zeroTime 0.000ms');
});

test('Morgan formats valid content-length headers with configured precision', async (t) => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString().trim());
            callback();
        },
    });
    const controller = new ZeddemoreLoggerController({
        logger: winston.createLogger({
            level: 'http',
            format: winston.format.printf((info) => info.message),
            transports: [ new winston.transports.Stream({ stream }) ],
        }),
    });
    const logger = new ZeddemoreLogger({ colorize: false, contentLengthDigits: 1 });
    const middleware = logger.morganMiddleware();
    const explicitPrecision = logger.morganMiddleware({ morganFormat: ':content-length-format[3]' });
    const zeroPrecision = logger.morganMiddleware({ morganFormat: ':content-length-format[0]' });
    const configuredZero = new ZeddemoreLogger({ colorize: false, contentLengthDigits: 0 }).morganMiddleware();
    const server = http.createServer((req, res) => {
        res.locals = { user: { logger: controller } };
        const length = req.url === '/zero' ? 0 : 1536;
        res.setHeader('content-length', String(length));
        res.get = (name) => {
            if (req.url === '/missing') return undefined;
            if (req.url === '/invalid') return '1e3';
            return res.getHeader(name);
        };
        const selected = req.url === '/explicit' ? explicitPrecision : req.url === '/precision-zero' ? zeroPrecision
            : req.url === '/configured-zero' ? configuredZero : middleware;
        selected(req, res, () => res.end(Buffer.alloc(length)));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    for (const path of [ '/default', '/zero', '/explicit', '/precision-zero', '/configured-zero', '/missing', '/invalid' ]) await request(server, path);
    assert.match(messages[ 0 ], /- 1\.5KB$/);
    assert.match(messages[ 1 ], /- 0\.0B$/);
    assert.equal(messages[ 2 ], '- 1.536KB');
    assert.equal(messages[ 3 ], '- 2KB');
    assert.match(messages[ 4 ], /- 2KB$/);
    assert.doesNotMatch(messages[ 5 ], /(?:null|NaN|[0-9](?:B|KB))$/);
    assert.doesNotMatch(messages[ 6 ], /(?:null|NaN|[0-9](?:B|KB))$/);
});

test('API-call persistence is independent of Morgan output settings', async (t) => {
    const records = [];
    const messages = [];
    const model = {
        create(values) { records.push(values); },
        findOne() {},
    };
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const controller = new ZeddemoreLoggerController({
        logger: winston.createLogger({
            level: 'http',
            format: winston.format.printf((info) => info.message),
            transports: [ new winston.transports.Stream({ stream }) ],
        }),
    });
    const options = {
        apiCallSequelizeLogging: true,
        apiCallSequelizeModel: model,
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        colorize: false,
    };
    const enabled = new ZeddemoreLogger(options);
    const disabled = new ZeddemoreLogger({ ...options, httpRequestLogging: false });
    const middleware = {
        enabled: enabled.morganMiddleware({ metadata: { mode: 'enabled' } }),
        disabled: enabled.morganMiddleware({ disableMorganLogging: true, metadata: { mode: 'disabled' } }),
        configured: disabled.morganMiddleware({ metadata: { mode: 'configured' } }),
        override: disabled.morganMiddleware({ disableMorganLogging: false, metadata: { mode: 'override' } }),
    };
    const server = http.createServer((req, res) => {
        req.path = '/api';
        req.header = (name) => req.headers[ name.toLowerCase() ];
        res.locals = { user: { id: 7, logger: controller } };
        res.get = (name) => res.getHeader(name);
        res.statusCode = 201;
        middleware[ req.headers[ 'x-mode' ] ](req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    for (const mode of [ 'enabled', 'disabled', 'configured', 'override' ]) {
        await request(server, '/api', { 'x-mode': mode });
    }
    assert.deepEqual(records.map((record) => record.metadata.mode), [ 'enabled', 'disabled', 'configured', 'override' ]);
    assert.ok(records.every((record) => record.httpStatusCode === 201 && record.userId === 7));
    assert.equal(messages.length, 2);

    enabled.apiCallSequelizeLogging = false;
    await request(server, '/api', { 'x-mode': 'enabled' });
    assert.equal(records.length, 4);
    assert.equal(messages.length, 3);
});

test('API-call method suppression retains mutating requests', async (t) => {
    const records = [];
    const model = {
        create(values) { records.push(values); },
        findOne() {},
    };
    const options = {
        apiCallSequelizeLogging: true,
        apiCallSequelizeModel: model,
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        httpRequestLogging: false,
    };
    const middleware = {
        filtered: new ZeddemoreLogger({ ...options, suppressNonMutatingRequestApiCallLogging: true }).morganMiddleware(),
        unfiltered: new ZeddemoreLogger(options).morganMiddleware(),
        unsuccessful: new ZeddemoreLogger({
            ...options,
            suppressNonMutatingRequestApiCallLogging: true,
            suppressSuccessfulRequestApiCallLogging: true,
        }).morganMiddleware(),
    };
    const server = http.createServer((req, res) => {
        req.path = '/api';
        req.header = (name) => req.headers[ name.toLowerCase() ];
        res.locals = {};
        res.statusCode = Number(req.headers[ 'x-status' ] || 200);
        middleware[ req.headers[ 'x-mode' ] ](req, res, () => res.end());
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    for (const method of [ 'GET', 'HEAD', 'OPTIONS', 'TRACE', 'POST', 'PUT', 'PATCH', 'DELETE' ]) {
        await request(server, '/api', { 'x-mode': 'filtered' }, method);
    }
    assert.deepEqual(records.map((record) => record.method), [ 'POST', 'PUT', 'PATCH', 'DELETE' ]);

    records.length = 0;
    for (const method of [ 'GET', 'POST', 'PATCH' ]) await request(server, '/api', { 'x-mode': 'unfiltered' }, method);
    assert.deepEqual(records.map((record) => record.method), [ 'GET', 'POST', 'PATCH' ]);

    records.length = 0;
    await request(server, '/api', { 'x-mode': 'unsuccessful', 'x-status': '201' }, 'POST');
    await request(server, '/api', { 'x-mode': 'unsuccessful', 'x-status': '500' }, 'GET');
    await request(server, '/api', { 'x-mode': 'unsuccessful', 'x-status': '500' }, 'PATCH');
    assert.deepEqual(records.map((record) => [ record.method, record.httpStatusCode ]), [ [ 'PATCH', 500 ] ]);
});

test('reports API-call completion errors when Morgan output is disabled', async (t) => {
    const failure = new Error('user lookup failed');
    const errors = [];
    t.mock.method(console, 'error', (error) => errors.push(error));
    const logger = new ZeddemoreLogger({
        apiCallSequelizeLogging: true,
        apiCallSequelizeModel: { create() {}, findOne() {} },
        userGetFn: (_req, _res) => { throw failure; },
    });
    const middleware = logger.morganMiddleware({ disableMorganLogging: true });
    const server = http.createServer((req, res) => middleware(req, res, () => res.end('ok')));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    await request(server, '/api');
    await new Promise(setImmediate);
    assert.deepEqual(errors, [ failure, 'Api call logging failed, moving on' ]);
});

test('Morgan respects URL decoding settings in its default format', async (t) => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const controller = new ZeddemoreLoggerController({
        logger: winston.createLogger({
            level: 'http',
            format: winston.format.printf((info) => info.message),
            transports: [ new winston.transports.Stream({ stream }) ],
        }),
    });
    const decoded = new ZeddemoreLogger({ colorize: false });
    const raw = new ZeddemoreLogger({ colorize: false, decodeUrls: false });
    const colorized = new ZeddemoreLogger({ colorize: true, decodeUrls: false });
    const middleware = {
        enabled: decoded.morganMiddleware(),
        disabled: raw.morganMiddleware(),
        colorized: colorized.morganMiddleware(),
        fallback: raw.morganMiddleware(),
        customDecoded: raw.morganMiddleware({ morganFormat: ':decoded-url' }),
        customRaw: decoded.morganMiddleware({ morganFormat: ':url' }),
        dynamic: raw.morganMiddleware(),
    };
    const waiting = [];
    const server = http.createServer((req, res) => {
        const mode = req.headers[ 'x-mode' ];
        if (mode !== 'fallback') {
            req.originalUrl = req.url;
            req.url = '/rewritten%20path';
        }
        res.locals = { user: { logger: controller } };
        res.get = (name) => res.getHeader(name);
        middleware[ mode ](req, res, () => {
            if (mode === 'enabled' || mode === 'disabled') {
                waiting.push(() => res.end('ok'));
                if (waiting.length === 2) waiting.forEach((finish) => finish());
            } else {
                res.end('ok');
            }
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    const send = (mode, label = mode) => request(server, `/original%20${ label }?param=with%20space`, { 'x-mode': mode });
    await Promise.all([ send('enabled'), send('disabled') ]);
    for (const mode of [ 'colorized', 'fallback', 'customDecoded', 'customRaw' ]) await send(mode);
    await request(server, '/bad%ZZ', { 'x-mode': 'fallback' });
    await send('dynamic', 'before');
    raw.decodeUrls = true;
    await send('dynamic', 'after');

    const message = (label) => messages.find((entry) => entry.includes(label));
    assert.ok(message('enabled').includes('/original enabled?param=with space'));
    assert.ok(message('disabled').includes('/original%20disabled?param=with%20space'));
    assert.ok(message('colorized').includes('/original%20colorized?param=with%20space'));
    assert.ok(message('fallback').includes('/original%20fallback?param=with%20space'));
    assert.ok(message('/bad%ZZ'));
    assert.equal(message('customDecoded').trim(), '/original customDecoded?param=with space');
    assert.equal(message('customRaw').trim(), '/original%20customRaw?param=with%20space');
    assert.ok(message('before').includes('/original%20before?param=with%20space'));
    assert.ok(message('after').includes('/original after?param=with space'));
});

test('Morgan logs malformed URLs without losing valid URL decoding', async (t) => {
    const messages = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            messages.push(chunk.toString());
            callback();
        },
    });
    const controller = new ZeddemoreLoggerController({
        logger: winston.createLogger({
            level: 'http',
            format: winston.format.printf((info) => info.message),
            transports: [ new winston.transports.Stream({ stream }) ],
        }),
    });
    const middleware = new ZeddemoreLogger({ colorize: false }).morganMiddleware();
    const server = http.createServer((req, res) => {
        if (req.url.startsWith('/bad')) {
            req.originalUrl = req.url;
            req.url = '/rewritten';
        }
        res.locals = { user: { logger: controller } };
        res.get = (name) => res.getHeader(name);
        middleware(req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    await request(server, '/bad%ZZ');
    await request(server, '/bad%E0%A4%A');
    await request(server, '/hello%20world');
    assert.match(messages[ 0 ], /GET \/bad%ZZ/);
    assert.match(messages[ 1 ], /GET \/bad%E0%A4%A/);
    assert.match(messages[ 2 ], /GET \/hello world/);
});

test('database API logs use the request IP rather than client-supplied addresses', async (t) => {
    const records = [];
    const logger = new ZeddemoreLogger({
        apiCallSequelizeLogging: true,
        apiCallSequelizeModel: { create: (values) => records.push(values), findOne() {} },
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        httpRequestLogging: false,
    });
    const middleware = logger.morganMiddleware();
    const server = http.createServer((req, res) => {
        req.path = '/api';
        req.body = { ipAddress: '203.0.113.1' };
        req.header = (name) => req.headers[ name.toLowerCase() ];
        if (req.url === '/trusted') req.ip = '198.51.100.7';
        res.locals = { user: { ipAddress: '203.0.113.3' } };
        middleware(req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    await request(server, '/socket', { 'x-forwarded-for': '203.0.113.2' });
    await request(server, '/trusted', { 'x-forwarded-for': '203.0.113.2' });
    assert.deepEqual(records.map((record) => record.ipAddress), [ '127.0.0.1', '198.51.100.7' ]);
});

test('database API logs omit credentials and only include explicit metadata', async (t) => {
    const records = [];
    class BaseModel {
        static create(values) { records.push(values); }
        static findOne() {}
    }
    class Model extends BaseModel {}
    const logger = new ZeddemoreLogger({
        apiCallSequelizeLogging: true,
        apiCallSequelizeModel: Model,
        apiRoutes: [ { path: '/api', regexp: /^\/api$/ } ],
        colorize: false,
    });
    const explicitMetadata = { origin: 'test', username: 'provided' };
    const defaultMiddleware = logger.morganMiddleware();
    const explicitMiddleware = logger.morganMiddleware({ metadata: explicitMetadata });
    const controller = new ZeddemoreLoggerController({ logger: winston.createLogger({ silent: true }) });
    const user = {
        id: 7,
        clientId: 'client',
        username: 'alice',
        password: 'user-password',
        accessToken: 'user-token',
        nested: { secret: 'nested-secret' },
        logger: controller,
    };
    const server = http.createServer((req, res) => {
        req.path = '/api';
        req.query = { token: new URL(req.url, 'http://localhost').searchParams.get('token') };
        req.header = (name) => req.headers[ name.toLowerCase() ];
        res.locals = { user };
        res.get = (name) => res.getHeader(name);
        const middleware = req.headers.authorization ? explicitMiddleware : defaultMiddleware;
        middleware(req, res, () => res.end('ok'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

    await request(server, '/api?token=query-token');
    await request(server, '/api?token=query-token', { authorization: 'Bearer header-token' });

    assert.equal(records.length, 2);
    assert.deepEqual(records[ 0 ].metadata, {});
    assert.deepEqual(records[ 1 ].metadata, explicitMetadata);
    assert.notEqual(records[ 1 ].metadata, explicitMetadata);
    for (const record of records) {
        assert.equal(Object.hasOwn(record, 'token'), false);
        assert.equal(record.userId, 7);
        assert.equal(record.client, 'client');
    }
    assert.doesNotMatch(JSON.stringify(records), /query-token|header-token|user-password|user-token|nested-secret/);
});
