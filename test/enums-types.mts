import { doesEnumInclude, httpMethods, winstonLogLevels } from '../dist/types/esm/enums.js';

const containsMethod: boolean = doesEnumInclude(httpMethods, 'GET');
const containsLevel: boolean = doesEnumInclude(winstonLogLevels, 1);
void [ containsMethod, containsLevel ];

// @ts-expect-error Enum sets must be objects.
doesEnumInclude(123, 'GET');
