import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../core/redis.module';
import type {
  RecordedMail,
  TestMailRecorder,
} from '../notifications/test-mail-recorder.token';
import { writeLastMail } from './mail-inbox.util';

/**
 * `TestMailRecorder` implementation backed by the shared Redis client.
 * Only ever instantiated by `TestSupportModule`, which is itself only
 * imported into `AppModule` when `isTestSupportEnabled()` is true.
 */
@Injectable()
export class RedisTestMailRecorder implements TestMailRecorder {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async record(to: string, mail: RecordedMail): Promise<void> {
    await writeLastMail(this.redis, to, mail);
  }
}
