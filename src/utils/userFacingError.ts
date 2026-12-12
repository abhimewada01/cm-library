import { ApiError } from '../api/httpTransport';

const technicalText = /(?:\bat\s+[^\n]+\(?[^\n]*:\d+:\d+|(?:TypeError|ReferenceError|SyntaxError|Invariant Violation|Minified React error)|(?:\.tsx?|\.jsx?|\/src\/|\\src\\).*\d+)/i;

/** Only expose deliberate API messages; runtime/source details stay in logs. */
export function userFacingError(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.message.trim() && error.message.length < 240 && !technicalText.test(error.message)) {
    return error.message;
  }
  return fallback;
}
