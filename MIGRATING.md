# Migrating from 2.x to 3.x

Review these changes before upgrading an existing application. See the
[README](README.md) for the full configuration reference. Examples are
independent and use existing application variables where noted.

## Runtime and imports

Use Node.js 22.18.0 or later. npm warns about an unsupported runtime by default;
`engine-strict` makes it an installation error.

The package now provides both ESM and CommonJS entry points:

```js
// ESM
import { ZeddemoreLogger } from 'zeddemore-logger';
```

```js
// CommonJS
const { ZeddemoreLogger } = require('zeddemore-logger');
```

Existing `zeddemore-logger/lib/*` imports remain CommonJS-compatible. Package
exports are limited to the main entry point, those legacy subpaths, and
`package.json`. TypeScript users resolving legacy subpaths need Node16,
NodeNext, or bundler module resolution.

ESM and CommonJS controllers interoperate, but their classes have different
identities. Do not use a controller from one build in an `instanceof` check
against the other build's class.

## Request IP addresses

Request, user, and API-call logs now use Express `req.ip`, with a socket-address
fallback. They no longer directly trust request-body IPs, `user.ipAddress`, or
forwarded headers. If the application is behind a proxy, configure Express
`trust proxy` for the actual deployment before registering middleware.

For example, if the only trusted proxy connects over loopback:

```js
app.set('trust proxy', 'loopback');
```

Do not use a blanket `true` setting unless every possible path to the
application is trusted. See the
[Express proxy guide](https://expressjs.com/en/guide/behind-proxies.html).

## API-call database logs

API-call records no longer automatically include bearer or query tokens, or
copy user properties into metadata. User and client IDs are still recorded.
Update schemas that require a `token` value, and review consumers that relied
on the removed metadata. Existing records are not modified.

Provide only safe, explicit metadata when registering Morgan middleware:

```js
app.use(logger.morganMiddleware({ metadata: { service: 'catalog' } }));
```

Avoid putting credentials or other sensitive values in metadata. Disabling
Morgan output does not disable API-call database logging. Also,
`suppressNonMutatingRequestApiCallLogging` now retains POST and PATCH in
addition to PUT and DELETE; review database volume and retention settings.

## Route database logs

Route logging now uses atomic increments and requires a Sequelize model with
static `findCreateFind` and `update` methods. Returned instances must support
`increment`. The database must enforce a unique `route` and a non-null numeric
`count`.

Before deploying, consolidate duplicate routes according to your application's
data-retention and foreign-key requirements, replace null counts with
appropriate values, and add the database constraints in a migration. Changing
the model definition alone does not migrate an existing table.

For example, with existing `sequelize` and Express `app` instances:

```js
import { DataTypes } from 'sequelize';
import { ZeddemoreLogger } from 'zeddemore-logger';

const RouteLog = sequelize.define('RouteLog', {
    route: { type: DataTypes.STRING, allowNull: false, unique: true },
    count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    lastCalledAt: { type: DataTypes.DATE },
    method: { type: DataTypes.STRING },
}, { timestamps: false });

const logger = new ZeddemoreLogger({
    apiRoutes: [{ path: '/api/widgets', regexp: /^\/api\/widgets$/ }],
    routeSequelizeLogging: true,
    routeSequelizeModel: RouteLog,
});
app.use(logger.routeLoggingMiddleware);
```

Route writes run asynchronously outside the request transaction. Count and
`lastCalledAt` updates are separate; an older request cannot replace a newer
timestamp. Do not rely on these writes committing or rolling back with the
request's transaction.

## Axios body logging

Axios error response bodies are no longer logged by default. Response and
request body options require literal `true`, not merely a truthy value. Opt in
only for data that is safe to log:

```js
ZeddemoreLogger.writeAxiosResponseLog(response, { response: true });
ZeddemoreLogger.writeAxiosErrorLog(error, { response: true });
ZeddemoreLogger.writeAxiosResponseLog(response, {
    data: true,
    axios: { data: safeRequestBody },
});
```

The request-body option applies to response logs; network errors without a
response do not include request bodies or headers. URLs, error messages, and
explicitly included bodies can contain sensitive data.

## Logger context and TypeScript

`createRequestLogger` and `createUserLogger` no longer replace the shared
logger. They create independent loggers and do not automatically inherit
custom transports from the shared logger. Review applications that relied on
the shared logger changing or on custom transport output for request logs.

Generated declarations now expose nullable values, including the base logger's
`values.defaultLabel` and the default entry's `winstonName` in `logLevelMap`.
Handle `null` in TypeScript consumers that read these values.
