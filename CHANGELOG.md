# Changelog

This changelog is reconstructed from the repository's mainline Git history.
Dates are version-commit dates, not verified publication dates. Versions
2.3.3 through 2.3.6 and 2.4.0 through 2.4.2 have Git tags; other historical
entries are version values found in `package.json` and may not have been
published. Historical entries describe behavior at the time, which may have
changed in later versions.

## 3.0.0 - 2026-12-23

### Added

- Migrated the source to TypeScript and added ESM and CommonJS builds,
  declarations, legacy CommonJS subpath wrappers, and mixed-build controller
  interoperability. Controller classes from different builds remain distinct
  for `instanceof` checks.
- Added runtime and TypeScript tests, ESLint configuration, a contribution
  guide, and an MIT license.
- Added a 2.x-to-3.x migration guide.
- Added a security reporting policy and weekly Dependabot version updates.

### Changed

- Request and user loggers retain independent context and do not replace the
  shared logger. Custom shared Winston transports are not automatically copied
  to them. Constructor logger options configure the lazy shared logger.
- Request IP logging uses Express `req.ip`, falling back to the socket, rather
  than directly trusting forwarded headers or body/user IP addresses. Configure
  Express `trust proxy` for the deployment.
- API-call database logs no longer automatically store bearer or query tokens or
  copy user properties into metadata. Schemas that require a token need updating.
- Route logging uses atomic increments and conditional timestamp updates. It
  requires a unique `route`, a non-null numeric `count`, and a Sequelize model
  implementing `findCreateFind` and `update`; writes run outside the request
  transaction.
- Axios bodies are omitted by default and require literal `true` opt-ins to log.
  Logs, URLs, and explicitly included bodies can contain sensitive data.
- Enabled strict TypeScript checking and corrected declaration nullability for
  logger values and log-level mappings.
- Changed the package license from `UNLICENSED` to MIT.
- Declared Node.js 22.18.0 as the minimum supported runtime.
- Updated compatible runtime and development dependencies. The CommonJS build
  now loads ESM-only dependencies using Node.js's `require(esm)` support.

### Fixed

- Preserve error messages and stack traces, authenticated user context, shared
  logger levels, and valid custom Winston and Morgan formats.
- Improve Axios network-error and response logging, LDAP log levels, content
  length and duration formatting, and `colorize: false` behavior.
- Keep database logging failures from blocking requests and report failed writes.
- Restored colored HTTP status codes in Morgan route logs.
- Updated Sequelize's development-only UUID dependency to address an npm audit
  advisory.

## 2.4.3 - 2026-12-23

- Added Node-SSH package coloring to startup package logs.

## 2.4.2 - 2026-11-11

- Added an option to retain or remove package version range operators in startup
  logs.

## 2.4.1 - 2026-11-10

- Improved package version logging with numeric versions and additional package
  color mappings.

## 2.4.0 - 2026-10-19

- Bumped the version following removal of the email transport and removed
  email-related package keywords.

## 2.3.7 - 2026-10-19

- Removed the email transport and its dependencies. This untagged intermediate
  version was followed by 2.4.0.

## 2.3.6 - 2026-10-05

- Updated Nodemailer to version 10.

## 2.3.5 - 2026-09-25

- Updated Morgan and Nodemailer dependencies.

## 2.3.4 - 2026-09-08

- Highlighted Node.js in server listening messages.

## 2.3.3 - 2026-09-01

- Emphasized the environment in server listening messages and added a GitHub
  Actions npm publishing workflow.

## 2.3.2 - 2026-08-28

- Standardized server information logging names.

## 2.3.1 - 2026-08-20

- Corrected LDAP request operation type names.

## 2.3.0 - 2026-08-20

- Added LDAP request logging.

## 2.2.12 - 2026-08-18

- Removed Express-specific wording from the package description and server
  listening message.

## 2.2.11 - 2026-07-24

- Updated Morgan.

## 2.2.10 - 2026-06-22

- Updated Nodemailer.

## 2.2.9 - 2026-06-16

- Improved email transport handling of object messages and updated Nodemailer.

## 2.2.8 - 2026-06-09

- Updated UUID.

## 2.2.7 - 2026-05-13

- Improved parsing of IP address chains.

## 2.2.6 - 2026-05-13

- Corrected `X-Forwarded-For` parsing.

## 2.2.5 - 2026-05-11

- Added listener host and IP version information to startup logs.

## 2.2.4 - 2026-04-13

- Added Nodemailer package coloring to startup logs.

## 2.2.3 - 2026-04-09

- Only assigned an email logger to the controller when email logging was enabled
  and configured.

## 2.2.2 - 2026-04-08

- Corrected Winston log formatting for transports.

## 2.2.1 - 2026-04-08

- Adjusted the server startup display.

## 2.2.0 - 2026-04-08

- Removed the progress bar integration and `cli-progress`.

## 2.1.2 - 2026-04-08

- Updated Nodemailer.

## 2.1.1 - 2026-04-08

- Removed the email transport's mail-server username and password requirement.

## 2.1.0 - 2026-04-07

- Added email transport support for server and HTTP errors.

## 2.0.2 - 2026-03-17

- Corrected log-level name validation.

## 2.0.1 - 2025-08-20

- Added Winston `child` support to the logger controller.

## 2.0.0 - 2025-08-18

- Added progress bar support and reorganized the logger into separate classes.

## 1.2.5 - 2025-07-23

- Exported enums, improved Axios logging precision selection, and updated
  dependencies.

## 1.2.4 - 2025-07-16

- Made content-length and response-time precision configurable.

## 1.2.3 - 2025-07-16

- Improved option parsing and made Morgan URL decoding configurable.

## 1.2.2 - 2025-07-01

- Added the optional `console.dirp` extension for unlimited-depth output.

## 1.2.1 - 2025-03-28

- Corrected a static logger lookup call.

## 1.2.0 - 2025-03-28

- Added server startup information logging.

## 1.1.0 - 2025-03-26

- Added database logging for called routes and API calls.

## 1.0.7 - 2025-03-20

- Exposed the log level and updated color handling.

## 1.0.6 - 2025-03-10

- Improved user and logger lookup and assignment.

## 1.0.5 - 2025-03-07

- Added a response-size fallback when Axios `Content-Length` is missing.

## 1.0.4 - 2025-03-07

- Corrected the exported Axios error logger and logged errors at error level.

## 1.0.3 - 2025-03-07

- Added an Axios error log writer.

## 1.0.2 - 2025-03-06

- Moved some logging functions back to the logger instance.

## 1.0.1 - 2025-03-06

- Added and exposed static logger creation functions.

## 1.0.0 - 2025-03-06

- Addressed logger `this` binding issues.

## 0.0.1 - 2025-03-06

- Initial commit with Winston and Morgan logging.
