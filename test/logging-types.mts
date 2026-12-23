import {
    isMorganFormat,
    isWinstonLogLevel,
    isWinstonLogLevelId,
    monkeyPatchConsole,
    transportLogLevelType,
    winstonLogLevelIdName,
    winstonLogLevelName,
} from '../dist/types/esm/logging.js';

const value: number | string = 'info';
const isLevel: boolean = isWinstonLogLevel(value);
void isLevel;
winstonLogLevelName('info');
const id: number = 2;
if (isWinstonLogLevelId(id)) {
    winstonLogLevelIdName(id);
}
isMorganFormat('dev');
transportLogLevelType('console');
monkeyPatchConsole([ 'inspect' ], true, null, false);

// @ts-expect-error Log levels must be strings or numbers.
winstonLogLevelName(true);
// @ts-expect-error Format names must be strings.
isMorganFormat(null);
// @ts-expect-error Depth must be numeric or null.
monkeyPatchConsole('inspect', true, 'deep');
