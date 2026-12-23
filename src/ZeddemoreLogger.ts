// Copyright (c) 2025-2026 by Beardon Services, Inc.

import _ from 'lodash';
import chalk from 'chalk';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { hostname } from 'node:os';
import { inspect } from 'node:util';
import morgan from 'morgan';
import onFinished from 'on-finished';
import { configure as configureStringify } from 'safe-stable-stringify';
import winston from 'winston';

import { areHeadersSent, isResponseSuccessful } from './response.js';
import {
    chalkHex,
    chalkHttpStatuses,
    chalkHttpVerbs,
    chalkLdapOperation,
    chalkLdapStatuses,
    chalkLogLevel,
    chalkPackage,
    chalkTarget,
    stripChalk,
} from './color.js';
import { convertBytes, objectBytes } from './math.js';
import { convertMilliseconds, durationConverted } from './date.js';
import defaults from './defaults.js';
import * as enums from './enums.js';
import { extractHttpVerb } from './http.js';
import { getRequestIpAddress, getRequestResponseTime, isRequestOfMethod, parseRequest, parseRequestIpAddress } from './request.js';
import { generateUuid } from './uuid.js';
import {
    isWinstonFormat,
    isWinstonLogLevel,
    isWinstonTransport,
    monkeyPatchConsole,
    winstonLogLevelName,
} from './logging.js';
import { ldapRequestOperationMap } from './mappings/ldap_mappings.js';
import ZeddemoreBase, { type LoggerUser, type LogMetadata, type ZeddemoreBaseOptions } from './ZeddemoreBase.js';
import ZeddemoreLoggerController, { isZeddemoreLoggerController } from './ZeddemoreLoggerController.js';

declare const app: { locals?: { logger?: ZeddemoreLoggerController } } | undefined;

const { createLogger: createWinstonLogger, format: winstonFormat, Logform: Format, transports } = winston;
const {
    chalkLayers: cl,
    hexColors: hc,
    httpMethods: http,
    httpRequestHeaders: rqh,
    httpResponseHeaders: rsh,
    morganFormats: mf,
    morganFormatTokens: mft,
    winstonFormats: wf,
    winstonLogLevelNames: wlln,
    winstonLogLevels: wll,
    winstonTransports: wt,
} = enums;

type LogLevel = number | string;
type LoggerFormat = string | winston.Logform.Format | (() => winston.Logform.Format);
type LoggerTransport = string | winston.transport;

const stringifyLogMessage = configureStringify({ circularValue: '[Circular]', deterministic: false });
const builtinTransportBrand = Symbol.for('zeddemore-logger.builtinTransport');
// Sequelize registers its operators globally, without requiring Sequelize at runtime.
const sequelizeOpOr = Symbol.for('or');
const sequelizeOpLt = Symbol.for('lt');

function serializeLogValue(value: unknown): string | undefined {
    return stringifyLogMessage(value, (_key, entry) => {
        if (typeof entry === 'bigint') return entry.toString();
        if (entry instanceof Number || entry instanceof String || entry instanceof Boolean) return entry.valueOf();
        return entry;
    });
}

function formatErrorDetails(value: unknown): string | null {
    if (value instanceof Error) return typeof value.stack === 'string' && value.stack ? value.stack : value.toString();
    if (typeof value === 'string') return value || null;
    if (_.isObject(value)) {
        const error = value as { message?: unknown; name?: unknown; stack?: unknown };
        if (typeof error.stack === 'string' && error.stack) return error.stack;
        if (typeof error.message === 'string' && error.message) {
            return typeof error.name === 'string' && error.name ? `${ error.name }: ${ error.message }` : error.message;
        }
    }
    return null;
}

