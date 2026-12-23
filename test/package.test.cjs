const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { Writable } = require('node:stream');
const test = require('node:test');
const winston = require('winston');

async function exercise(api) {
    assert.equal(api.logLevelIdToWinstonLogLevelName, api.winstonLogLevelIdName);
    assert.equal(api.winstonLogLevelIdToName, api.winstonLogLevelIdName);
    assert.equal(api.writeAxiosLog, api.writeAxiosResponseLog);
    assert.equal(api.winstonLogLevelIdName(api.enums.winstonLogLevels.INFO), 'info');

    let output = '';
    const stream = new Writable({
        write(chunk, encoding, callback) {
            output += chunk.toString();
            callback();
        },
    });
    const transport = new winston.transports.Stream({ stream });
    const logger = api.log({ colorize: false, doConsoleLog: false, winstonTransports: [ transport ] });
    logger.info('dual module test');
    assert.match(output, /dual module test/);
    assert.equal(api.log({ logger }), logger);
    const app = Object.getOwnPropertyDescriptor(globalThis, 'app');
    try {
        globalThis.app = { locals: { logger } };
        assert.equal(api.log(), logger);
    } finally {
        if (app) Object.defineProperty(globalThis, 'app', app);
        else delete globalThis.app;
    }
    assert.equal(new api.ZeddemoreLogger().logger.hasWinstonLogger, true);

    const startupLogger = new api.ZeddemoreLogger({ colorize: true, doConsoleLog: false });
    let startupMessage;
    startupLogger.log = () => (message) => { startupMessage = message; };
    startupLogger.logServerStartup({ showListening: false, showPackages: false, showRoutes: false, showUrl: false });
    assert.match(startupMessage, /Server is/);
}

test('CommonJS package entry', async () => {
    await exercise(require('zeddemore-logger'));
});

test('ESM package entry', async () => {
    const api = await import('zeddemore-logger');
    assert.equal(api.default.log, api.log);
    await exercise(api);
});

test('ESM and CommonJS reuse controllers and built-in transport levels', async () => {
    const cjs = require('zeddemore-logger');
    const esm = await import('zeddemore-logger');
    for (const [ source, target ] of [ [ cjs, esm ], [ esm, cjs ] ]) {
        const controller = source.log({ logLevel: 'warn' });
        const targetInstance = new target.ZeddemoreLogger({ logger: controller, doConsoleLog: false });
        assert.equal(target.log({ logger: controller }), controller);
        assert.equal(target.log({ user: { logger: controller } }), controller);
        assert.equal(targetInstance.logger, controller);
        targetInstance.logLevel = 'debug';
        assert.equal(controller.logger.level, 'debug');
        assert.equal(controller.logger.transports[ 0 ].level, 'debug');
        const app = Object.getOwnPropertyDescriptor(globalThis, 'app');
        try {
            globalThis.app = { locals: { logger: controller } };
            assert.equal(target.log(), controller);
        } finally {
            if (app) Object.defineProperty(globalThis, 'app', app);
            else delete globalThis.app;
        }
    }
});

test('mixed-build request and Morgan middleware share request context', async (t) => {
    const cjs = require('zeddemore-logger');
    const esm = await import('zeddemore-logger');
    for (const [ source, target ] of [ [ cjs, esm ], [ esm, cjs ] ]) {
        const messages = [];
        function controller(context) {
            const stream = new Writable({
                write(chunk, encoding, callback) {
                    messages.push({ context, text: chunk.toString() });
                    callback();
                },
            });
            return source.log({
                colorize: false,
                doConsoleLog: false,
                logLevel: 'http',
                transports: [ new winston.transports.Stream({ stream }) ],
            });
        }
        const requestController = controller('request');
        const userController = controller('user');
        const sourceLogger = new source.ZeddemoreLogger({ doConsoleLog: false });
        sourceLogger.createRequestLogger = () => requestController;
        const targetLogger = new target.ZeddemoreLogger({ colorize: false, doConsoleLog: false, logLevel: 'http' });
        const morgan = targetLogger.morganMiddleware();
        const server = http.createServer((req, res) => {
            req.get = req.header = (name) => req.headers[ name.toLowerCase() ];
            res.locals = {};
            res.header = (name, value) => res.setHeader(name, value);
            res.get = (name) => res.getHeader(name);
            sourceLogger.requestLoggerMiddleware(req, res, () => {
                if (req.url === '/authenticated') req.user = { username: 'alice', logger: userController };
                morgan(req, res, () => res.end('ok'));
            });
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
        for (const path of [ '/anonymous', '/authenticated' ]) {
            await new Promise((resolve, reject) => {
                http.get({ host: '127.0.0.1', port: server.address().port, path }, (res) => {
                    res.resume();
                    res.on('end', resolve);
                }).on('error', reject);
            });
        }
        assert.deepEqual(messages.map((message) => message.context), [ 'request', 'user' ]);
        assert.match(messages[ 0 ].text, /GET \/anonymous/);
        assert.match(messages[ 1 ].text, /GET \/authenticated/);
    }
});

test('legacy CommonJS subpaths remain available', () => {
    const api = require('zeddemore-logger');
    assert.equal(require('zeddemore-logger/lib/ZeddemoreLogger'), api.ZeddemoreLogger);
    assert.equal(require('zeddemore-logger/lib/ZeddemoreLogger.js'), api.ZeddemoreLogger);
    assert.equal(require('zeddemore-logger/lib/logging').winstonLogLevelIdName, api.winstonLogLevelIdName);
    assert.ok(require('zeddemore-logger/lib/mappings/log_mappings.js').logLevelMap);
});

test('legacy CommonJS subpaths support ESM imports', async () => {
    const api = require('zeddemore-logger');
    const logger = await import('zeddemore-logger/lib/ZeddemoreLogger.js');
    const logging = await import('zeddemore-logger/lib/logging.js');
    const defaults = await import('zeddemore-logger/lib/defaults');
    const entry = await import('zeddemore-logger/lib/zeddemore-logger');
    assert.equal(logger.default, api.ZeddemoreLogger);
    assert.equal(logging.winstonLogLevelIdName, api.winstonLogLevelIdName);
    assert.equal(defaults.default.winstonLogLevelName, 'info');
    assert.equal(entry.default.log, api.log);
});
