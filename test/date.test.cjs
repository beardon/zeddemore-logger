const assert = require('node:assert/strict');
const test = require('node:test');
const { DateTime, Settings } = require('luxon');
const { convertMilliseconds, durationConverted } = require('../dist/cjs/date.js');

test('durationConverted accepts numeric timestamps and epoch zero', () => {
    assert.equal(durationConverted(0, 0), '0.00ms');
    assert.equal(durationConverted(0, 1000), '1.00s');
    assert.equal(durationConverted(1000, 0), '-1000.00ms');
    assert.equal(durationConverted(-1000, 0), '1.00s');
    assert.equal(durationConverted(DateTime.fromMillis(0), 1500, { digits: 1 }), '1.5s');
    assert.equal(durationConverted(0, DateTime.fromMillis(2000), { digits: 0 }), '2s');
});

test('durationConverted preserves current-time fallback and rejects invalid starts', (t) => {
    const previousNow = Settings.now;
    Settings.now = () => 10000;
    t.after(() => { Settings.now = previousNow; });
    const invalid = DateTime.invalid('invalid date');
    for (const end of [ undefined, null, NaN, Infinity, invalid ]) {
        assert.equal(durationConverted(0, end), '10.00s');
    }
    for (const start of [ null, NaN, Infinity, invalid ]) {
        assert.equal(durationConverted(start, 0), null);
    }
});

test('duration formatting uses valid precision and defaults invalid values to two digits', () => {
    for (const digits of [ -1, 101, Infinity, -Infinity, NaN, 1.5, '2', null, undefined ]) {
        assert.equal(convertMilliseconds(1250, { digits }), '1.25s');
        assert.equal(durationConverted(0, 1250, { digits }), '1.25s');
    }
    assert.equal(convertMilliseconds(1000, { digits: 0 }), '1s');
    assert.equal(durationConverted(0, 1000, { digits: 100 }), `1.${ '0'.repeat(100) }s`);
    assert.equal(convertMilliseconds(1000, { digits: 101, spaced: true }), '1.00 s');
});
