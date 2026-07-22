import type { User } from '@prisma/client';
import type { SessionUser } from '@rezerval/shared';

/** Projects a Prisma `User` row down to the public `SessionUser` shape. */
export function toSessionUser(user: User): SessionUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    roles: user.roles,
    preferredLanguage: user.preferredLanguage,
    profileComplete: user.profileComplete,
  };
}
