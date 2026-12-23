// Copyright (c) 2026 by Beardon Services, Inc.

import _ from 'lodash';

function parseIpAddress(ipAddress: string): string | null {
    const ipChain = (_.isString(ipAddress) && !!ipAddress.trim().length) ? ipAddress.split(',').map((ip) => ip.trim()) : [ ];
    return !!ipChain.length ? ipChain[ 0 ] : null;
}

export {
    parseIpAddress,
};
