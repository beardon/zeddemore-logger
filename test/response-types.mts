import type { ServerResponse } from 'node:http';
import { areHeadersSent, isResponseFailure, isResponseSuccessful } from '../dist/types/esm/response.js';

declare const res: ServerResponse;
const headersSent: boolean = areHeadersSent(res);
const failure: boolean = isResponseFailure('500', [ 404, '500' ] as const);
const successful: boolean = isResponseSuccessful(200);
isResponseSuccessful(null);
void [ headersSent, failure, successful ];

// @ts-expect-error Status codes must be strings or numbers when present.
isResponseSuccessful(true);
// @ts-expect-error A response object is required.
areHeadersSent(null);
