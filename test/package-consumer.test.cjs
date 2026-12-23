const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { copyFileSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const npmCli = process.env.npm_execpath || (process.platform === 'win32'
    ? path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js') : null);
const tsc = path.resolve(path.dirname(require.resolve('typescript')), '..', 'bin', 'tsc');

function run(command, args, cwd) {
    return execFileSync(command, args, {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, NODE_PATH: '' },
        timeout: 120000,
    });
}

function npm(args, cwd) {
    return npmCli ? run(process.execPath, [ npmCli, ...args ], cwd) : run('npm', args, cwd);
}

test('packed package works in an isolated ESM, CommonJS, and TypeScript consumer', { timeout: 180000 }, (t) => {
    const consumer = mkdtempSync(path.join(os.tmpdir(), 'zeddemore-consumer-'));
    t.after(() => rmSync(consumer, { recursive: true, force: true }));

    const [ pack ] = JSON.parse(npm([ 'pack', '--ignore-scripts', '--json', '--pack-destination', consumer ], root));
    for (const file of [ 'README.md', 'LICENSE', 'CONTRIBUTING.md', 'CHANGELOG.md', 'MIGRATING.md', 'SECURITY.md' ]) {
        assert.ok(pack.files.some((entry) => entry.path === file), `${ file } is missing from the package`);
    }

    writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({ private: true }));
    npm([
        'install',
        path.join(consumer, pack.filename),
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--no-package-lock',
        '--prefer-offline',
    ], consumer);

    writeFileSync(path.join(consumer, 'consumer.cjs'), `
const assert = require('node:assert/strict');
const api = require('zeddemore-logger');
const LegacyLogger = require('zeddemore-logger/lib/ZeddemoreLogger');
assert.equal(LegacyLogger, api.ZeddemoreLogger);
assert.equal(typeof new api.ZeddemoreLogger({ doConsoleLog: false }).logger.info, 'function');
`);
    writeFileSync(path.join(consumer, 'consumer.mjs'), `
import assert from 'node:assert/strict';
import api, { ZeddemoreLogger } from 'zeddemore-logger';
import LegacyLogger from 'zeddemore-logger/lib/ZeddemoreLogger.js';
assert.equal(api.ZeddemoreLogger, ZeddemoreLogger);
assert.equal(typeof LegacyLogger, 'function');
assert.equal(typeof new ZeddemoreLogger({ doConsoleLog: false }).logger.info, 'function');
`);
    run(process.execPath, [ 'consumer.cjs' ], consumer);
    run(process.execPath, [ 'consumer.mjs' ], consumer);

    for (const file of [ 'esm.mts', 'cjs.cts', 'tsconfig.json' ]) {
        copyFileSync(path.join(__dirname, file), path.join(consumer, file));
    }
    run(process.execPath, [ tsc, '-p', 'tsconfig.json' ], consumer);
});
