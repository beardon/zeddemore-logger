const assert = require('node:assert/strict');
const test = require('node:test');
const winston = require('winston');
const Controller = require('../dist/cjs/ZeddemoreLoggerController.js').default;

test('controller without a logger leaves its logging methods as no-ops', () => {
    const controller = new Controller();
    assert.equal(controller.hasWinstonLogger, false);
    assert.equal(controller.logger, null);
    assert.equal(controller.child({ id: 'request' }), undefined);
    assert.equal(controller.log({ level: 'info', message: 'message' }), undefined);
    for (const level of [ 'error', 'warn', 'info', 'http', 'ldap', 'verbose', 'debug', 'silly' ]) {
        assert.equal(typeof controller[ level ], 'function');
        assert.equal(controller[ level ]('message', { id: 'request' }), undefined);
    }
});

test('assigning a Winston logger enables previously unconfigured level methods', () => {
    const controller = new Controller();
    const logger = winston.createLogger({ silent: true });
    const calls = [];
    logger.info = function(...args) { calls.push({ receiver: this, args }); };
    controller.info('not logged');
    controller.logger = logger;
    controller.info('logged', { id: 'request' });
    assert.deepEqual(calls, [ { receiver: logger, args: [ 'logged', { id: 'request' } ] } ]);
    assert.equal(controller.ldap('unsupported level'), undefined);
});

test('level functions forward to the current Winston method', () => {
    const logger = winston.createLogger({ silent: true });
    const controller = new Controller({ logger });
    let captured;
    logger.info = function(...args) {
        captured = { receiver: this, args };
    };
    controller.info('message', { id: 'request' });
    assert.equal(captured.receiver, logger);
    assert.deepEqual(captured.args, [ 'message', { id: 'request' } ]);
    assert.equal(controller.ldap('message'), undefined);
    assert.equal(controller.hasWinstonLogger, true);
    assert.ok(controller.child({ id: 'request' }) instanceof winston.Logger);
    controller.logger = null;
    assert.equal(controller.logger, logger);
});
