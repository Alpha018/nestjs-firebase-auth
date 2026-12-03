import {
  TenantMismatchException,
  FirebaseAuthException,
  TokenExpiredException,
  TokenInvalidException,
  TokenRevokedException,
} from './firebase-auth.exception';

/**
 * Maps a raw error thrown by the Firebase Admin SDK's `verifyIdToken` (identified by its
 * `error.code`, e.g. `auth/id-token-expired`) to the matching typed `FirebaseAuthException`.
 * Unrecognized codes fall back to `TokenInvalidException`.
 */
export function mapFirebaseAuthError(error: unknown): FirebaseAuthException {
  const code = (error as { code?: string })?.code;

  switch (code) {
    case 'auth/session-cookie-expired':
    case 'auth/id-token-expired':
      return new TokenExpiredException();
    case 'auth/session-cookie-revoked':
    case 'auth/id-token-revoked':
      return new TokenRevokedException();
    case 'auth/mismatching-tenant-id':
      return new TenantMismatchException();
    default:
      return new TokenInvalidException();
  }
}
