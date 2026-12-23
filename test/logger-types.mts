import {
    ZeddemoreLogger,
    type LoggerRequest,
    type LoggerResponse,
    type LoggerRoute,
    type LoggerRouteSequelizeModel,
    type LoggerSequelizeModel,
    type LoggerStartupOptions,
    type ZeddemoreLoggerOptions,
} from 'zeddemore-logger';
import type { RequestHandler } from 'express';
import type { AxiosError, AxiosResponse } from 'axios';
import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';
import { Model } from 'sequelize';
import winston from 'winston';

const model: LoggerSequelizeModel = {
    create: () => undefined,
    findOne: async () => ({ count: 1, lastCalledAt: new Date(), save() {} }),
};
const options: ZeddemoreLoggerOptions = {
    apiCallSequelizeModel: model,
    apiRouteCategories: [ 'api' ],
    apiRoutes: [ { path: '/users', regexp: /^\/users$/ } ],
    colorize: false,
};
const logger = new ZeddemoreLogger(options);
const startup: LoggerStartupOptions = { routes: [ '/users' ], packages: [ { name: 'example', version: '1.0' } ] };
logger.logServerStartup(startup);
logger.createUserLogger(null, 'alice', 'info');
const customFormat = winston.format((info) => info);
logger.createLogger({ formats: [ customFormat, customFormat(), winston.format.timestamp() ] });
logger.log('info')('message');
logger.log(0)('error message');
const modelOrNull: LoggerSequelizeModel | null = logger.values.apiCallSequelizeModel;
const versionOrNull: string | null = logger.values.apiVersion;
const routes: LoggerRoute[] = logger.values.apiRoutes;
void [ modelOrNull, versionOrNull, routes ];

declare const req: LoggerRequest;
declare const res: LoggerResponse;
logger.requestLoggerMiddleware(req, res, () => {});
logger.morganMiddleware()(req, res, () => {});
ZeddemoreLogger.writeAxiosResponseLog({ status: 200, request: { method: 'GET' }, headers: { 'content-length': '5' } });
ZeddemoreLogger.writeLdapResponseLog({ req: { type: 'SearchRequest' } });
ZeddemoreLogger.writeLdapResponseLog({ req: { type: 'SearchRequest' } }, { logLevel: 'error' });

// @ts-expect-error Log levels must be strings or numbers.
logger.log(false);
// @ts-expect-error Format factories must return a Winston format.
logger.createLogger({ formats: () => 'not a format' });
// @ts-expect-error Route regular expressions must be strings or RegExp values.
new ZeddemoreLogger({ apiRoutes: [ { path: '/users', regexp: 42 } ] });
// @ts-expect-error The API version can be absent.
const version: string = logger.values.apiVersion;
// @ts-expect-error API routes are an array, not a boolean.
const routesEnabled: boolean = logger.values.apiRoutes;
// @ts-expect-error Axios response status codes must be numeric.
ZeddemoreLogger.writeAxiosResponseLog({ status: '200' });
void [ version, routesEnabled ];

declare const useMiddleware: (handler: RequestHandler) => void;
useMiddleware(logger.requestLoggerMiddleware);
useMiddleware(logger.routeLoggingMiddleware);
useMiddleware(logger.userLoggerMiddleware);
useMiddleware(logger.morganMiddleware());
declare const axiosResponse: AxiosResponse;
declare const axiosError: AxiosError;
ZeddemoreLogger.writeAxiosResponseLog(axiosResponse);
ZeddemoreLogger.writeAxiosErrorLog(axiosError);
ZeddemoreLogger.writeAxiosErrorLog({ code: 'ECONNABORTED', message: 'timeout', config: { method: 'get', url: '/users' } });
ZeddemoreLogger.writeAxiosResponseLog(axiosResponse, {}, { responseTimeDigits: 0 });
ZeddemoreLogger.writeAxiosErrorLog(axiosError, {}, { responseTimeDigits: 3 });
declare const sequelizeModel: {
    create(values: { userId: number }): Promise<object>;
    findOne(): Promise<{ userId: number } | null>;
};
new ZeddemoreLogger({ apiCallSequelizeModel: sequelizeModel });

class RouteModel extends Model<InferAttributes<RouteModel>, InferCreationAttributes<RouteModel>> {
    declare route: string;
    declare count: number;
    declare lastCalledAt: Date;
    declare method: CreationOptional<string | null>;
}
const routeModel: LoggerRouteSequelizeModel = RouteModel;
new ZeddemoreLogger({ routeSequelizeModel: routeModel });
