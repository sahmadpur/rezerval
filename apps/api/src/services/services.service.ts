import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Service } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import type {
  ServiceCreateRequest,
  ServiceUpdateRequest,
} from './services.schemas';

export interface ServiceDto {
  id: string;
  nameAz: string;
  nameRu: string | null;
  nameEn: string | null;
  durationMin: number;
  priceAzn: number;
  bufferMin: number;
  isActive: boolean;
}

export interface ServiceDeleteResultDto {
  id: string;
  isActive: boolean;
  deleted: boolean;
}

function toDto(service: Service): ServiceDto {
  return {
    id: service.id,
    nameAz: service.nameAz,
    nameRu: service.nameRu,
    nameEn: service.nameEn,
    durationMin: service.durationMin,
    priceAzn: service.priceAzn.toNumber(),
    bufferMin: service.bufferMin,
    isActive: service.isActive,
  };
}

/**
 * `/services` (Task 2.2 contract): CRUD scoped to the caller's own business
 * via `OwnerGuard`. `DELETE` is soft (`isActive: false`) when the service
 * has any bookings (preserves booking history's FK target), hard otherwise;
 * either way it's refused (409) when the service is currently the
 * business's last active one -- a business must always have at least one
 * bookable service.
 */
@Injectable()
export class ServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(
    businessId: string,
    actorId: string,
    dto: ServiceCreateRequest,
    ip: string,
  ): Promise<ServiceDto> {
    const created = await this.prisma.service.create({
      data: {
        businessId,
        nameAz: dto.nameAz,
        nameRu: dto.nameRu,
        nameEn: dto.nameEn,
        durationMin: dto.durationMin,
        priceAzn: dto.priceAzn,
        bufferMin: dto.bufferMin,
      },
    });

    await this.audit.log({
      actorId,
      action: 'service.create',
      targetType: 'Service',
      targetId: created.id,
      metadata: { nameAz: created.nameAz },
      ip,
    });

    return toDto(created);
  }

  /** Loads a Service by id, 404ing (rather than leaking existence) if it belongs to a different business. */
  private async findOwned(businessId: string, id: string): Promise<Service> {
    const service = await this.prisma.service.findUnique({ where: { id } });
    if (!service || service.businessId !== businessId) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Service not found',
      });
    }
    return service;
  }

  async update(
    businessId: string,
    actorId: string,
    id: string,
    dto: ServiceUpdateRequest,
    ip: string,
  ): Promise<ServiceDto> {
    await this.findOwned(businessId, id);

    const updated = await this.prisma.service.update({
      where: { id },
      data: dto,
    });

    await this.audit.log({
      actorId,
      action: 'service.update',
      targetType: 'Service',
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
  ): Promise<ServiceDeleteResultDto> {
    const service = await this.findOwned(businessId, id);

    if (service.isActive) {
      const activeCount = await this.prisma.service.count({
        where: { businessId, isActive: true },
      });
      if (activeCount <= 1) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'Cannot delete the last active service of a business',
        });
      }
    }

    const bookingCount = await this.prisma.booking.count({
      where: { serviceId: id },
    });

    if (bookingCount > 0) {
      await this.prisma.service.update({
        where: { id },
        data: { isActive: false },
      });
      await this.audit.log({
        actorId,
        action: 'service.delete',
        targetType: 'Service',
        targetId: id,
        metadata: { mode: 'soft' },
        ip,
      });
      return { id, isActive: false, deleted: false };
    }

    await this.prisma.service.delete({ where: { id } });
    await this.audit.log({
      actorId,
      action: 'service.delete',
      targetType: 'Service',
      targetId: id,
      metadata: { mode: 'hard' },
      ip,
    });
    return { id, isActive: false, deleted: true };
  }
}
