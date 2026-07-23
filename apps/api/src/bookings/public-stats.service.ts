import { Inject, Injectable } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../core/redis.module';
import { CLOCK, type Clock } from '../businesses/clock';
import { PrismaService } from '../core/prisma.service';
import { AvailabilityService } from '../scheduling/availability.service';

const TIME_ZONE = 'Asia/Baku';
const CACHE_KEY = 'stats:open-slots-today';
const CACHE_TTL_SECONDS = 60;

export interface OpenSlotsTodayDto {
  openSlots: number;
}

/**
 * Platform-wide "open slots today" count -- the landing hero and auth brand
 * panel's real, non-business-specific stand-in for the per-business "next
 * available" signature (§3): neither surface has a single business in
 * context, so this sums real open slots across every publicly-bookable
 * business/service instead of picking one arbitrarily (never fake it).
 *
 * Mirrors `businesses.service.ts#listPublic`'s directory filter
 * (`status: 'ACTIVE'`, `isTestAccount: false`) so the number stays honest
 * relative to what the directory actually shows. Cached for
 * `CACHE_TTL_SECONDS` in Redis -- this is O(businesses × services) slot
 * computations, and the landing page is the highest-traffic route in the app.
 */
@Injectable()
export class PublicStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async getOpenSlotsToday(): Promise<number> {
    const cached = await this.redis.get(CACHE_KEY);
    if (cached !== null) {
      return Number(cached);
    }

    const count = await this.computeOpenSlotsToday();
    await this.redis.set(CACHE_KEY, String(count), 'EX', CACHE_TTL_SECONDS);
    return count;
  }

  private async computeOpenSlotsToday(): Promise<number> {
    const now = this.clock.now();
    const today = formatInTimeZone(now, TIME_ZONE, 'yyyy-MM-dd');

    const businesses = await this.prisma.business.findMany({
      where: { status: 'ACTIVE', isTestAccount: false },
      include: { services: { where: { isActive: true } } },
    });

    const counts = await Promise.all(
      businesses.flatMap((business) =>
        business.services.map(async (service) => {
          const slots = await this.availability.computeSlotsFor({
            businessId: business.id,
            serviceId: service.id,
            service: {
              durationMin: service.durationMin,
              bufferMin: service.bufferMin,
            },
            date: today,
            now,
          });
          return slots.length;
        }),
      ),
    );

    return counts.reduce((sum, n) => sum + n, 0);
  }
}
