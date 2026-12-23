// Copyright (c) 2025-2026 by Beardon Services, Inc.

import _ from 'lodash';
import winston from 'winston';

import * as enums from './enums.js';

const { Logger } = winston;
const { winstonLogLevelNames: wlln } = enums;

type LogLevelName = 'error' | 'warn' | 'info' | 'http' | 'ldap' | 'verbose' | 'debug' | 'silly';
type LevelMethod = (...args: unknown[]) => void;

const controllerBrand = '__zeddemoreLoggerController__';

export type ZeddemoreLoggerControllerOptions = {
    colorize?: boolean | (() => boolean);
    contentLengthDigits?: number;
    logger?: winston.Logger | null;
    responseTimeDigits?: number;
};

class ZeddemoreLoggerController {

    #winstonLogger: winston.Logger | null = null;
    #colorize?: boolean | (() => boolean);

    declare readonly [controllerBrand]: true;
    contentLengthDigits?: number;
    responseTimeDigits?: number;

    declare error: LevelMethod;
    declare warn: LevelMethod;
    declare info: LevelMethod;
    declare http: LevelMethod;
    declare ldap: LevelMethod;
    declare verbose: LevelMethod;
    declare debug: LevelMethod;
    declare silly: LevelMethod;

    constructor(options?: ZeddemoreLoggerControllerOptions) {
        options = options || { };
        Object.defineProperty(this, controllerBrand, { value: true });
        for (const levelName of Object.values(wlln) as LogLevelName[]) this[ levelName ] = this.#noop;
        this.logger = options.logger;
        this.#colorize = options.colorize;
        this.contentLengthDigits = options.contentLengthDigits;
        this.responseTimeDigits = options.responseTimeDigits;
    }

    get colorize(): boolean | undefined {
        return typeof this.#colorize === 'function' ? this.#colorize() : this.#colorize;
    }

    get hasWinstonLogger(): boolean {
        return (this.#winstonLogger instanceof Logger);
    }

    get logger(): winston.Logger | null {
        return this.#winstonLogger;
    }

    set logger(value: winston.Logger | null | undefined) {
        if (value instanceof Logger) {
            this.#winstonLogger = value;
            this.#buildWinstonLogLevelFunctions(this.#winstonLogger);
        }
    }

    #buildWinstonLogLevelFunctions(logger: winston.Logger): void {
        if (!(logger instanceof Logger)) return
        const levelLogger = logger as winston.Logger & Partial<Record<LogLevelName, LevelMethod>>;
        for (const levelName of Object.values(wlln) as LogLevelName[]) {
            if (_.isFunction(levelLogger[ levelName ])) {
                this[ levelName ] = (...args: unknown[]) => {
                    levelLogger[ levelName ]!(...args);
                }
            } else {
                this[ levelName ] = () => this.#noop();
            }
        }
    }

    child = (...args: Parameters<winston.Logger['child']>): winston.Logger | void => {
        if (this.hasWinstonLogger) return this.#winstonLogger!.child(...args);
        return this.#noop();
    }

    log = (options: winston.LogEntry): winston.Logger | void => {
        if (this.hasWinstonLogger) return this.#winstonLogger!.log(options);
        return this.#noop()
    }

    #noop = (): void => {
        // No operation function, used to prevent errors when logger methods are called but no logger is set.
    }

}

function isZeddemoreLoggerController(value: unknown): value is ZeddemoreLoggerController {
    return typeof value === 'object' && value !== null
        && Object.prototype.hasOwnProperty.call(value, controllerBrand)
        && (value as { [controllerBrand]?: unknown })[ controllerBrand ] === true;
}

export { isZeddemoreLoggerController };
export default ZeddemoreLoggerController;
