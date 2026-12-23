import {
    chalkHex,
    chalkHttpStatuses,
    chalkHttpVerbs,
    chalkTarget,
    stringToIdempotentHexColor,
    stripChalk,
} from '../dist/types/esm/color.js';

const hex: string = chalkHex('#ffffff', 'fg', 'text');
const status: string | number = chalkHttpStatuses(404);
const verb: string = chalkHttpVerbs('GET', null, true);
const target: string = chalkTarget('text', { format: 'ansi', fore: 31 });
const color: string | number = stringToIdempotentHexColor('', false);
const plain: string = stripChalk(hex);
void [ status, verb, target, color, plain ];

// @ts-expect-error Hex colors must be strings.
chalkHex(123, 'fg', 'text');
// @ts-expect-error Status codes must be numeric.
chalkHttpStatuses('404');
// @ts-expect-error RGB components must be numeric.
chalkTarget('text', { format: 'rgb', fore: { r: 'red', g: 0, b: 0 } });
