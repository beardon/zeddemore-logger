// Copyright (c) 2025-2026 by Beardon Services, Inc.

import { winstonLogLevelIdName } from './logging.js';
import ZeddemoreLogger from './ZeddemoreLogger.js';
export type { CustomCallerSetting, LoggerUser, LogMetadata, UserContext, UserGetFunction, ZeddemoreBaseOptions } from './ZeddemoreBase.js';
export type {
    AxiosResponseData,
    ExternalLoggerOptions,
    ExternalLogOptions,
    LdapResponseData,
    LoggerCreationOptions,
    LoggerPackage,
    LoggerRequest,
    LoggerResponse,
    LoggerRoute,
    LoggerRouteSequelizeModel,
    LoggerSequelizeModel,
    LoggerStartupOptions,
    MorganMiddlewareOptions,
    SequelizeRoute,
    SequelizeAtomicRoute,
    ZeddemoreLoggerOptions,
} from './ZeddemoreLogger.js';

import * as enums from './enums.js';

export { enums, winstonLogLevelIdName, ZeddemoreLogger };
export const log = ZeddemoreLogger.getLogger;
export const logLevelIdToWinstonLogLevelName = winstonLogLevelIdName;
export const winstonLogLevelIdToName = winstonLogLevelIdName;
export const writeAxiosErrorLog = ZeddemoreLogger.writeAxiosErrorLog;
export const writeAxiosLog = ZeddemoreLogger.writeAxiosResponseLog;
export const writeAxiosResponseLog = ZeddemoreLogger.writeAxiosResponseLog;
export const writeLdapResponseLog = ZeddemoreLogger.writeLdapResponseLog;

const api = {
    enums,
    log: ZeddemoreLogger.getLogger,
    logLevelIdToWinstonLogLevelName: winstonLogLevelIdName, // deprecated naming
    winstonLogLevelIdName,
    winstonLogLevelIdToName: winstonLogLevelIdName, // deprecated naming
    writeAxiosErrorLog: ZeddemoreLogger.writeAxiosErrorLog,
    writeAxiosLog: ZeddemoreLogger.writeAxiosResponseLog, // deprecated
    writeAxiosResponseLog: ZeddemoreLogger.writeAxiosResponseLog,
    writeLdapResponseLog: ZeddemoreLogger.writeLdapResponseLog,
    ZeddemoreLogger,
};

export default api;
