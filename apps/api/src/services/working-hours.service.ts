import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import type { WorkingHoursReplaceRequest } from './working-hours.schemas';

export interface WorkingHoursDto {
  id: string;
  staffId: string | null;
  weekday: number;
  startMin: number;
  endMin: number;
  breakStartMin: number | null;
  breakEndMin: number | null;
}

/**
 * `PUT /working-hours` (Task 2.2 contract): full atomic replace, scoped per
 * `businessId`/`staffId`. Lives alongside `ServicesModule` rather than a
 * dedicated module -- there's no other scheduling-settings surface yet, and
 * splitting it out would just be an extra module for one controller/service
 * pair; revisit if a broader "scheduling settings" area grows later.
 */
@Injectable()
export class WorkingHoursService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async replace(
    businessId: string,
    actorId: string,
    dto: WorkingHoursReplaceRequest,
    ip: string,
  ): Promise<WorkingHoursDto[]> {
    const staffIds = dto.staffOverrides.map((override) => override.staffId);
    if (staffIds.length > 0) {
      const uniqueStaffIds = [...new Set(staffIds)];
      const ownedCount = await this.prisma.staffMember.count({
        where: { id: { in: uniqueStaffIds }, businessId },
      });
      if (ownedCount !== uniqueStaffIds.length) {
        throw new BadRequestException({
          statusCode: 400,
          error: 'Bad Request',
          message: 'staffOverrides.staffId must belong to your business',
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workingHours.deleteMany({
        where: { businessId, staffId: null },
      });
      if (dto.businessHours.length > 0) {
        await tx.workingHours.createMany({
          data: dto.businessHours.map((hours) => ({
            businessId,
            staffId: null,
            weekday: hours.weekday,
            startMin: hours.startMin,
            endMin: hours.endMin,
            breakStartMin: hours.breakStartMin,
            breakEndMin: hours.breakEndMin,
          })),
        });
      }

      // `PUT /working-hours` is a *true* full-state replace: the settings
      // UI resends the whole payload every save, so any staffId with a
      // prior override that is omitted here must have that override
      // deleted -- it falls back to businessHours, not stale rows from a
      // previous PUT. This covers `staffOverrides: []` too (deletes every
      // staff-level row for the business).
      const uniqueStaffIds = [...new Set(staffIds)];
      await tx.workingHours.deleteMany({
        where: {
          businessId,
          staffId: { not: null, notIn: uniqueStaffIds },
        },
      });

      // A `staffId` repeated across multiple `staffOverrides` entries: the
      // last entry for that id wins (`deleteMany` before each `createMany`
      // clears whatever the previous entry in this same request wrote).
      for (const override of dto.staffOverrides) {
        await tx.workingHours.deleteMany({
          where: { businessId, staffId: override.staffId },
        });
        if (override.hours.length > 0) {
          await tx.workingHours.createMany({
            data: override.hours.map((hours) => ({
              businessId,
              staffId: override.staffId,
              weekday: hours.weekday,
              startMin: hours.startMin,
              endMin: hours.endMin,
              breakStartMin: hours.breakStartMin,
              breakEndMin: hours.breakEndMin,
            })),
          });
        }
      }
    });

    await this.audit.log({
      actorId,
      action: 'working_hours.replace',
      targetType: 'Business',
      targetId: businessId,
      metadata: {
        businessHoursCount: dto.businessHours.length,
        staffOverrideCount: dto.staffOverrides.length,
      },
      ip,
    });

    return this.list(businessId);
  }

  async list(businessId: string): Promise<WorkingHoursDto[]> {
    const rows = await this.prisma.workingHours.findMany({
      where: { businessId },
    });
    return rows.map((row) => ({
      id: row.id,
      staffId: row.staffId,
      weekday: row.weekday,
      startMin: row.startMin,
      endMin: row.endMin,
      breakStartMin: row.breakStartMin,
      breakEndMin: row.breakEndMin,
    }));
  }
}
