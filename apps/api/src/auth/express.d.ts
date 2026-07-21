import type { SessionWithUser } from './session.service';
import type { SessionUser } from '@rezerval/shared';

// Augments Express's Request type so `SessionGuard` can attach the resolved
// user/session without a cast at every call site. Populated only when a
// route is behind `SessionGuard` -- absent (undefined) on public routes.
declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      session?: SessionWithUser;
    }
  }
}

export {};
