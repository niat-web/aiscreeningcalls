import type { AuthTokenPayload } from "../utils/auth.js";

declare global {
  namespace Express {
    interface Request {
      auth?: AuthTokenPayload & {
        /** JWT id of the current bearer token — used by /auth/logout to revoke. */
        tokenJti?: string;
        /** JWT expiry (epoch seconds) — used to size the blacklist TTL. */
        tokenExp?: number;
        /** Cached user email — lets the audit logger avoid a per-request DB lookup. */
        email?: string;
        /** True when the request authenticated with an API key (not a login session). */
        viaApiKey?: boolean;
        /** The ApiKey record id when viaApiKey is true. */
        apiKeyId?: string;
      };
    }
  }
}

export {};