function parseContentLength(value: unknown): number | null {
    if (typeof value === 'string') {
        const trimmed = value.replace(/^[ \t]+|[ \t]+$/g, '');
        if (!trimmed || /[^0-9]/.test(trimmed)) return null;
        value = Number(trimmed);
    }
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function parsePrecision(value: unknown): number | undefined {
    if (typeof value === 'string' && /^[0-9]+$/.test(value)) value = Number(value);
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
        ? value : undefined;
}

function contentLengthDecimals(value: unknown): number {
    return parsePrecision(value) ?? defaults.contentLengthDigits;
}

function formatAxiosContentLength(headers: object | null, data: unknown, digits: unknown): string | null {
    const header = headers ? Object.entries(headers).find(([ name ]) => name.toLowerCase() === rsh.CONTENT_LENGTH.toLowerCase()) : undefined;
    const length = parseContentLength(header ? header[ 1 ] : undefined);
    const bytes = length !== null ? length : (data ? objectBytes(data) : null);
    if (bytes === null) return null;
    const formatted = convertBytes(bytes, { decimals: contentLengthDecimals(digits) });
    return formatted ? `- ${ formatted }` : null;
}

function formatAxiosDuration(duration: number | null | undefined, digits: unknown): string {
    if (typeof duration !== 'number' || !Number.isFinite(duration)) return '-';
    return convertMilliseconds(duration, { digits: parsePrecision(digits) });
}

export type LoggerRoute = { path: string; regexp: RegExp | string };
export type LoggerPackage = { name: string; version?: string | number; style?: Parameters<typeof chalkTarget>[1] };

export type SequelizeRoute = {
    count: number;
    lastCalledAt: Date;
    save(): unknown;
};

export type LoggerSequelizeModel = {
    create(values: Record<string, unknown>): unknown;
    findOne(options: { where: { route: string }; logging: boolean }): unknown;
};

export type SequelizeAtomicRoute = {
    increment(field: 'count', options: { by: number; logging: false; transaction: null }): Promise<unknown>;
};

export type LoggerRouteSequelizeModel = {
    findCreateFind(options: {
        where: { route: string };
        defaults: { count: number; lastCalledAt: Date; method?: string };
        logging: false;
        transaction: null;
    }): Promise<[ SequelizeAtomicRoute | null, boolean ]>;
    update(values: { lastCalledAt: Date }, options: {
        where: {
            route: string;
            [sequelizeOpOr]: [ { lastCalledAt: null }, { lastCalledAt: { [sequelizeOpLt]: Date } } ];
        };
        fields: 'lastCalledAt'[];
        logging: false;
        transaction: null;
    }): Promise<unknown>;
};

export type LoggerRequest = IncomingMessage & {
    body?: unknown;
    get(name: string): string | undefined;
    header(name: string): string | undefined;
    ip?: string;
    locals?: { user?: object | null } | null;
    originalUrl?: string;
    path: string;
    query?: unknown;
    user?: object | null;
    _startAt?: readonly [ number, number ] | null;
};

export type LoggerResponse = ServerResponse & {
    get(name: string): string | undefined;
    header(name: string, value: string): unknown;
    locals: { user?: object | null };
    _startAt?: readonly [ number, number ] | null;
};

export type LoggerCreationOptions = {
    formats?: LoggerFormat | LoggerFormat[];
    id?: string;
    ip?: string;
    label?: string;
    level?: LogLevel;
    transports?: LoggerTransport | LoggerTransport[];
    user?: string | object | null;
    winstonTransports?: LoggerTransport | LoggerTransport[];
};

export type LoggerStartupOptions = {
    address?: string;
    categories?: string[];
    environment?: string;
    family?: string;
    instance?: string;
    listenHost?: string;
    name?: string;
    packages?: LoggerPackage[];
    port?: number | string;
    removeRangeOperators?: boolean;
    routes?: LoggerRoute[] | string[];
    showCategories?: boolean;
    showInfo?: boolean;
    showListening?: boolean;
    showLogLevel?: boolean;
    showPackages?: boolean;
    showRoutes?: boolean;
    showUrl?: boolean;
    url?: string;
};

export type MorganMiddlewareOptions = {
    colorize?: boolean;
    disableMorganLogging?: boolean;
    morganFormat?: string;
    metadata?: object;
    statusCode?: number;
};

type ExternalLogger = Pick<ZeddemoreLoggerController, keyof ZeddemoreLoggerController>;
export type ExternalLogOptions = {
    axios?: { data?: unknown };
    contentLengthDigits?: number;
    data?: boolean;
    logLevel?: LogLevel;
    prefix?: string;
    response?: boolean;
};
export type ExternalLoggerOptions = ZeddemoreLoggerOptions & { logger?: ExternalLogger };
export type AxiosResponseData = {
    config?: { method?: string; url?: string } | null;
    data?: unknown;
    duration?: number;
    headers?: object | null;
    request?: { method?: string; path?: string } | null;
    status: number;
};
export type LdapResponseData = {
    content?: unknown;
    dn?: string;
    filter?: string;
    operation?: string;
    req: { dn?: string | object; filter?: object; startTime?: Parameters<typeof durationConverted>[0]; type?: string };
    res?: { status?: number; code?: number; name?: string } | null;
};

export interface ZeddemoreLoggerOptions extends ZeddemoreBaseOptions, LoggerCreationOptions {
    apiCallSequelizeLogging?: boolean;
    apiCallSequelizeModel?: LoggerSequelizeModel;
    apiCallModel?: LoggerSequelizeModel;
    apiRouteCategories?: string[];
    apiRoutes?: LoggerRoute[];
    apiVersion?: string;
    decodeUrls?: boolean;
    disableApiCallLogging?: boolean;
    disableMorganLogging?: boolean;
    disableRouteLogging?: boolean;
    doConsoleLog?: boolean;
    httpRequestLogging?: boolean;
    logger?: ExternalLogger;
    morganFormat?: string;
    routeSequelizeLogging?: boolean;
    routeSequelizeModel?: LoggerRouteSequelizeModel;
    routeModel?: LoggerRouteSequelizeModel;
    serverUrl?: string;
    suppressNonMutatingRequestApiCallLogging?: boolean;
    suppressSuccessfulRequestApiCallLogging?: boolean;
    [option: string]: unknown;
}

type LoggerValues = ZeddemoreBase['values'] & {
    apiCallSequelizeLogging: boolean;
    apiCallSequelizeModel: LoggerSequelizeModel | null;
    apiRouteCategories: string[];
    apiRoutes: LoggerRoute[];
    apiVersion: string | null;
    decodeUrls: boolean;
    doConsoleLog: boolean;
    httpRequestLogging: boolean;
    logger: ZeddemoreLoggerController;
    morganFormat: string;
    routeSequelizeLogging: boolean;
    routeSequelizeModel: LoggerRouteSequelizeModel | null;
    serverUrl: string;
    suppressNonMutatingRequestApiCallLogging: boolean;
    suppressSuccessfulRequestApiCallLogging: boolean;
};

class ZeddemoreLogger extends ZeddemoreBase {

    #apiCallSequelizeLogging = false;
    #apiCallSequelizeModel: LoggerSequelizeModel | null = null;
    #apiRouteCategories: string[] = [ ];
    #apiRoutes: LoggerRoute[] = [ ];
    #apiVersion: string | null = null;
    #decodeUrls = true;
    #doConsoleLog = true;
    #httpRequestLogging = true;
    #logger: ZeddemoreLoggerController | null = null;
    #initialLoggerOptions: LoggerCreationOptions = { };
    #morganFormat = mf.ZEDDEMORE;
    #routeSequelizeLogging = false;
    #routeSequelizeModel: LoggerRouteSequelizeModel | null = null;
    #serverUrl: string | null = null;
    #suppressNonMutatingRequestApiCallLogging = false;
    #suppressSuccessfulRequestApiCallLogging = false;

    constructor(options?: ZeddemoreLoggerOptions) {
        options = options || { };
        super(options);
        this.#initialLoggerOptions = _.pick(options, [ 'formats', 'id', 'ip', 'label', 'level', 'transports', 'user', 'winstonTransports' ]);
        if (isZeddemoreLoggerController(options.logger)) this.#logger = options.logger;
        this.apiCallSequelizeLogging = options.apiCallSequelizeLogging;
        if (_.isBoolean(options.disableApiCallLogging)) this.apiCallSequelizeLogging = !options.disableApiCallLogging; // backwards compatibility
        this.apiCallSequelizeModel = options.apiCallSequelizeModel;
        if (this.#isSequelizeModel(options.apiCallModel)) this.apiCallSequelizeModel = options.apiCallModel; // backwards compatibility
        this.apiRouteCategories = options.apiRouteCategories;
        this.apiRoutes = options.apiRoutes;
        this.apiVersion = options.apiVersion;
        this.decodeUrls = options.decodeUrls;
        this.doConsoleLog = options.doConsoleLog;
        this.httpRequestLogging = options.httpRequestLogging;
        if (_.isBoolean(options.disableMorganLogging )) this.httpRequestLogging = !options.disableMorganLogging; // backwards compatibility
        this.morganFormat = options.morganFormat;
        this.routeSequelizeLogging = options.routeSequelizeLogging;
        if (_.isBoolean(options.disableRouteLogging)) this.routeSequelizeLogging = !options.disableRouteLogging; // backwards compatibility
        this.routeSequelizeModel = options.routeSequelizeModel;
        if (options.routeModel != null) this.routeSequelizeModel = options.routeModel; // backwards compatibility
        this.serverUrl = options.serverUrl;
        this.suppressNonMutatingRequestApiCallLogging = options.suppressNonMutatingRequestApiCallLogging;
        this.suppressSuccessfulRequestApiCallLogging = options.suppressSuccessfulRequestApiCallLogging;
    }

    get apiCallSequelizeLogging(): boolean {
        return this.#apiCallSequelizeLogging;
    }

    set apiCallSequelizeLogging(enabled: boolean | undefined) {
        if (_.isBoolean(enabled)) this.#apiCallSequelizeLogging = enabled;
    }

    get apiCallSequelizeModel(): LoggerSequelizeModel | null {
        return this.#apiCallSequelizeModel;
    }

    set apiCallSequelizeModel(model: LoggerSequelizeModel | null | undefined) {
        if (this.#isSequelizeModel(model)) this.#apiCallSequelizeModel = model;
    }

    get apiRouteCategories(): string[] {
        return this.#apiRouteCategories;
    }

    set apiRouteCategories(categories: string[] | undefined) {
        if (_.isArray(categories)) this.#apiRouteCategories = categories;
    }

    get apiRoutes(): LoggerRoute[] {
        return this.#apiRoutes;
    }

    set apiRoutes(routes: LoggerRoute[] | undefined) {
        if (_.isArray(routes)) this.#apiRoutes = routes;
    }

    get apiVersion(): string | null {
        return this.#apiVersion;
    }

    set apiVersion(version: string | undefined) {
        if (_.isString(version) && !!version.length) this.#apiVersion = version;
    }

    get canSequelizeLogApiCall(): boolean {
        return this.apiCallSequelizeLogging && !!this.apiCallSequelizeModel;
    }

    get canSequelizeLogRoute(): boolean {
        return this.routeSequelizeLogging && !!this.routeSequelizeModel;
    }

    get decodeUrls(): boolean {
        return this.#decodeUrls;
    }

    set decodeUrls(doDecode: boolean | undefined) {
        if (_.isBoolean(doDecode)) this.#decodeUrls = doDecode;
    }

    get doConsoleLog(): boolean {
        return this.#doConsoleLog;
    }

    set doConsoleLog(doLog: boolean | undefined) {
        if (_.isBoolean(doLog)) this.#doConsoleLog = doLog;
    }

    get httpRequestLogging(): boolean {
        return this.#httpRequestLogging;
    }

    set httpRequestLogging(enabled: boolean | undefined) {
        if (_.isBoolean(enabled)) this.#httpRequestLogging = enabled;
    }

    get logLevel(): string {
        return super.logLevel;
    }

    set logLevel(level: LogLevel | undefined) {
        super.logLevel = level;
        if (level === undefined || !isWinstonLogLevel(level) || !(#logger in this)) return;
        const logger = this.#logger?.logger;
        if (!logger) return;
        logger.level = this.logLevel;
        for (const transport of logger.transports) {
            if ((transport as winston.transport & { [builtinTransportBrand]?: boolean })[ builtinTransportBrand ]) transport.level = this.logLevel;
        }
    }

    get logger(): ZeddemoreLoggerController {
        if (!isZeddemoreLoggerController(this.#logger)) this.#logger = this.createLoggerController(this.#initialLoggerOptions);
        return this.#logger;
    }

    get morganFormat(): string {
        return this.#morganFormat;
    }

    set morganFormat(format: string | undefined) {
        if (typeof format === 'string' && format.trim().length > 0) this.#morganFormat = format;
    }

    get routeSequelizeLogging(): boolean {
        return this.#routeSequelizeLogging;
    }

    set routeSequelizeLogging(enabled: boolean | undefined) {
        if (_.isBoolean(enabled)) this.#routeSequelizeLogging = enabled;
    }

    get routeSequelizeModel(): LoggerRouteSequelizeModel | null {
        return this.#routeSequelizeModel;
    }

    set routeSequelizeModel(model: LoggerRouteSequelizeModel | null | undefined) {
        if (model == null) return;
        if (!this.#isSequelizeRouteModel(model)) throw new TypeError('Route Sequelize model must implement findCreateFind and update');
        this.#routeSequelizeModel = model;
    }

    get serverEnvironment(): string {
        return process.env.NODE_ENV || 'development';
    }

    get serverInstance(): string | null {
        const instance = process.env.NODE_APP_INSTANCE;
        return instance && instance !== '0' ? instance : null;
    }

    get serverName(): string | null {
        return this.defaultLabel;
    }

    get serverPort(): string | number {
        return process.env.PORT || 3000;
    }

    get serverUrl(): string {
        return this.#serverUrl || hostname();
    }

    set serverUrl(url: string | undefined) {
        if (_.isString(url) && !!url.length) this.#serverUrl = url;
    }

    get suppressNonMutatingRequestApiCallLogging(): boolean {
        return this.#suppressNonMutatingRequestApiCallLogging;
    }

    set suppressNonMutatingRequestApiCallLogging(suppress: boolean | undefined) {
        if (_.isBoolean(suppress)) this.#suppressNonMutatingRequestApiCallLogging = suppress;
    }

    get suppressSuccessfulRequestApiCallLogging(): boolean {
        return this.#suppressSuccessfulRequestApiCallLogging;
    }

    set suppressSuccessfulRequestApiCallLogging(suppress: boolean | undefined) {
        if (_.isBoolean(suppress)) this.#suppressSuccessfulRequestApiCallLogging = suppress;
    }

    get values(): LoggerValues {
        return {
            ...super.values,
            apiCallSequelizeLogging: this.apiCallSequelizeLogging,
            apiCallSequelizeModel: this.apiCallSequelizeModel,
            apiRouteCategories: this.apiRouteCategories,
            apiRoutes: this.apiRoutes,
            apiVersion: this.apiVersion,
            decodeUrls: this.decodeUrls,
            doConsoleLog: this.doConsoleLog,
            httpRequestLogging: this.httpRequestLogging,
            logger: this.logger,
            morganFormat: this.morganFormat,
            routeSequelizeLogging: this.routeSequelizeLogging,
            routeSequelizeModel: this.routeSequelizeModel,
            serverUrl: this.serverUrl,
            suppressNonMutatingRequestApiCallLogging: this.suppressNonMutatingRequestApiCallLogging,
            suppressSuccessfulRequestApiCallLogging: this.suppressSuccessfulRequestApiCallLogging,
        };
    }

    #buildLogMessage = (info: winston.Logform.TransformableInfo, colorize: boolean = this.colorize): string => {
        info = info || ({} as winston.Logform.TransformableInfo);
        const message = info.message;
        const rawMetadata = _.isObject(info.metadata) ? info.metadata as Record<string, unknown> : { };
        const metadata = this._structureMetadata(rawMetadata as LogMetadata);
        const level = metadata.isLdap ? info.level.replace(stripChalk(info.level), wlln.LDAP) : info.level;
        const isError = !!level && (level.indexOf(wlln.ERROR) > -1);
        const messageError = info instanceof Error ? info : message instanceof Error ? message : null;
        const leaveUncompressed = isError || !!metadata.raw || !!messageError;
        const parts: unknown[] = [ this._buildLogMessagePrefix(level, metadata, colorize) ];
        let msg: string;
        if (messageError) {
            msg = formatErrorDetails(messageError) || String(message);
        } else if (_.isObject(message)) {
            const value = _.isArray(message) ? message.map((entry) => entry == null ? '' : String(entry)).join('\n') : message;
            const serialized = serializeLogValue(value);
            msg = serialized ?? inspect(value);
        } else {
            msg = String(message);
        }
        parts.push(leaveUncompressed ? msg : msg.replace(/(\n?\s+)/g, ' '));
        const nestedMetadata = _.isObject(rawMetadata.metadata) ? rawMetadata.metadata as Record<string, unknown> : { };
        const details = new Set([
            info.err,
            info.error,
            info.stack,
            rawMetadata.err,
            rawMetadata.error,
            rawMetadata.stack,
            nestedMetadata.err,
            nestedMetadata.error,
            nestedMetadata.stack,
        ].map(formatErrorDetails).filter((value): value is string => !!value && value !== msg));
        const logMessage = [ parts.join(' ').trim(), ...details ].join('\n');
        return (isError && colorize) ? chalk.red(logMessage) : logMessage;
    }

    #buildMorganFormat = (morganTokens: string[] = [ ]): string => {
        function addArgument(token: string, argument: number): string {
            if (hasArgument(token)) return token;
            const openBracketIndex = token.indexOf('[');
            const _token = (openBracketIndex > -1) ? token.substring(0, openBracketIndex) : token;
            return `${ _token }[${ argument }]`;
        }
        function hasArgument(token: string): boolean {
            const openBracketIndex = token.indexOf('[');
            const closeBracketIndex = token.indexOf(']');
            return ((openBracketIndex > -1) && (closeBracketIndex > -1) && (closeBracketIndex > (openBracketIndex + 1)));
        }
        if (!morganTokens || !_.isArray(morganTokens) || !morganTokens.length) return mf.DEV;
        const _morganTokens = _.map(morganTokens, (token) => {
            if (!_.isString(token) || !token.length) return null;
            let _token = token.trim();
            if (_token[ 0 ] !== ':') _token = `:${ _token }`;
            switch (_token) {
                case `:${ mft.CONTENT_LENGTH_FORMAT }`: return hasArgument(_token) ? _token : addArgument(_token, this.contentLengthDigits);
                case `:${ mft.RESPONSE_TIME }`:
                case `:${ mft.RESPONSE_TIME_FORMAT }`: return hasArgument(_token) ? _token : addArgument(_token, this.responseTimeDigits);
                default: return _token;
            }
        });
        return (_.compact(_morganTokens)).join(' ');
    }

    #buildWinstonFormat = (options: LoggerCreationOptions, additionalFormats: LoggerFormat | LoggerFormat[] = [ ]): winston.Logform.Format => {
        additionalFormats = _.isArray(additionalFormats) ? additionalFormats : [ additionalFormats ];
        const formats = this.#getDefaultFormats(options);
        const _additionalFormats = _.compact(additionalFormats.map((format) => {
            if (_.isString(format)) return isWinstonFormat(format) ? this.#getBuiltinFormat(format, options) : null;
            if (_.isNil(format)) return null;
            if (_.isFunction(format)) {
                const callable = format as typeof format & Partial<winston.Logform.Format>;
                if (_.isFunction(callable.transform)) return callable as typeof callable & winston.Logform.Format;
                const instance = format();
                if (!instance || !_.isFunction(instance.transform)) throw new TypeError('Winston format factory must return a format with a transform function');
                return instance;
            }
            if (_.isFunction(format.transform)) return format;
            throw new TypeError('Winston format must have a transform function');
        }));
        return winstonFormat.combine(..._additionalFormats.concat(formats));
    }

    #buildWinstonTemplate = (info: winston.Logform.TransformableInfo, colorize: boolean = this.colorize): string => {
        info = info || ({} as winston.Logform.TransformableInfo);
        return this.#buildLogMessage(info, colorize);
    }

    #buildWinstonConsoleTransport = (logLevel: LogLevel = this.logLevel): winston.transports.ConsoleTransportInstance => {
        logLevel = logLevel || this.logLevel;
        const level = winstonLogLevelName(logLevel);
        const options = { id: wt.CONSOLE, level };
        const transport = new transports.Console(options);
        Object.defineProperty(transport, builtinTransportBrand, { value: true });
        return transport;
    }

    #buildWinstonTransports = (transports: LoggerTransport | LoggerTransport[] = [ ], logLevel: LogLevel = this.logLevel): winston.transport[] => {
        transports = _.compact(_.isArray(transports) ? transports : [ transports ]);
        return _.compact(transports.map((transport) => {
            if (isWinstonTransport(transport as string)) return this.#getBuiltinTransport(transport as string, logLevel);
            if (_.isObject(transport)) return transport as winston.transport;
            return null;
        }));
    }

    #colorizeResponse(message: string): string {
        const verb = extractHttpVerb(message);
        return verb ? chalkHttpVerbs(verb, message) : message;
    }

    createLogger = (options?: LoggerCreationOptions): ZeddemoreLoggerController => {
        return this.createLoggerController(options);
    }

    #createLoggerController = (options: LoggerCreationOptions = { }): ZeddemoreLoggerController => {
        options = options || { };
        const transports = _.compact(_.isArray(options.winstonTransports) ? options.winstonTransports : [ options.winstonTransports ]);
        const defaultLoggerTransports = transports.concat(this.#getDefaultTransports());
        const defaultLogger = this.#createWinstonLogger({
            ...options,
            transports: options.transports === undefined ? defaultLoggerTransports : options.transports,
        });
        const loggers = {
            logger: defaultLogger,
            colorize: () => this.colorize,
            contentLengthDigits: this.contentLengthDigits,
            responseTimeDigits: this.responseTimeDigits,
        };
        return new ZeddemoreLoggerController(loggers);
    }

    createLoggerController = (options?: LoggerCreationOptions): ZeddemoreLoggerController => {
        this.#logger = this.#createLoggerController(options);
        return this.#logger;
    }

    createRequestLogger = (requestId: string | null = null, ipAddress: string | null = null): ZeddemoreLoggerController => {
        requestId = requestId || generateUuid();
        const loggerOptions: { id: string; ip?: string } = { id: requestId };
        if (ipAddress) loggerOptions.ip = ipAddress;
        return this.#createLoggerController(loggerOptions);
    }

    createUserLogger = (requestId: string | null = null, username: string | null = null, logLevel: LogLevel = this.defaultUserLogLevel, ipAddress: string | null = null): ZeddemoreLoggerController => {
        requestId = requestId || generateUuid();
        logLevel = (logLevel === 0) ? logLevel : (logLevel || this.defaultUserLogLevel);
        if ((typeof logLevel === 'string' ? +logLevel : logLevel) < 0) logLevel = this.logLevel;
        const loggerOptions: LoggerCreationOptions = { id: requestId, level: logLevel, user: username };
        if (ipAddress) loggerOptions.ip = ipAddress;
        return this.#createLoggerController(loggerOptions);
    }

    #createWinstonLogger = (options: LoggerCreationOptions = { }): winston.Logger => {
        options = options || { };
        const level = options.level !== undefined && isWinstonLogLevel(options.level) ? winstonLogLevelName(options.level) : this.logLevel;
        const format = this.#buildWinstonFormat(options, options.formats);
        const transports = this.#buildWinstonTransports(options.transports, level);
        return createWinstonLogger({ format, transports, level });
    }

    /**
     * Enable console.dir extension
     * @deprecated
     */
    enableConsoleDirp(...args: Parameters<ZeddemoreLogger['enableConsoleDirExtension']>): void {
        return this.enableConsoleDirExtension(...args);
    }

    /**
     * Enable console.dir extension
     */
    enableConsoleDirExtension(methodNames: string | string[] = [ defaults.consoleDirExtensionMethodName ], colors: boolean = defaults.consoleDirExtensionColors, depth: number | null = defaults.consoleDirExtensionDepth, showHidden: boolean = defaults.consoleDirExtensionShowHidden): void {
        monkeyPatchConsole(methodNames, colors, depth, showHidden);
    }

    #formatInfoMutation(options: LoggerCreationOptions): winston.Logform.FormatWrap {
        return winstonFormat((info) => {
            info.id = info.id || options.id || null;
            info.ip = info.ip || options.ip || null;
            info.user = info.user || options.user || null;
            return info;
        });
    }

    #getBuiltinFormat(format: string, options: LoggerCreationOptions): winston.Logform.Format | undefined {
        options = options || { };
        switch (format) {
            case wf.COLORIZE: return winstonFormat.colorize();
            case wf.JSON: return winstonFormat.json();
            case wf.METADATA: return winstonFormat.metadata();
            case wf.PRETTY_PRINT: return winstonFormat.prettyPrint();
            case wf.SIMPLE: return winstonFormat.simple();
            case wf.SPLAT: return winstonFormat.splat();
            case wf.TIMESTAMP: return winstonFormat.timestamp();
            case wf.ZEDDEMORE_INFO_MUTATION: return this.#formatInfoMutation(options)();
            case wf.ZEDDEMORE_LABEL: return winstonFormat.label({ label: (options.label || this.defaultLabel) as string });
            case wf.ZEDDEMORE_PRINTF: return winstonFormat.printf(this.#buildWinstonTemplate);
            case wf.ZEDDEMORE_TIMESTAMP: return winstonFormat.timestamp({ format: this.winstonTimestampFormat });
        }
    }

    #getBuiltinTransport(transport: string, logLevel: LogLevel = this.logLevel): winston.transport | undefined {
        switch (transport) {
            case wt.CONSOLE: return this.#buildWinstonConsoleTransport(logLevel);
        }
    }

    #getDefaultFormats(options: LoggerCreationOptions): winston.Logform.Format[] {
        const colorize = winstonFormat.colorize();
        return _.compact(defaults.winstonFormats.map((format) => {
            if (format === wf.COLORIZE) {
                return winstonFormat((info) => this.colorize ? colorize.transform(info, colorize.options) : info)();
            }
            return this.#getBuiltinFormat(format, options);
        }));
    }

    #getDefaultTransports(): string[] {
        return _.compact(defaults.winstonTransports.map((transport) => {
            switch (transport) {
                case wt.CONSOLE: return this.doConsoleLog ? wt.CONSOLE : null;
                default: return transport;
            }
        }));
    }

    /**
     * Get a Zeddemore Logger wrapper instance with all transports
     */
    static getLogger(options?: ZeddemoreLoggerOptions): ZeddemoreLoggerController {
        options = options || { };
        const logger = options.logger || (options.user ? (options.user as LoggerUser).logger : null) || ((typeof app !== 'undefined' && app && app.locals) ? app.locals.logger : null);
        if (isZeddemoreLoggerController(logger)) return logger;
        const zeddemoreLogger = new ZeddemoreLogger(options);
        return zeddemoreLogger.createLoggerController(options);
    }

    #initializeMorgan(colorize: boolean = this.colorize): void {
        function buildContentLengthFormatToken(res: LoggerResponse, decimals: number | string | boolean = defaults.contentLengthDigits): string {
            const length = parseContentLength(res.get('content-length'));
            const contentLength = length === null ? null : convertBytes(length, { decimals: contentLengthDecimals(decimals) });
            return contentLength ? ` - ${ contentLength }` : '';
        }
        function buildDecodedUrl(req: LoggerRequest): string {
            const url = req.originalUrl || req.url;
            try {
                return decodeURI(url as string);
            } catch (error) {
                if (error instanceof URIError) return url as string;
                throw error;
            }
        }
        function buildResponseTimeFormatToken(req: LoggerRequest, res: LoggerResponse, digits: unknown = defaults.responseTimeDigits): string {
            const responseTime = getRequestResponseTime(req, res);
            return responseTime === null ? '-' : convertMilliseconds(responseTime, { digits: parsePrecision(digits) ?? defaults.responseTimeDigits });
        }
        function buildStatusColoredToken(res: LoggerResponse): string {
            const statusCode = areHeadersSent(res) ? res.statusCode : null;
            if (typeof statusCode !== 'number' || !Number.isInteger(statusCode) || statusCode < 100 || statusCode > 999) return '-';
            return String(chalkHttpStatuses(statusCode));
        }
        morgan.token<LoggerRequest, LoggerResponse>(mft.CONTENT_LENGTH_FORMAT, (req, res, decimals) => { return buildContentLengthFormatToken(res, decimals); });
        morgan.token<LoggerRequest, LoggerResponse>(mft.DECODED_URL, (req, res) => { return buildDecodedUrl(req); });
        morgan.token<LoggerRequest, LoggerResponse>(mft.RESPONSE_TIME_FORMAT, (req, res, digits) => { return buildResponseTimeFormatToken(req, res, digits); });
        // Morgan escapes registered token strings, so bypass it only for this validated status.
        Object.assign(morgan, { [ mft.STATUS_COLORED ]: (_req: LoggerRequest, res: LoggerResponse) => buildStatusColoredToken(res) });
        const defaultTokens = colorize ? defaults.morganFormatTokensColorized : defaults.morganFormatTokens;
        const morganTokens = this.decodeUrls ? defaultTokens : defaultTokens.map((token) => token === mft.DECODED_URL ? mft.URL : token);
        morgan.format(mf.ZEDDEMORE, this.#buildMorganFormat(morganTokens));
    }

    #isSequelizeModel(model: unknown): model is LoggerSequelizeModel {
        return _.isObject(model) && 'create' in model && _.isFunction(model.create)
            && 'findOne' in model && _.isFunction(model.findOne);
    }

    #isSequelizeRouteModel(model: unknown): model is LoggerRouteSequelizeModel {
        return _.isObject(model) && 'findCreateFind' in model && _.isFunction(model.findCreateFind)
            && 'update' in model && _.isFunction(model.update);
    }

    log = (logLevel: LogLevel): (...args: unknown[]) => void => {
        logLevel = logLevel === 0 ? logLevel : (logLevel || this.logLevel);
        const logLevelName = winstonLogLevelName(logLevel);
        return (this.logger as ZeddemoreLoggerController & Record<string, (...args: unknown[]) => void>)[ logLevelName ];
    }

    #logServerInfo = (options: LoggerStartupOptions, logLevel: LogLevel = wll.INFO): void => {
        options = options || { };
        const serverUrl = options.url || this.serverUrl;
        const showLogLevel = _.isBoolean(options.showLogLevel) ? options.showLogLevel : true;
        const showUrl = _.isBoolean(options.showUrl) ? options.showUrl : true;
        const logLevelLabel = this.colorize ? chalkLogLevel(this.logLevel, this.logLevelName.toUpperCase()) : this.logLevelName.toUpperCase();
        const liveMessage = this.colorize ? chalk.bold(chalk.yellowBright(defaults.liveMessage)) : defaults.liveMessage;
        const forcedLabel = this.colorize ? chalk.italic('forced') : 'forced';
        const msgParts = [ `Server is ${ liveMessage }` ];
        if (showLogLevel) msgParts.push(`with log level ${ logLevelLabel }${ this.forceLogLevel ? ` (${ forcedLabel })` : '' }`);
        if (showUrl) msgParts.push(`at ${ this.colorize ? chalk.underline(serverUrl) : serverUrl }`);
        this.log(logLevel)(msgParts.join(' '));
    }

    #logServerListening = (options: LoggerStartupOptions, logLevel: LogLevel = wll.INFO): void => {
        const serverEnvironment = options.environment || this.serverEnvironment;
        const serverAddress = options.address || options.listenHost || defaults.address;
        let serverFamily = options.family || null;
        const serverInstance = options.instance || this.serverInstance;
        const serverName = options.name || this.serverName;
        const serverPort = options.port || this.serverPort;
        if (_.isNull(serverFamily)) {
            const usingIPv4 = true;
            const usingIPv6 = _.isString(serverAddress) && serverAddress.includes(defaults.addressIPv6Sentinel);
            serverFamily = _.compact([ (usingIPv4 ? 'IPv4' : null), (usingIPv6 ? (this.colorize ? chalk.red('IPv6') : 'IPv6') : null) ]).join('/');
        }
        const msgParts = [ ];
        const serverParts = [ serverName ];
        if (serverEnvironment) serverParts.push(this.colorize ? chalk.bold(serverEnvironment) : serverEnvironment);
        if (serverInstance) serverParts.push(serverInstance);
        msgParts.push(`[${ serverParts.join(':') }]`);
        const nodeLabel = this.colorize ? chalkHex(hc.PACKAGE_NODE_JS, cl.FOREGROUND, 'Node.js') : 'Node.js';
        const portLabel = this.colorize ? chalk.bold(serverPort) : serverPort;
        msgParts.push(`${ nodeLabel } server listening on ${ serverAddress }:${ portLabel }`);
        msgParts.push(`(${ serverFamily })`);
        this.log(logLevel)(msgParts.join(' '));
    }

    #logServerPackagesInfo = (packages: LoggerPackage[], logLevel: LogLevel = wll.INFO, removeRangeOperators: boolean = true): void => {
        const colorize = this.colorize;
        function buildVersionLabel(_package: LoggerPackage, removeRangeOperators: boolean = true): string | null {
            const RANGE_OPERATORS = [ '\\^', '~', '>', '<', '=', '*' ];
            if (!_.isObject(_package) || !_.isString(_package.name)) return null;
            const version = _.isNumber(_package.version) ? _package.version.toString() : _package.version;
            if (!_.isString(version) || !version.length) return null;
            const packageName = colorize ? (_package.style ? chalkTarget(_package.name, _package.style) : chalkPackage(_package.name)) : _package.name;
            return `${ packageName }@${ removeRangeOperators ? version.replaceAll(new RegExp(`[${ RANGE_OPERATORS.join('') }]`, 'g'), '') : version }`;
        }
        const versionParts = _.compact(_.sortBy(packages, (_package) => _package.name.toUpperCase()).map((_package) => buildVersionLabel(_package, removeRangeOperators)));
        this.log(logLevel)(`Packages: [ ${ versionParts.join(', ') } ]`);
    }

    #logServerRoutesAdded = (options: LoggerStartupOptions, logLevel: LogLevel = wll.INFO): void => {
        options = options || { };
        const showCategories = _.isBoolean(options.showCategories) ? options.showCategories : true;
        const routes = options.routes || this.apiRoutes || [ ];
        const routesLabel = (routes.length === 1) ? 'route' : 'routes';
        const addedLabel = this.colorize ? chalk.green('added') : 'added';
        const msgParts = [ `${ routes.length } ${ routesLabel } ${ addedLabel }` ];
        if (showCategories) {
            const categories = options.categories || this.apiRouteCategories || [];
            msgParts.push(`in: [ ${ categories.sort().join(', ') } ]`);
        }
        this.log(logLevel)(msgParts.join(', '));
    }

    logServerStartup = (options?: LoggerStartupOptions, logLevel: LogLevel = wll.INFO): void => {
        options = options || { };
        const removeRangeOperators = _.isBoolean(options.removeRangeOperators) ? options.removeRangeOperators : true;
        const showListening = _.isBoolean(options.showListening) ? options.showListening : true;
        const showPackages = _.isBoolean(options.showPackages) ? options.showPackages : true;
        const showRoutes = _.isBoolean(options.showRoutes) ? options.showRoutes : true;
        const showInfo = _.isBoolean(options.showInfo) ? options.showInfo : true;
        if (showListening) this.#logServerListening(options, logLevel);
        if (showPackages && options.packages) this.#logServerPackagesInfo(options.packages, logLevel, removeRangeOperators);
        if (showRoutes) this.#logServerRoutesAdded(options, logLevel);
        if (showInfo) this.#logServerInfo(options, logLevel);
    }

    #matchPathToRoute = (path: string): string | null => {
        if (!path) return null;
        let matchedRoute = null;
        for (const route of this.apiRoutes) {
            if (path.match(route.regexp)) {
                matchedRoute = route.path;
                break;
            }
        }
        return matchedRoute;
    }

    /**
     * Create Morgan middleware for logging HTTP requests
     */
    morganMiddleware = (options: MorganMiddlewareOptions = { }): ((req: LoggerRequest, res: LoggerResponse, next: (error?: Error) => void) => void) => {
        options = options || { };
        const colorize = _.isBoolean(options.colorize) ? options.colorize : this.colorize;
        const disableMorganLogging = _.isBoolean(options.disableMorganLogging) ? options.disableMorganLogging : !this.httpRequestLogging;
        const morganFormat = options.morganFormat || this.morganFormat;
        return (req, res, next) => {
            onFinished(res, () => {
                if (this.canSequelizeLogApiCall) {
                    this.#writeApiCallToDatabase(req, res, options).catch((error) => {
                        console.error(error);
                        console.error('Api call logging failed, moving on');
                    });
                }
            });
            this.#initializeMorgan(colorize);
            const namedFormat = (morgan as typeof morgan & Record<string, unknown>)[ morganFormat ];
            const format = typeof namedFormat === 'string' && namedFormat.includes(':response-time-format') ? namedFormat : morganFormat;
            const configuredFormat = typeof format === 'string' ? format.replace(
                /:response-time-format(?![-\w]|\[[^\]]+\])/g,
                `:response-time-format[${ this.responseTimeDigits }]`,
            ) : format;
            return morgan(configuredFormat, {
                skip: () => disableMorganLogging,
                stream: {
                    write: (message) => {
                        const user = this.userGetFn(req, res) as LoggerUser | null | undefined;
                        const response = colorize ? this.#colorizeResponse(message.trim()) : message.trim();
                        const requestUser = res.locals?.user;
                        const requestLogger = this._isRequestLoggerPlaceholder(requestUser) ? (requestUser as LoggerUser).logger : null;
                        const logger = isZeddemoreLoggerController(user?.logger) ? user.logger
                            : isZeddemoreLoggerController(requestLogger) ? requestLogger : this.logger;
                        logger.http(response);
                    },
                },
            })(req, res, next);
        }
    }

    requestLoggerMiddleware = (req: LoggerRequest, res: LoggerResponse, next: () => void): void => {
        const requestValues = parseRequest(req as LoggerRequest & Parameters<typeof parseRequest>[0]);
        const requestId = generateUuid();
        (req as LoggerRequest & Record<string, unknown>)[ this.requestIdAttribute ] = requestId;
        res.header(rqh.REQUEST_ID, requestId);
        const ipAddress = requestValues.ipAddress;
        res.locals = res.locals || { };
        if (!res.locals.user) {
            res.locals.user = { };
            this._markRequestLoggerPlaceholder(res.locals.user);
        }
        (res.locals.user as LoggerUser).logger = this.createRequestLogger(requestId, ipAddress);
        return next();
    }

    routeLoggingMiddleware = (req: LoggerRequest, res: LoggerResponse, next: () => void): void => {
        if (!this.canSequelizeLogRoute) return next();
        const reportError = (error: unknown): void => {
            console.error(error);
            console.error('Route logging failed, moving on');
        };
        try {
            const routeValues = {
                route: req.path,
                method: req.method,
                lastCalled: new Date().toISOString(),
            };
            this.#writeRouteToDatabase(routeValues).catch(reportError);
        } catch (error) {
            reportError(error);
        } finally {
            next();
        }
    }

    userLoggerMiddleware = (req: LoggerRequest, res: LoggerResponse, next: () => void): void => {
        const requestId = this._getRequestId(req);
        const user = (this.userGetFn(req, res) || { }) as LoggerUser;
        if (!requestId) return next();
        const username = user.username || user.login || null;
        const ipAddress = parseRequestIpAddress(req);
        let userLogLevel = !_.isNil(user.logLevel) ? user.logLevel : this.defaultUserLogLevel;
        if ((typeof userLogLevel === 'string' ? +userLogLevel : userLogLevel) < 0) userLogLevel = this.logLevel;
        const level = this.forceLogLevel ? this.logLevel : userLogLevel;
        res.locals = res.locals || { };
        res.locals.user = res.locals.user || user;
        (res.locals.user as LoggerUser).logger = this.createUserLogger(requestId as string, username, level, ipAddress);
        return next();
    }

    #writeApiCallToDatabase = async (req: LoggerRequest, res: LoggerResponse, options: MorganMiddlewareOptions): Promise<void> => {
        options = options || { };
        if (!this.canSequelizeLogApiCall || !req) return;
        const user = (this.userGetFn(req, res) || { }) as LoggerUser;
        const statusCode = options.statusCode || (res ? res.statusCode : null);
        if (isResponseSuccessful(statusCode) && this.suppressSuccessfulRequestApiCallLogging) return;
        if (!isRequestOfMethod(req, [ http.POST, http.PUT, http.PATCH, http.DELETE ]) && this.suppressNonMutatingRequestApiCallLogging) return;
        const matchedRoute = this.#matchPathToRoute(req.path);
        const _metadata = _.defaults({ }, (options.metadata || { }));
        if (matchedRoute) {
            try {
                const appCallValues = {
                    apiVersion: this.apiVersion,
                    client: user ? user.clientId : null,
                    clientVersion: req.header(rqh.APP_VERSION),
                    httpStatusCode: statusCode,
                    ipAddress: getRequestIpAddress(req),
                    metadata: _metadata,
                    method: req.method,
                    route: matchedRoute,
                    userAgent: req.header(rqh.USER_AGENT),
                    userId: user ? user.id : null,
                };
                await this.apiCallSequelizeModel!.create(appCallValues);
            } catch (e) {
                console.error(e);
                ZeddemoreLogger.getLogger({ user }).error('Api call logging failed, moving on');
            }
        }
    }

    #writeRouteToDatabase = async (routeValues: { route: string; method?: string; lastCalled: string }): Promise<void> => {
        if (!this.canSequelizeLogRoute || !routeValues) return;
        const model = this.routeSequelizeModel!;
        const matchedRoute = this.#matchPathToRoute(routeValues.route);
        if (matchedRoute) {
            const lastCalledAt = new Date(routeValues.lastCalled);
            const [ route, created ] = await model.findCreateFind({
                where: { route: matchedRoute },
                defaults: { count: 1, lastCalledAt, method: routeValues.method },
                logging: false,
                // Duplicate-create recovery must not share the request's transaction.
                transaction: null,
            });
            if (!route) throw new Error('Route Sequelize model did not return a route');
            if (!created) {
                await route.increment('count', { by: 1, logging: false, transaction: null });
                await model.update({ lastCalledAt }, {
                    where: {
                        route: matchedRoute,
                        [sequelizeOpOr]: [ { lastCalledAt: null }, { lastCalledAt: { [sequelizeOpLt]: lastCalledAt } } ],
                    },
                    fields: [ 'lastCalledAt' ],
                    logging: false,
                    transaction: null,
                });
            }
        }
    }

    static writeAxiosErrorLog(axiosError: {
        response?: AxiosResponseData | null;
        request?: { method?: string; path?: string } | null;
        config?: { method?: string; url?: string } | null;
        code?: string;
        message?: string;
        duration?: number;
    } | null | undefined, logOptions?: ExternalLogOptions, options?: ExternalLoggerOptions): void {
        logOptions = logOptions || { };
        options = options || { };
        if (!axiosError) return;
        if (!axiosError.response) {
            const logger: ExternalLogger = options.logger || ZeddemoreLogger.getLogger(options);
            const colorize = options.colorize ?? logger.colorize ?? true;
            const requestMethod = axiosError.request?.method || axiosError.config?.method;
            const methodName = requestMethod?.toUpperCase();
            const method = methodName ? (colorize ? chalkHttpVerbs(methodName) : methodName) : null;
            const path = axiosError.config?.url || axiosError.request?.path;
            const prefix = logOptions.prefix ? `[${ logOptions.prefix }]` : null;
            const duration = formatAxiosDuration(axiosError.duration, options.responseTimeDigits ?? logger.responseTimeDigits);
            const message = _.compact([ prefix, method, path, axiosError.code, axiosError.message || 'Axios request failed', duration ]).join(' ');
            logger.error(message);
            return;
        }
        const _response = axiosError.response;
        const logger: ExternalLogger = options.logger || ZeddemoreLogger.getLogger(options);
        if (!logger) return;
        const colorize = options.colorize ?? logger.colorize ?? true;
        const _method = _response.request?.method || axiosError.request?.method || _response.config?.method?.toUpperCase() || axiosError.config?.method?.toUpperCase() || null;
        const method = _method ? (colorize ? chalkHttpVerbs(_method) : _method) : null;
        const _headers = _response.headers || null;
        const _data = _response.data ?? null;
        const path = _response.config?.url || axiosError.config?.url || _response.request?.path || axiosError.request?.path || '';
        const prefix = logOptions.prefix ? `[${ logOptions.prefix }]` : null;
        const status = colorize ? chalkHttpStatuses(_response.status) : _response.status;
        const _duration = axiosError.duration ?? _response.duration;
        const duration = formatAxiosDuration(_duration, options.responseTimeDigits ?? logger.responseTimeDigits);
        const contentLengthDigits = logOptions.contentLengthDigits ?? logger.contentLengthDigits ?? defaults.contentLengthDigits;
        const contentLength = formatAxiosContentLength(_headers, _data, contentLengthDigits);
        const data = logOptions.response === true && (_data || typeof _data === 'string') ? serializeLogValue(_data) : null;
        const parts = [ prefix, method, path, status, duration, contentLength, data ];
        const message = _.compact(parts).join(' ');
        logger.error(message);
    }

    static writeAxiosResponseLog(axiosResponse: AxiosResponseData | null | undefined, logOptions?: ExternalLogOptions, options?: ExternalLoggerOptions): void {
        logOptions = logOptions || { };
        options = options || { };
        if (!axiosResponse) return;
        const _request = axiosResponse.request;
        const axiosConfig = logOptions.axios || { };
        const configData = (logOptions.data === true && (_.isObject(axiosConfig.data) || typeof axiosConfig.data === 'string')) ? serializeLogValue(axiosConfig.data) : null;
        const logLevel = winstonLogLevelName(logOptions.logLevel as LogLevel);
        const logger: ExternalLogger = options.logger || ZeddemoreLogger.getLogger(options);
        if (!logger) return;
        const colorize = options.colorize ?? logger.colorize ?? true;
        const _method = _request?.method || axiosResponse.config?.method?.toUpperCase() || null;
        const method = _method ? (colorize ? chalkHttpVerbs(_method) : _method) : null;
        const _headers = axiosResponse.headers || null;
        const _data = axiosResponse.data ?? null;
        const path = _request?.path || axiosResponse.config?.url || '';
        const prefix = logOptions.prefix ? `[${ logOptions.prefix }]` : null;
        const responseData = (logOptions.response === true && (_.isObject(_data) || typeof _data === 'string')) ? serializeLogValue(_data) : null;
        const status = colorize ? chalkHttpStatuses(axiosResponse.status) : axiosResponse.status;
        const _duration = axiosResponse.duration;
        const duration = formatAxiosDuration(_duration, options.responseTimeDigits ?? logger.responseTimeDigits);
        const contentLengthDigits = logOptions.contentLengthDigits ?? logger.contentLengthDigits ?? defaults.contentLengthDigits;
        const contentLength = formatAxiosContentLength(_headers, _data, contentLengthDigits);
        const parts = [ prefix, method, path, configData, status, responseData, duration, contentLength ];
        const message = _.compact(parts).join(' ');
        (logger as ExternalLogger & Record<string, (...args: unknown[]) => void>)[ logLevel ](message);
    }

    static writeLdapResponseLog(ldapResponse: LdapResponseData | null | undefined, logOptions?: ExternalLogOptions, options?: ExternalLoggerOptions): void {
        logOptions = logOptions || { };
        options = options || { };
        if (!_.isObject(ldapResponse) || !_.isObject(ldapResponse.req)) return;
        const _request = ldapResponse.req;
        const _response = ldapResponse.res || { };
        const _logLevel = logOptions.logLevel !== undefined && isWinstonLogLevel(logOptions.logLevel) ? logOptions.logLevel : wll.HTTP;
        const logLevel = winstonLogLevelName(_logLevel);
        const logger: ExternalLogger = options.logger || ZeddemoreLogger.getLogger(options);
        if (!_.isObject(logger)) return;
        const colorize = options.colorize ?? logger.colorize ?? true;
        const _content = ldapResponse.content || null;
        const _contentLength = objectBytes(_content);
        const _dn = ldapResponse.dn || ((_.isObject(_request.dn) || _.isString(_request.dn)) ? _request.dn.toString() : null);
        const _filter = ldapResponse.filter || (_.isObject(_request.filter) ? _request.filter.toString() : null);;
        const _statusCode = _response.status || _response.code || 0;
        const isError = (_statusCode > 0);
        const _requestType = _request.type;
        const requestOperationEntry = _.find(ldapRequestOperationMap, { type: _requestType });
        const _operation = ldapResponse.operation || (_.isObject(requestOperationEntry) ? requestOperationEntry.operation : null);
        const _status = isError ? _response.name : 'OK';
        const _startTime = _request.startTime;
        const prefix = logOptions.prefix ? `[${ logOptions.prefix }]` : null;
        const operation = _.isString(_operation) ? (colorize ? chalkLdapOperation(_operation) : _operation) : null;
        const dn = _.isString(_dn) ? (colorize ? chalk.bold(_dn) : _dn) : null;
        const filter = _.isString(_filter) ? (colorize ? chalk.hex(hc.LIGHT_GRAY)(_filter) : _filter) : null;
        const statusCode = _.isInteger(_statusCode) ? (colorize ? chalkLdapStatuses(_statusCode) : String(_statusCode)) : null;
        const status = _.isInteger(_statusCode) ? (colorize ? chalkLdapStatuses(_statusCode, _status) : (_status || String(_statusCode))) : null;
        const responseTime = durationConverted(_startTime as Parameters<typeof durationConverted>[0], null, { digits: 0 });
        const contentLengthDigits = logOptions.contentLengthDigits ?? logger.contentLengthDigits ?? defaults.contentLengthDigits;
        const contentLength = _.isNumber(_contentLength) ? `- ${ convertBytes(_contentLength, { decimals: contentLengthDecimals(contentLengthDigits) }) }` : null;
        const parts = [ prefix, operation, dn, filter, statusCode, status, responseTime, contentLength ];
        const message = _.compact(parts).join(' ');
        (logger as ExternalLogger & Record<string, (...args: unknown[]) => void>)[ logLevel ](message, { ldap: true } );
    }

}

export default ZeddemoreLogger;
