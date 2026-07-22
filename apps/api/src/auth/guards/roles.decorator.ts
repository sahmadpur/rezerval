import { SetMetadata } from '@nestjs/common';
import type { Role } from '@prisma/client';

export const ROLES_KEY = 'roles';

/**
 * Marks a route/controller as requiring at least one of the given roles.
 * Must be paired with `@UseGuards(SessionGuard, RolesGuard)` -- `RolesGuard`
 * reads `req.user` (attached by `SessionGuard`) to check membership, so
 * `SessionGuard` must run first.
 *
 * @example
 *   @Roles('ADMIN')
 *   @UseGuards(SessionGuard, RolesGuard)
 *   @Get('admin/only')
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
