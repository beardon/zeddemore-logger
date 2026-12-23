// Copyright (c) 2025-2026 by Beardon Services, Inc.

import _ from 'lodash';

import * as enums from './enums.js';
import { httpStatusCodeGroupMap } from './mappings/http_mappings.js';

const { httpStatusCodeGroups: hscg } = enums;

type StatusCode = number | string | null | undefined;

function areHeadersSent(res: { headersSent?: boolean; _header?: unknown }): boolean {
    return typeof res.headersSent === 'boolean' ? res.headersSent : Boolean(res._header);
}

function isResponseFailure(statusCode: StatusCode, disregardStatusCodes: readonly StatusCode[] = [ ]): boolean {
    if (_.isArray(disregardStatusCodes) && disregardStatusCodes.includes(statusCode)) return false;
    return isResponseStatusCodeClientError(statusCode) || isResponseStatusCodeServerError(statusCode);
}

function isResponseStatusCodeClientError(statusCode: StatusCode): boolean {
    return isResponseStatusCodeInGroup(statusCode, hscg.CLIENT_ERROR);
}

function isResponseStatusCodeInformational(statusCode: StatusCode): boolean {
    return isResponseStatusCodeInGroup(statusCode, hscg.INFORMATIONAL);
}

function isResponseStatusCodeInGroup(statusCode: StatusCode, group: number): boolean {
    if (!statusCode || !group) return false;
    const httpStatusCodeGroupMapEntry = _.find(httpStatusCodeGroupMap, { group });
    if (!httpStatusCodeGroupMapEntry) return false;
    return httpStatusCodeGroupMapEntry.range.includes(+statusCode);
}

function isResponseStatusCodeRedirection(statusCode: StatusCode): boolean {
    return isResponseStatusCodeInGroup(statusCode, hscg.REDIRECTION);
}

function isResponseStatusCodeServerError(statusCode: StatusCode): boolean {
    return isResponseStatusCodeInGroup(statusCode, hscg.SERVER_ERROR);
}

function isResponseStatusCodeSuccessful(statusCode: StatusCode): boolean {
    return isResponseStatusCodeInGroup(statusCode, hscg.SUCCESSFUL);
}

function isResponseSuccessful(statusCode: StatusCode): boolean {
    return isResponseStatusCodeSuccessful(statusCode) || isResponseStatusCodeRedirection(statusCode) || isResponseStatusCodeInformational(statusCode);
}

export {
    areHeadersSent,
    isResponseFailure,
    isResponseSuccessful,
};
