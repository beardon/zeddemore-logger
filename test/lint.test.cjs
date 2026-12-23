const assert = require('node:assert/strict');
const test = require('node:test');
const { ESLint } = require('eslint');

test('lint configuration checks TypeScript and JavaScript', async () => {
    const eslint = new ESLint();
    const [ valid ] = await eslint.lintText(
        'const entries: string[] = [ ];\nentries.forEach((value: string) => console.log(value));\n',
        { filePath: 'src/__lint_probe__.ts' },
    );
    assert.equal(valid.errorCount, 0);

    const [ invalid ] = await eslint.lintText(
        'debugger;\nconst message: string = "hello";\n',
        { filePath: 'src/__lint_probe__.ts' },
    );
    assert.ok(invalid.messages.some((message) => message.ruleId === 'no-debugger'));
    assert.ok(invalid.messages.some((message) => message.ruleId === '@stylistic/quotes'));

    const [ javascript ] = await eslint.lintText('missingGlobal();\n', { filePath: 'scripts/__lint_probe__.cjs' });
    assert.ok(javascript.messages.some((message) => message.ruleId === 'no-undef'));
    assert.equal(await eslint.isPathIgnored('dist/example.js'), true);
});

test('lint fixes array and object spacing without changing unrelated brackets', async () => {
    const eslint = new ESLint({ fix: true });
    const [ result ] = await eslint.lintText(
        'const entries = [1];\nconst item = {value: 1};\nconst empty = [];\nconst pair: [string, number] = [ \'x\', 1 ];\nfunction use(value: string) { return value; }\n',
        { filePath: 'src/__lint_probe__.ts' },
    );
    assert.equal(result.errorCount, 0);
    assert.match(result.output, /entries = \[ 1 \]/);
    assert.match(result.output, /item = \{ value: 1 \}/);
    assert.match(result.output, /empty = \[\]/);
    assert.match(result.output, /pair: \[string, number\]/);
    assert.match(result.output, /use\(value: string\)/);
});
