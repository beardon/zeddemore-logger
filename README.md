# zeddemore-logger

Node.js logging with Winston and Morgan, with request and caller context.

## Installation

Node.js 22.18.0 or later is required. npm normally warns about unsupported
versions; enable `engine-strict` to reject them during installation.
The CommonJS build requires Node.js's `require(esm)` support to remain enabled.
Node.js 23.0.0 emits an experimental warning when loading this build.

```sh
npm install zeddemore-logger
```

Upgrading from 2.x? See the [migration guide](MIGRATING.md).

## Quick start

ES modules:

```js
import { log } from 'zeddemore-logger';

const logger = log({ colorize: false });
logger.info('Application started');
```

CommonJS:

```js
const { log } = require('zeddemore-logger');

const logger = log({ colorize: false });
logger.info('Application started');
```

For middleware and instance-level configuration, use `ZeddemoreLogger`:

```js
import { ZeddemoreLogger } from 'zeddemore-logger';

const logger = new ZeddemoreLogger({ logLevel: 'http', colorize: false });
logger.logger.info('Application started');
```

## Logger configuration

### Shared, request, and user loggers

The instance's shared `logger` is created lazily using constructor-supplied
logger options. A supplied `logger` is used directly. Calling `createLogger` or
`createLoggerController` explicitly replaces the shared logger and uses the
options passed to that call.

`createRequestLogger` and `createUserLogger` create independent loggers without
replacing the shared logger. Custom Winston transports on the shared logger are
not automatically copied to them.

### Log levels

User loggers apply their selected level to Winston and built-in transports. If
no user level is selected, they use the configured default. Explicit levels on
custom Winston transports take precedence for those transports.

Changing an instance's `logLevel` updates its current shared Winston logger and
built-in transports, but not existing request or user loggers or custom
transport levels. Before the shared logger is created, an explicit constructor
`level` takes precedence over `logLevel`.

Numeric levels follow Winston's npm levels. For example, on a
`ZeddemoreLogger` instance, `logger.log(0)('message')` logs at error level.

### Formats, colors, and messages

Logger creation accepts Winston format instances, zero-argument format
factories, and built-in format names through `formats`. Custom formats run
before the defaults; pass an instance when the format needs options.

Set `colorize: false` to disable default Winston level colors and
instance-generated startup colors. Axios and LDAP helpers also honor
`colorize`: their final options override the supplied controller's current
setting, with colors enabled by default if neither specifies one. These
settings do not remove colors from custom formats or user-supplied messages.

Non-string messages are rendered as text. Structured messages retain JSON
formatting, with circular references marked as `[Circular]` and nested BigInts
rendered as strings.

Error objects and errors supplied in `err` or `error` metadata include their
stack traces when available. Other error properties are not automatically
included. Error messages and stacks can contain sensitive information.

Startup logs include `NODE_APP_INSTANCE` when set, except for `0`, which is
omitted for compatibility.

## HTTP request logging

For an Express app, register the request and Morgan middleware:

```js
import express from 'express';
import { ZeddemoreLogger } from 'zeddemore-logger';

const app = express();
const logger = new ZeddemoreLogger({ logLevel: 'http' });

app.use(logger.requestLoggerMiddleware);
app.use(logger.morganMiddleware());
```

Morgan uses the instance's `morganFormat` unless overridden in
`morganMiddleware` options. Both accept named Morgan formats and custom format
strings. Morgan uses the request user's logger when available, or the shared
logger otherwise; the logger's level still controls whether HTTP messages are
emitted. Disabling Morgan output does not disable Sequelize API-call logging.

Set `decodeUrls: false` to preserve URL encoding in the default Morgan format.
Custom formats can explicitly choose `:url` or `:decoded-url`. URLs can contain
query strings, so avoid placing credentials in them.

Custom synchronous `userGetFn` callbacks receive the request and response and
may use either argument, default parameters, or rest parameters. The request
logger's temporary user container does not take precedence over an authenticated
`req.user` or `req.locals.user`; an explicitly supplied or populated
`res.locals.user` retains its existing priority.

Request and user middleware and database API-call logs use Express `req.ip`,
falling back to the socket address. They do not directly trust request-body IPs,
forwarded headers, or `user.ipAddress`. Configure Express `trust proxy` for the
actual trusted proxies; an overly broad setting can allow spoofed IPs. Request
and user log prefixes display loopback addresses as `localhost`; database logs
retain the address.

