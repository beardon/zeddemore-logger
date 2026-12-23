import { parseIpAddress } from '../dist/types/esm/ip_address.js';

const address: string | null = parseIpAddress('192.0.2.1, 192.0.2.2');
void address;

// @ts-expect-error IP addresses must be strings.
parseIpAddress(undefined);
// @ts-expect-error IP addresses must be strings.
parseIpAddress(null);
// @ts-expect-error IP addresses must be strings when present.
parseIpAddress(123);
// @ts-expect-error Missing or invalid input can produce null.
const required: string = parseIpAddress('');
void required;
