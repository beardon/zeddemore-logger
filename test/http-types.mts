import { extractHttpVerb } from '../dist/types/esm/http.js';

const verb: string | null = extractHttpVerb('GET /');
void verb;

// @ts-expect-error Messages must be strings.
extractHttpVerb(123);

// @ts-expect-error Invalid or incomplete input can produce null.
const required: string = extractHttpVerb('GET');
void required;
