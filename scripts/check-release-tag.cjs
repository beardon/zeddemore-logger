const { version } = require('../package.json');

const expectedTag = `v${ version }`;
const { GITHUB_REF_NAME: refName, GITHUB_REF_TYPE: refType } = process.env;

if (refType !== 'tag' || refName !== expectedTag) {
    console.error(`Publishing requires tag ${ expectedTag }; received ${ refType || 'unknown ref' } ${ refName || '(missing)' }.`);
    process.exitCode = 1;
} else {
    const releaseVersion = version.split('+', 1)[ 0 ];
    console.log(releaseVersion.includes('-') ? 'next' : 'default');
}
