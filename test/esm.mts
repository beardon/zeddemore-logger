import api, { enums, log, winstonLogLevelIdName, ZeddemoreLogger, type ZeddemoreLoggerOptions } from 'zeddemore-logger';
import LegacyLogger from 'zeddemore-logger/lib/ZeddemoreLogger.js';
import legacyApi from 'zeddemore-logger/lib/zeddemore-logger';
import legacyDefaults from 'zeddemore-logger/lib/defaults';
import { winstonLogLevelIdName as legacyLevelName } from 'zeddemore-logger/lib/logging.js';
import { logLevelMap } from 'zeddemore-logger/lib/mappings/log_mappings';

log().info('hello');
const options: ZeddemoreLoggerOptions = { colorize: false, logLevel: 'info' };
log(options);
new ZeddemoreLogger().createRequestLogger().http('request');
api.log().warn('warning');
winstonLogLevelIdName(enums.winstonLogLevels.INFO);
new LegacyLogger().logger.info('legacy ESM');
legacyApi.log().info('legacy ESM entry');
const legacyController = legacyApi.log();
log({ logger: legacyController });
new ZeddemoreLogger({ logger: legacyController });
legacyApi.log({ logger: log() });
ZeddemoreLogger.writeAxiosResponseLog({ status: 200 }, {}, { logger: legacyController });
legacyApi.writeAxiosResponseLog({ status: 200 }, {}, { logger: log() });
const legacyDefaultLevel: string = legacyDefaults.winstonLogLevelName;
const legacyLevel: string = legacyLevelName(0);
const legacyMappingCount: number = logLevelMap.length;
void [ legacyDefaultLevel, legacyLevel, legacyMappingCount ];
// @ts-expect-error Log levels passed to this function are numeric.
winstonLogLevelIdName('info');
// @ts-expect-error Unknown logger methods are not part of the API.
log().missing('hello');
// @ts-expect-error Colorization is a boolean option.
log({ colorize: 'yes' });
