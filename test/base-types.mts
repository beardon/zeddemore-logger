import ZeddemoreBase, { type UserGetFunction, type ZeddemoreBaseOptions } from '../dist/types/esm/ZeddemoreBase.js';

interface AppUser {
    email: string;
}

declare const appUser: AppUser;
const userGetFn: UserGetFunction = (_req, _res) => appUser;
const requestOnly: UserGetFunction = (req) => req.user;
const defaultResponse: UserGetFunction = (_req, res = {}) => res.user;
const restArguments: UserGetFunction = (...args) => args[ 1 ].user;
const options: ZeddemoreBaseOptions = {
    colorize: false,
    customCallerSettings: [ { caller: 'alice', color: { fore: '#ffffff' } } ],
    logLevel: 'info',
    userGetFn,
};
const base = new ZeddemoreBase(options);
const label: string | null = base.defaultLabel;
const prefix: string = base._buildLogMessagePrefix('info', { id: '12345678', caller: 'alice' });
interface RequestInfo { requestId: string }
declare const request: RequestInfo;
const requestId: unknown = base._getRequestId(request);
base.logLevel = 2;
base.contentLengthDigits = 3;
void [ label, prefix, requestId, requestOnly, defaultResponse, restArguments ];

// @ts-expect-error Colorization is a boolean option.
new ZeddemoreBase({ colorize: 'yes' });
// @ts-expect-error Caller settings require a caller name.
base.customCallerSettings = [ { color: { fore: '#ffffff' } } ];
// @ts-expect-error Metadata IDs must be strings when present.
base._structureMetadata({ id: 123 });
