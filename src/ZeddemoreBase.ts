// Copyright (c) 2025-2026 by Beardon Services, Inc.

import _ from 'lodash';
import chalk from 'chalk';
import { DateTime } from 'luxon';

import { convertFechaDateFormatToLuxon } from './date.js';
import defaults from './defaults.js';
import { isWinstonLogLevel, winstonLogLevelName } from './logging.js';
import { stringToIdempotentHexColor } from './color.js';

export type CustomCallerSetting = {
    caller: string;
    logPrefix?: string;
    color?: { fore?: string | null } | null;
};

export type LoggerUser = {
    clientId?: unknown;
    id?: unknown;
    ipAddress?: string;
    logger?: unknown;
    login?: string;
    logLevel?: number | string;
    username?: string;
};

export type UserContext = {
    locals?: { user?: object | null } | null;
    user?: object | null;
};

export type UserGetFunction = (req: UserContext, res: UserContext) => object | null | undefined;

export type ZeddemoreBaseOptions = {
    colorize?: boolean;
    contentLengthDigits?: number;
    customCallerSettings?: CustomCallerSetting[];
    defaultLabel?: string;
    displayCaller?: boolean;
    displayIpAddress?: boolean;
    displayRequestId?: boolean;
    forceLogLevel?: boolean;
    logLevel?: number | string;
    requestIdAttribute?: string;
    responseTimeDigits?: number;
    timestampFormat?: string;
    userGetFn?: UserGetFunction;
    userLogLevel?: number | string;
};

export type LogMetadata = {
    caller?: string | null;
    fullId?: string | null;
    id?: string | null;
    ip?: string | null;
    label?: string | null;
    ldap?: boolean;
    prefix?: string | null;
    raw?: boolean;
    subId?: string | null;
    target?: string | null;
    timestamp?: string | null;
    user?: string | null;
};

type StructuredMetadata = {
    caller: string | null;
    fullId: string;
    id: string | null;
    ip: string | null;
    isLdap: boolean;
    label: string | null;
    originalLabel: string | null;
    prefix: string | null;
    raw: boolean;
    subId: string | null;
    target: string | null;
    timestamp: string;
};

const requestLoggerPlaceholder = Symbol.for('zeddemore-logger.requestLoggerPlaceholder');

function isRequestLoggerPlaceholder(user: object | null | undefined): boolean {
    return !!user && Object.prototype.hasOwnProperty.call(user, requestLoggerPlaceholder)
        && (user as { [requestLoggerPlaceholder]?: unknown })[ requestLoggerPlaceholder ] === true
        && Reflect.ownKeys(user).every((key) => key === 'logger' || key === requestLoggerPlaceholder);
}

class ZeddemoreBase {

    #contentLengthDigits = defaults.contentLengthDigits;
    #defaultLabel: string | null = null;
    #displayCaller = true;
    #displayIpAddress = true;
    #displayRequestId = true;
    #colorize = true;
    #customCallerSettings: CustomCallerSetting[] = [ ];
    #defaultUserLogLevel: number | string = defaults.userLogLevel;
    #forceLogLevel = false;
    #logLevel = defaults.winstonLogLevelName;
    #requestIdAttribute = defaults.requestIdAttribute;
    #responseTimeDigits = defaults.responseTimeDigits;
    #timestampFormat = defaults.timestampFormat;
    #userGetFn: UserGetFunction | null = null;

    constructor(options?: ZeddemoreBaseOptions) {
        options = options || { };
        this.colorize = options.colorize;
        this.contentLengthDigits = options.contentLengthDigits;
        this.defaultLabel = options.defaultLabel || this.constructor.name;
        this.displayCaller = options.displayCaller;
        this.displayIpAddress = options.displayIpAddress;
        this.displayRequestId = options.displayRequestId;
        this.customCallerSettings = options.customCallerSettings;
        this.defaultUserLogLevel = options.userLogLevel;
        this.forceLogLevel = options.forceLogLevel;
        this.logLevel = options.logLevel;
        this.responseTimeDigits = options.responseTimeDigits;
        this.timestampFormat = options.timestampFormat;
        this.requestIdAttribute = options.requestIdAttribute;
        this.userGetFn = options.userGetFn;
    }

    get colorize(): boolean {
        return this.#colorize;
    }

    set colorize(doColorize: boolean | undefined) {
        if (_.isBoolean(doColorize)) this.#colorize = doColorize;
    }

