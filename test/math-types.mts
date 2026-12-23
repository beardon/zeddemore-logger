import { convertBytes, objectBytes, round } from '../dist/types/esm/math.js';

const size: string | null = convertBytes(1024, { useBinaryUnits: true, decimals: 1 });
const bytes: number = objectBytes({ name: 'example' });
const rounded: number = round(1.25, 1);
void [ size, bytes, rounded ];

// @ts-expect-error Byte counts must be numeric.
convertBytes('1024');
// @ts-expect-error Rounding requires a number.
round('1.25');