## Axios and LDAP

Axios response and error helpers use available request or configuration details
even when the response has no `request` object. Errors without a response
include available request details, error code, and error message; request bodies
and headers are not included.

Axios bodies are omitted by default. Pass `{ response: true }` as the log
options to include a response body, or
`{ data: true, axios: { data: requestBody } }` to include a request body in a
response log. Both options require the literal boolean `true`; truthy values
such as the string `"false"` do not enable body logging. Only opt in when the
body is safe to log.

Opt-in string bodies are JSON-quoted; structured bodies mark circular references
as `[Circular]` and render BigInts as strings. Axios URLs can contain query
strings, and error messages can also contain sensitive information.

LDAP response logs accept Winston level names or numeric IDs through `logLevel`;
the default for an omitted or invalid level is `http`.

## Database logging

When `suppressNonMutatingRequestApiCallLogging` is enabled, API-call database
logging retains POST, PUT, PATCH, and DELETE requests. The separate
`suppressSuccessfulRequestApiCallLogging` setting still applies.

Database API-call logs do not store bearer or query tokens or automatically
copy user properties into metadata. They retain user and client IDs and include
only metadata explicitly supplied to `morganMiddleware({ metadata })`; avoid
putting secrets in that metadata. Existing records are not modified, and
database schemas that require a token must be updated.

Route logging uses atomic counter increments and requires a Sequelize model with
`findCreateFind` and `update`, a non-null numeric `count`, and a unique database
constraint on `route`. Resolve existing null counts and duplicate routes before
enforcing these constraints. Route writes run independently of the request's
transaction; `lastCalledAt` is updated separately and cannot be replaced by an
older request timestamp. Invalid route patterns and other route logging failures
are reported without blocking the request. The configured route array is
available as `logger.values.apiRoutes`.

## Size and duration formatting

Morgan and Axios logs format valid `Content-Length` values, including zero.
The default Morgan format and Axios logs use `contentLengthDigits`; custom
Morgan tokens can specify precision, for example `:content-length-format[1]`.
Axios falls back to the response-data size for missing or invalid headers.

LDAP content sizes also use `contentLengthDigits`. Axios and LDAP log options
take precedence over the supplied controller's creation-time setting; both
default to two decimal places when neither is available.

In Morgan string formats, `:response-time-format` uses the instance's
`responseTimeDigits` unless the token specifies precision, for example
`:response-time-format[1]`. Axios helpers accept `responseTimeDigits` in their
final options argument, then use the supplied logger's setting, or two decimal
places if neither is available.

The legacy `durationConverted` helper accepts Luxon dates or numeric Unix
timestamps in milliseconds, including zero. An omitted, null, or invalid end
date uses the current time; an invalid start date returns `null`. Duration
helpers `durationConverted` and `convertMilliseconds` accept integer `digits`
from 0 to 100 and default to two digits when the precision is invalid.

## TypeScript and compatibility

TypeScript declarations are included for ESM, CommonJS, and legacy
`zeddemore-logger/lib/*` subpaths, which remain CommonJS. Resolving legacy
subpath types requires Node16, NodeNext, or bundler module resolution. The
source builds with TypeScript strict mode.

Configuration and middleware types, including `ZeddemoreLoggerOptions`,
`LoggerStartupOptions`, `LoggerRequest`, and `LoggerResponse`, are exported
from the package.

Controllers and request middleware can be shared between ESM and CommonJS,
including the legacy subpaths. Their class identities remain distinct, so
cross-build `instanceof` checks do not match. The legacy
`ZeddemoreLoggerController` ignores log calls until a Winston logger is
assigned; calls made before assignment are not retained.

## Development

Source files are in `src`:

| Command | Purpose |
| --- | --- |
| `npm run lint` | Check code style and common errors. |
| `npm run lint:fix` | Apply automatic lint fixes. |
| `npm run typecheck` | Type-check the source. |
| `npm run build` | Generate ESM, CommonJS, and declaration files in `dist`. |
| `npm test` | Build and exercise both package entry points. |

Linting requires Node.js 22.18 or later in the 22.x line, or 24.11 and later,
and parses TypeScript without type-aware rules. `npm pack` and `npm publish`
build the package automatically.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.
See [CHANGELOG.md](CHANGELOG.md) for version history.
See [SECURITY.md](SECURITY.md) for private vulnerability reporting.

## License

[MIT](LICENSE)
