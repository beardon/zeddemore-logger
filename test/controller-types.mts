import winston from 'winston';
import ZeddemoreLoggerController from '../dist/types/esm/ZeddemoreLoggerController.js';

const controller = new ZeddemoreLoggerController({ contentLengthDigits: 0 });
controller.info('not logged without a Winston logger');
controller.logger = winston.createLogger();
controller.info('message', { requestId: '123' });
const digits: number | undefined = controller.contentLengthDigits;
const colorize: boolean | undefined = controller.colorize;
const logger: winston.Logger | null = controller.logger;
const child: winston.Logger | void = controller.child({ requestId: '123' });
const result: winston.Logger | void = controller.log({ level: 'info', message: 'message' });
void [ logger, child, result, digits, colorize ];

// @ts-expect-error The underlying logger must be a Winston logger.
new ZeddemoreLoggerController({ logger: 'logger' });
// @ts-expect-error Log entries require a level and message.
controller.log({ message: 'message' });
