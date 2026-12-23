import { DateTime } from 'luxon';
import { convertFechaDateFormatToLuxon, convertMilliseconds, durationConverted } from '../dist/types/esm/date.js';

const format: string | null = convertFechaDateFormatToLuxon('YYYY-MM-DD');
const duration: string = convertMilliseconds(1000, { digits: 0, spaced: true });
const legacyDuration: string = convertMilliseconds(1000, 2);
const difference: string | null = durationConverted(DateTime.now(), DateTime.now(), { digits: 1 });
durationConverted(1000, null);
durationConverted(0, 1000);
void [ format, duration, legacyDuration, difference ];

// @ts-expect-error Milliseconds must be numeric.
convertMilliseconds('1000');
// @ts-expect-error Date inputs must be milliseconds or Luxon DateTime instances.
durationConverted('2026-01-01');
// @ts-expect-error Decimal precision must be numeric.
convertMilliseconds(1000, { digits: '2' });
