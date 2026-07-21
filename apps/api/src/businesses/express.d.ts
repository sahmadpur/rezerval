import type { Business } from '@prisma/client';

// Augments Express's Request type so `OwnerGuard` can attach the resolved
// business without a cast at every call site. Populated only when a route
// is behind `OwnerGuard` -- absent (undefined) on routes that don't use it.
declare global {
  namespace Express {
    interface Request {
      business?: Business;
    }
  }
}

export {};
