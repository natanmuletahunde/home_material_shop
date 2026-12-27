import { type DestinationStream, type Logger, pino } from 'pino';

/** Codes, tokens and passwords must never reach the logs (NFR-11). Bodies are not logged at all. */
const REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.code',
  '*.password',
  '*.totp',
  '*.refreshToken',
  '*.accessToken',
];

export function createLogger(level: string, destination?: DestinationStream): Logger {
  return pino({ level, redact: { paths: REDACT, censor: '[hidden]' } }, destination);
}
