import { Global, Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import Redis from 'ioredis';
import { APP_CONFIG, ConfigModule, EnvConfig } from './config';

/** DI token for the shared ioredis client. */
export const REDIS_CLIENT = 'REDIS_CLIENT';

function createRedisConnection(url: string): Redis {
  // `maxRetriesPerRequest: null` is required by BullMQ workers/blocking
  // commands; harmless for plain cache/lock usage.
  return new Redis(url, { maxRetriesPerRequest: null });
}

/**
 * Exposes a raw ioredis client (`REDIS_CLIENT`) for direct use (caching,
 * locks, rate limiting, ...) and configures BullMQ's root connection from
 * `REDIS_URL`. No queues are registered here -- later tasks register their
 * own queues/processors via `BullModule.registerQueue(...)`.
 */
@Global()
@Module({
  imports: [
    ConfigModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [APP_CONFIG],
      useFactory: (config: EnvConfig) => ({
        connection: createRedisConnection(config.REDIS_URL),
      }),
    }),
  ],
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [APP_CONFIG],
      useFactory: (config: EnvConfig) =>
        createRedisConnection(config.REDIS_URL),
    },
  ],
  exports: [REDIS_CLIENT, BullModule],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}
