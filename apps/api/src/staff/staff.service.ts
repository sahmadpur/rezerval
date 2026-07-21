import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { StaffMember } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import type { StaffCreateRequest, StaffUpdateRequest } from './staff.schemas';

export interface StaffDto {
  id: string;
  name: string;
  isActive: boolean;
  serviceIds: string[];
}

export interface StaffDeleteResultDto {
  id: string;
  isActive: boolean;
  deleted: boolean;
}

type StaffWithServices = StaffMember & { services: { serviceId: string }[] };

function toDto(staff: StaffWithServices): StaffDto {
  return {
    id: staff.id,
    name: staff.name,
    isActive: staff.isActive,
    serviceIds: staff.services.map((link) => link.serviceId),
  };
}

/**
 * `/staff` (Task 2.2 contract): CRUD scoped to the caller's own business via
 * `OwnerGuard`. `serviceIds` on create/update must all belong to the same
 * business (400 otherwise); on `PATCH`, a given `serviceIds` array is a full
 * replace of the `StaffService` join rows, not a merge. `DELETE` is soft
 * (`isActive: false`) when the staff member has any bookings, hard
 * otherwise -- unlike services, there's no "last active staff" guard (not
 * part of this task's contract).
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async assertServicesOwned(
    businessId: string,
    serviceIds: string[],
  ): Promise<void> {
    if (serviceIds.length === 0) {
      return;
    }
    const uniqueIds = [...new Set(serviceIds)];
    const ownedCount = await this.prisma.service.count({
      where: { id: { in: uniqueIds }, businessId },
    });
    if (ownedCount !== uniqueIds.length) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'serviceIds must belong to your business',
      });
    }
  }

  /** Loads a StaffMember (with its service links) by id, 404ing if it belongs to a different business. */
  private async findOwned(
    businessId: string,
    id: string,
  ): Promise<StaffWithServices> {
    const staff = await this.prisma.staffMember.findUnique({
      where: { id },
      include: { services: true },
    });
    if (!staff || staff.businessId !== businessId) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Staff member not found',
      });
    }
    return staff;
  }

  async create(
    businessId: string,
    actorId: string,
    dto: StaffCreateRequest,
    ip: string,
  ): Promise<StaffDto> {
    await this.assertServicesOwned(businessId, dto.serviceIds);

    const created = await this.prisma.$transaction(async (tx) => {
      const staff = await tx.staffMember.create({
        data: { businessId, name: dto.name },
      });
      if (dto.serviceIds.length > 0) {
        await tx.staffService.createMany({
          data: dto.serviceIds.map((serviceId) => ({
            staffId: staff.id,
            serviceId,
          })),
        });
      }
      return tx.staffMember.findUniqueOrThrow({
        where: { id: staff.id },
        include: { services: true },
      });
    });

    await this.audit.log({
      actorId,
      action: 'staff.create',
      targetType: 'StaffMember',
      targetId: created.id,
      metadata: { name: created.name, serviceIds: dto.serviceIds },
      ip,
    });

    return toDto(created);
  }

  async update(
    businessId: string,
    actorId: string,
    id: string,
    dto: StaffUpdateRequest,
    ip: string,
  ): Promise<StaffDto> {
    await this.findOwned(businessId, id);
    if (dto.serviceIds !== undefined) {
      await this.assertServicesOwned(businessId, dto.serviceIds);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.name !== undefined) {
        await tx.staffMember.update({
          where: { id },
          data: { name: dto.name },
        });
      }
      if (dto.serviceIds !== undefined) {
        await tx.staffService.deleteMany({ where: { staffId: id } });
        if (dto.serviceIds.length > 0) {
          await tx.staffService.createMany({
            data: dto.serviceIds.map((serviceId) => ({
              staffId: id,
              serviceId,
            })),
          });
        }
      }
      return tx.staffMember.findUniqueOrThrow({
        where: { id },
        include: { services: true },
      });
    });

    await this.audit.log({
      actorId,
      action: 'staff.update',
      targetType: 'StaffMember',
      targetId: id,
      metadata: dto,
      ip,
    });

    return toDto(updated);
  }

  async remove(
    businessId: string,
    actorId: string,
    id: string,
    ip: string,
  ): Promise<StaffDeleteResultDto> {
    await this.findOwned(businessId, id);

    const bookingCount = await this.prisma.booking.count({
      where: { staffId: id },
    });

    if (bookingCount > 0) {
      await this.prisma.staffMember.update({
        where: { id },
        data: { isActive: false },
      });
      await this.audit.log({
        actorId,
        action: 'staff.delete',
        targetType: 'StaffMember',
        targetId: id,
        metadata: { mode: 'soft' },
        ip,
      });
      return { id, isActive: false, deleted: false };
    }

    // `StaffService` rows cascade-delete with the `StaffMember` (Prisma
    // schema: `onDelete: Cascade`).
    await this.prisma.staffMember.delete({ where: { id } });
    await this.audit.log({
      actorId,
      action: 'staff.delete',
      targetType: 'StaffMember',
      targetId: id,
      metadata: { mode: 'hard' },
      ip,
    });
    return { id, isActive: false, deleted: true };
  }
}
