// Copyright (c) 2025-2026 by Beardon Services, Inc.

import _ from 'lodash';

import * as enums from './enums.js';
import { parseIpAddress } from './ip_address.js';

const { httpRequestHeaders: rqh } = enums;

type RequestBody = {
    agent?: unknown;
    applicationVersion?: unknown;
    client?: unknown;
    ipAddress?: unknown;
    language?: unknown;
    osVersion?: unknown;
    sessionId?: unknown;
    uptime?: unknown;
};

type RequestHeaders = {
    header(name: string): string | undefined;
};

type RequestAddressData = {
    ip?: string;
    socket?: { remoteAddress?: string };
};

type RequestData = RequestHeaders & RequestAddressData & {
    body?: RequestBody | null;
    get(name: string): string | undefined;
};

type RequestTiming = { _startAt?: readonly [ number, number ] | null };

type ParsedRequest = {
    acceptLanguage?: unknown;
    client?: unknown;
    clientVersion?: unknown;
    ipAddress?: string | null;
    sessionAge?: unknown;
    sessionId?: unknown;
    userAgent?: unknown;
};

function extractToken(req: RequestHeaders & { query?: { token?: unknown } | null }): unknown {
    let token: unknown;
    const authHeader = req.header(rqh.AUTHORIZATION);
    if (authHeader && authHeader.startsWith(`${ rqh.BEARER_PREFIX } `)) {
        token = req.header(rqh.AUTHORIZATION)!.split(' ')[ 1 ];
    } else if (req.query && req.query.token) {
        token = req.query.token;
    }
    return token;
}

function getRequestResponseTime(req: RequestTiming, res: RequestTiming): number | null {
    if (!req._startAt || !res._startAt) return null;
    return (res._startAt[ 0 ] - req._startAt[ 0 ]) * 1e3 + (res._startAt[ 1 ] - req._startAt[ 1 ]) * 1e-6;
}

function isRequestOfMethod(req: { method?: string } | null | undefined, method: string | string[]): boolean {
    const methods = _.isArray(method) ? method : [ method ];
    if (!req || !req.method || _.isEmpty(methods)) return false;
    return methods.includes(req.method);
}

function parseRequest(req: RequestData | null | undefined): ParsedRequest {
    if (!req) return { };
    const body = req.body || { };
    return {
        acceptLanguage: parseRequestAcceptLanguage(req),
        client: body.client || null,
        clientVersion: body.applicationVersion || null,
        ipAddress: parseRequestIpAddress(req),
        sessionAge: body.uptime || 0,
        sessionId: body.sessionId || null,
        userAgent: parseRequestUserAgent(req),
    };
}

function parseRequestAcceptLanguage(req: RequestData): unknown {
    const body = req.body || { };
    return body.language || req.header(rqh.ACCEPT_LANGUAGE);
}

function getRequestIpAddress(req: RequestAddressData): string | null {
    const parseOptionalIpAddress = (address: unknown): string | null => _.isString(address) ? parseIpAddress(address) : null;
    return parseOptionalIpAddress(req.ip) || parseOptionalIpAddress(req.socket?.remoteAddress);
}

function parseRequestIpAddress(req: RequestAddressData): string | null {
    const LOCALHOST_IPS = [ '127.0.0.1', '::1' ];
    const requestIpAddress = getRequestIpAddress(req);
    return requestIpAddress && LOCALHOST_IPS.includes(requestIpAddress) ? 'localhost' : requestIpAddress;
}

function parseRequestUserAgent(req: RequestData): unknown {
    const body = req.body || { };
    return body.agent || body.osVersion || req.get(rqh.USER_AGENT);
}

export {
    extractToken,
    getRequestIpAddress,
    getRequestResponseTime,
    isRequestOfMethod,
    parseRequest,
    parseRequestIpAddress,
};
