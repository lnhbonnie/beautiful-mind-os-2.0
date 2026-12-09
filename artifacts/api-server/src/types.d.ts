// Express Request type augmentation — adds profileId set by sessionMiddleware.
declare global {
  namespace Express {
    interface Request {
      /** UUID of the authenticated profile, set by sessionMiddleware when a
       *  valid bm_session cookie is present. Undefined when unauthenticated. */
      profileId?: string;
    }
  }
}

export {};
