const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { version } = require('../package.json');

const script = path.join(__dirname, '..', 'scripts', 'check-release-tag.cjs');

function checkTag(refType, refName, scriptPath = script) {
    return spawnSync(process.execPath, [ scriptPath ], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_REF_TYPE: refType, GITHUB_REF_NAME: refName },
    });
}

test('release tag must match the package version', () => {
    const result = checkTag('tag', `v${ version }`);
    assert.equal(result.status, 0, result.stderr);
});

test('release tag check rejects mismatched tags and branch refs', () => {
    for (const [ refType, refName ] of [ [ 'tag', 'v0.0.0-unmatched' ], [ 'branch', `v${ version }` ], [ '', '' ] ]) {
        const result = checkTag(refType, refName);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /Publishing requires tag/);
        assert.equal(result.stdout, '');
    }
});

test('release tags select the default channel for stable versions and next for prereleases', (t) => {
    const fixture = mkdtempSync(path.join(os.tmpdir(), 'zeddemore-release-'));
    t.after(() => rmSync(fixture, { recursive: true, force: true }));
    mkdirSync(path.join(fixture, 'scripts'));
    const fixtureScript = path.join(fixture, 'scripts', 'check-release-tag.cjs');
    copyFileSync(script, fixtureScript);

    for (const [ releaseVersion, channel ] of [
        [ '3.0.0', 'default' ],
        [ '3.0.0+build-1', 'default' ],
        [ '3.1.0-beta.1', 'next' ],
        [ '3.1.0-rc.2+build-1', 'next' ],
    ]) {
        writeFileSync(path.join(fixture, 'package.json'), JSON.stringify({ version: releaseVersion }));
        const result = checkTag('tag', `v${ releaseVersion }`, fixtureScript);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout.trim(), channel);
    }
});