    get contentLengthDigits(): number {
        return this.#contentLengthDigits;
    }

    set contentLengthDigits(digits: number | undefined) {
        if (typeof digits === 'number' && _.isInteger(digits) && (digits >= 0)) this.#contentLengthDigits = digits;
    }

    get defaultLabel(): string | null {
        return this.#defaultLabel;
    }

    set defaultLabel(label: string | undefined) {
        if (_.isString(label) && !!label.length) this.#defaultLabel = label;
    }

    get displayCaller(): boolean {
        return this.#displayCaller;
    }

    set displayCaller(doDisplay: boolean | undefined) {
        if (_.isBoolean(doDisplay)) this.#displayCaller = doDisplay;
    }

    get displayIpAddress(): boolean {
        return this.#displayIpAddress;
    }

    set displayIpAddress(doDisplay: boolean | undefined) {
        if (_.isBoolean(doDisplay)) this.#displayIpAddress = doDisplay;
    }

    get displayRequestId(): boolean {
        return this.#displayRequestId;
    }

    set displayRequestId(doDisplay: boolean | undefined) {
        if (_.isBoolean(doDisplay)) this.#displayRequestId = doDisplay;
    }

    get customCallerSettings(): CustomCallerSetting[] {
        return this.#customCallerSettings;
    }

    set customCallerSettings(settings: CustomCallerSetting[] | undefined) {
        if (_.isArray(settings)) this.#customCallerSettings = settings;
    }

    get defaultUserLogLevel(): number | string {
        return this.#defaultUserLogLevel;
    }

    set defaultUserLogLevel(level: number | string | undefined) {
        if (level !== undefined && isWinstonLogLevel(level)) this.#defaultUserLogLevel = winstonLogLevelName(level);
    }

    get forceLogLevel(): boolean {
        return this.#forceLogLevel;
    }

    set forceLogLevel(doForce: boolean | undefined) {
        if (_.isBoolean(doForce)) this.#forceLogLevel = doForce;
    }

    get logLevel(): string {
        return this.#logLevel;
    }

    set logLevel(level: number | string | undefined) {
        if (level !== undefined && isWinstonLogLevel(level)) this.#logLevel = winstonLogLevelName(level);
    }

    get logLevelName(): string {
        return winstonLogLevelName(this.logLevel);
    }

    get luxonTimestampFormat(): string {
        return convertFechaDateFormatToLuxon(this.timestampFormat) as string;
    }

    get responseTimeDigits(): number {
        return this.#responseTimeDigits;
    }

    set responseTimeDigits(digits: number | undefined) {
        if (typeof digits === 'number' && _.isInteger(digits) && (digits >= 0)) this.#responseTimeDigits = digits;
    }

    get requestIdAttribute(): string {
        return this.#requestIdAttribute;
    }

    set requestIdAttribute(attribute: string | undefined) {
        if (_.isString(attribute) && !!attribute.length) this.#requestIdAttribute = attribute;
    }

    get timestamp(): string {
        return DateTime.now().toFormat(this.luxonTimestampFormat);
    }

    get timestampFormat(): string {
        return this.#timestampFormat;
    }

    set timestampFormat(format: string | undefined) {
        if (_.isString(format) && !!format.length) this.#timestampFormat = format;
    }

    get userGetFn(): UserGetFunction {
        return this.#userGetFn || this.#defaultUserGetFn;
    }

    set userGetFn(fn: UserGetFunction | undefined) {
        if (_.isFunction(fn)) this.#userGetFn = fn;
    }

    get values() {
        return {
            contentLengthDigits: this.contentLengthDigits,
            defaultLabel: this.defaultLabel,
            displayCaller: this.displayCaller,
            displayIpAddress: this.displayIpAddress,
            colorize: this.colorize,
            customCallerSettings: this.customCallerSettings,
            defaultUserLogLevel: this.defaultUserLogLevel,
            forceLogLevel: this.forceLogLevel,
            logLevel: this.logLevel,
            requestIdAttribute: this.requestIdAttribute,
            responseTimeDigits: this.responseTimeDigits,
            timestampFormat: this.timestampFormat,
            userGetFn: this.userGetFn,
        };
    }

    get winstonTimestampFormat(): string {
        return this.timestampFormat;
    }

