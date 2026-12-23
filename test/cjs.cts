import logger = require('zeddemore-logger');
import LegacyLogger = require('zeddemore-logger/lib/ZeddemoreLogger');
import LegacyLoggerJs = require('zeddemore-logger/lib/ZeddemoreLogger.js');
import LegacyBase = require('zeddemore-logger/lib/ZeddemoreBase');
import LegacyController = require('zeddemore-logger/lib/ZeddemoreLoggerController.js');
import defaults = require('zeddemore-logger/lib/defaults');
import logging = require('zeddemore-logger/lib/logging');
import colorMappings = require('zeddemore-logger/lib/mappings/color_mappings');
import mappings = require('zeddemore-logger/lib/mappings/log_mappings.js');
import legacyApi = require('zeddemore-logger/lib/zeddemore-logger');
import typedef = require('zeddemore-logger/lib/typedef');

logger.log().info('hello');
new logger.ZeddemoreLogger().createLogger().error('failure');
logger.winstonLogLevelIdName(logger.enums.winstonLogLevels.INFO);
new LegacyLogger().logger.info('legacy');
new LegacyLoggerJs().logger.info('legacy .js');
new LegacyBase({ colorize: false });
new LegacyController().info('legacy controller');
const defaultLevel: string = defaults.winstonLogLevelName;
const legacyLevel: string = logging.winstonLogLevelIdName(0);
const legacyMappingCount: number = mappings.logLevelMap.length;
const legacyOptions: legacyApi.ZeddemoreLoggerOptions = { colorize: false };
defaults.consoleDirExtensionDepth = 2;
defaults.consoleDirExtensionDepth = null;
colorMappings.httpStatusColors[0].style.back = 31;
colorMappings.packageColors[0].style.back = '#ffffff';
legacyApi.log().info('legacy entry');
void [ defaultLevel, legacyLevel, legacyMappingCount, legacyOptions, typedef ];

// @ts-expect-error Legacy log-level IDs must be numeric.
logging.winstonLogLevelIdName('info');
// @ts-expect-error Legacy logger options retain their types.
new LegacyLogger({ colorize: 'yes' });
// @ts-expect-error Console depth must be numeric or null.
defaults.consoleDirExtensionDepth = 'all';
// @ts-expect-error ANSI background colors must be numeric or null.
colorMappings.httpStatusColors[0].style.back = 'red';
// @ts-expect-error The default log-level entry has no Winston name.
const requiredLevelName: string = mappings.logLevelMap[0].winstonName;
// @ts-expect-error A base logger's label can be null.
const requiredLabel: string = new LegacyBase().values.defaultLabel;
void [ requiredLevelName, requiredLabel ];
