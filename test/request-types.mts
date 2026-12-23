import { extractToken, getRequestIpAddress, getRequestResponseTime, isRequestOfMethod, parseRequest, parseRequestIpAddress } from '../dist/types/esm/request.js';

const request = {
    body: { ipAddress: '192.0.2.1', uptime: 10 },
    ip: '198.51.100.7',
    header: (_name: string): string | undefined => undefined,
    get: (_name: string): string | undefined => undefined,
    socket: { remoteAddress: '192.0.2.2' },
};
const ip: string | null | undefined = parseRequest(request).ipAddress;
const rawIp: string | null = getRequestIpAddress(request);
const displayIp: string | null = parseRequestIpAddress(request);
const token: unknown = extractToken({ ...request, query: { token: [ 'one', 'two' ] } });
const elapsed: number | null = getRequestResponseTime({ _startAt: [ 1, 0 ] }, { _startAt: [ 2, 0 ] });
const matches: boolean = isRequestOfMethod({ method: 'GET' }, [ 'GET', 'POST' ]);
void [ ip, rawIp, displayIp, token, elapsed, matches ];

// @ts-expect-error Methods must be strings or arrays of strings.
isRequestOfMethod({ method: 'GET' }, 123);
// @ts-expect-error Timing values must be numeric tuples.
getRequestResponseTime({ _startAt: [ 'one', 'two' ] }, { });
