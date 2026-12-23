const { cpSync, mkdirSync, readdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

writeFileSync('dist/esm/package.json', '{ "type": "module" }\n');
cpSync('dist/types/cjs', 'dist/types/esm', { recursive: true });
writeFileSync('dist/types/esm/package.json', '{ "type": "module" }\n');

function writeLegacyEntries(directory = '') {
    for (const entry of readdirSync(path.join('dist/cjs', directory), { withFileTypes: true })) {
        const relative = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            writeLegacyEntries(relative);
            continue;
        }
        if (!entry.name.endsWith('.js')) continue;
        const destination = path.join('dist/legacy', relative);
        const target = path.relative(path.dirname(destination), path.join('dist/cjs', relative)).replace(/\\/g, '/');
        const defaultExport = [ 'defaults.js', 'ZeddemoreBase.js', 'ZeddemoreLogger.js', 'ZeddemoreLoggerController.js' ].includes(entry.name);
        const declarationTarget = path.relative(path.dirname(destination), path.join('dist/types/cjs', relative)).replace(/\\/g, '/');
        const declarationImport = declarationTarget.startsWith('.') ? declarationTarget : './' + declarationTarget;
        mkdirSync(path.dirname(destination), { recursive: true });
        writeFileSync(destination, `module.exports = require('${target.startsWith('.') ? target : './' + target}')${defaultExport ? '.default' : ''};\n`);
        const declaration = defaultExport
            ? `import value from '${declarationImport}';\nexport = value;\n`
            : `import value = require('${declarationImport}');\nexport = value;\n`;
        writeFileSync(destination.replace(/\.js$/, '.d.ts'), declaration);
    }
}

writeLegacyEntries();
