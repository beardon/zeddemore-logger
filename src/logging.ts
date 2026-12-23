// Copyright (c) 2025-2026 by Beardon Services, Inc.

import _ from 'lodash';

import defaults from './defaults.js';
import * as enums from './enums.js';
import { logLevelMap, transportMap } from './mappings/log_mappings.js';

const { doesEnumInclude } = enums;

function isMorganFormat(format: string): boolean {
    return doesEnumInclude(enums.morganFormats, format);
}

function isWinstonFormat(format: string): boolean {
    return doesEnumInclude(enums.winstonFormats, format);
}

function isWinstonLogLevel(level: number | string): boolean {
    if (!_.isInteger(level) && (!_.isString(level) || !level.length)) return false;
    if (_.isNumber(level)) return isWinstonLogLevelId(level);
    if (_.isString(level)) return isWinstonLogLevelName(level);
    return false;
}

function isWinstonLogLevelId(id: number): boolean {
    if (!_.isInteger(id)) return false;
    return !!(_.find(logLevelMap, { winstonLevel: id }))
}

function isWinstonLogLevelName(name: string): boolean {
    if (!_.isString(name)) return false;
    return !!(_.find(logLevelMap, { winstonName: name }))
}

function isWinstonTransport(winstonTransport: string): boolean {
    return doesEnumInclude(enums.winstonTransports, winstonTransport);
}

function transportLogLevelType(transport: string): string {
    if (!isWinstonTransport(transport)) return defaults.logLevelType;
    const transportEntry =  _.find(transportMap, { transport });
    return (transportEntry ? transportEntry.type : null) || defaults.logLevelType;
}

/**
 * Convert a Winston log level ID to a name
 */
function winstonLogLevelIdName(levelId: number): string {
    if (!isWinstonLogLevelId(levelId)) return defaults.winstonLogLevelName;
    const logLevelEntry =  _.find(logLevelMap, { winstonLevel: levelId });
    return (logLevelEntry ? logLevelEntry.winstonName : null) || defaults.winstonLogLevelName;
}

/**
 * Convert a Winston log level to a name
 */
function winstonLogLevelName(logLevel: number | string): string {
    if (!isWinstonLogLevel(logLevel)) return defaults.winstonLogLevelName;
    if (_.isString(logLevel)) return logLevel;
    return winstonLogLevelIdName(logLevel);
}

/**
 * Monkey patch console to allow unlimited depth with `console.dirp`
 */
function monkeyPatchConsole(methodNames: string | string[] = [ defaults.consoleDirExtensionMethodName ], colors: boolean = defaults.consoleDirExtensionColors, depth: number | null = defaults.consoleDirExtensionDepth, showHidden: boolean = defaults.consoleDirExtensionShowHidden): void {
    if (!_.isArray(methodNames)) methodNames = [ methodNames ];
    const _colors = _.isBoolean(colors) ? colors : defaults.consoleDirExtensionColors;
    const _depth = _.isInteger(depth) ? depth : defaults.consoleDirExtensionDepth;
    const _showHidden = _.isBoolean(showHidden) ? showHidden : defaults.consoleDirExtensionShowHidden;
    const extendedConsole = console as typeof console & Record<string, unknown>;
    for (const methodName of methodNames) {
        if (!!extendedConsole[ methodName ]) continue;
        extendedConsole[ methodName ] = function(...args: unknown[]) {
            console.dir(args, { colors: _colors, depth: _depth, showHidden: _showHidden });
        };
    }
}

export {
    isMorganFormat,
    isWinstonFormat,
    isWinstonLogLevel,
    isWinstonLogLevelId,
    isWinstonTransport,
    monkeyPatchConsole,
    transportLogLevelType,
    winstonLogLevelIdName,
    winstonLogLevelName,
};