    /**
     * Build log message prefix
     */
    _buildLogMessagePrefix = (level?: string, metadata?: LogMetadata | null, colorize: boolean = this.colorize): string => {
        const structuredMetadata = this._structureMetadata(metadata);
        const callerDisplay = structuredMetadata.caller || structuredMetadata.ip;
        const idHexColor = colorize && structuredMetadata.id ? stringToIdempotentHexColor(structuredMetadata.id, true) as string : null;
        const callerHexColor = colorize ? this.#callerToHexColor(callerDisplay) : null;
        const parts: string[] = [ ];
        if (!!structuredMetadata.timestamp) parts.push(structuredMetadata.timestamp);
        if (!!structuredMetadata.label) parts.push(`[${ structuredMetadata.label }]`);
        if (!!level) parts.push(`${ level }:`);
        if (!!structuredMetadata.id && this.displayRequestId) {
            if (colorize) {
                parts.push(chalk.bold.hex(idHexColor!)(structuredMetadata.fullId));
            } else {
                parts.push(structuredMetadata.fullId);
            }
        }
        const callerParts: string[] = [ ];
        if (!!structuredMetadata.caller && this.displayCaller) {
            const customCallerSettings = _.find(this.customCallerSettings, { caller: structuredMetadata.caller });
            const logPrefix = customCallerSettings ? customCallerSettings.logPrefix : null;
            callerParts.push(logPrefix ? logPrefix + structuredMetadata.caller : structuredMetadata.caller);
        }
        if (!!structuredMetadata.ip && this.displayIpAddress) callerParts.push(structuredMetadata.ip);
        const fullCaller = callerParts.join('@');
        if (!!fullCaller) {
            if (colorize) {
                parts.push(`<${ chalk.underline.hex(callerHexColor!).bold(fullCaller) }>`);
            } else {
                parts.push(`<${ fullCaller }>`);
            }
        }
        if (!!structuredMetadata.prefix) parts.push(`[${ structuredMetadata.prefix }]`);
        return parts.join(' ').trim();
    }

    #callerToHexColor = (caller: string | null): string => {
        if (!caller) return defaults.colorConsoleWhiteHex;
        const customCallerSetting = _.find(this.customCallerSettings, { caller });
        if (customCallerSetting && customCallerSetting.color && customCallerSetting.color.fore) return customCallerSetting.color.fore;
        return stringToIdempotentHexColor(caller, true) as string;
    }

    /**
     * Get the user object from the request or response
     */
    #defaultUserGetFn(req: UserContext, res: UserContext): object | null {
        const reqLocalsUser = (_.isObject(req) && _.isObject(req.locals) && _.isObject(req.locals.user)) ? req.locals.user : null;
        const reqUser = (_.isObject(req) && _.isObject(req.user)) ? req.user : null;
        const resLocalsUser = (_.isObject(res) && _.isObject(res.locals) && _.isObject(res.locals.user)) ? res.locals.user : null;
        if (isRequestLoggerPlaceholder(resLocalsUser)) {
            return (isRequestLoggerPlaceholder(reqLocalsUser) ? null : reqLocalsUser) || reqUser || resLocalsUser;
        }
        return resLocalsUser || reqLocalsUser || reqUser || null;
    }

    protected _markRequestLoggerPlaceholder(user: object): void {
        Object.defineProperty(user, requestLoggerPlaceholder, { value: true });
    }

    protected _isRequestLoggerPlaceholder(user: object | null | undefined): boolean {
        return isRequestLoggerPlaceholder(user);
    }

    _getRequestId = (req: object | null | undefined): unknown => {
        if (!req) return null;
        return (req as Record<string, unknown>)[ this.requestIdAttribute ];
    }

    _structureMetadata = (metadata?: LogMetadata | null): StructuredMetadata => {
        metadata = (_.isObject(metadata)) ? metadata : { };
        const id = metadata.id ? metadata.id.substring(0, 8) : null;
        const label = metadata.label || null;
        const subId = metadata.subId || null;
        const target = metadata.target || null;
        return {
            caller: metadata.caller || metadata.user || null,
            fullId: `${ defaults.requestIdIcon }${ id }${ (subId ? `[${ subId }]` : '') }`,
            id,
            ip: metadata.ip || null,
            isLdap: _.isBoolean(metadata.ldap) ? metadata.ldap : false,
            label: target || label || this.defaultLabel,
            originalLabel: label,
            prefix: metadata.prefix || null,
            raw: !!metadata.raw,
            subId,
            target,
            timestamp: metadata.timestamp || this.timestamp,
        }
    }

}

export default ZeddemoreBase;
