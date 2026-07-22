import { Injectable } from '@nestjs/common';

/**
 * Indirection around `new Date()` so tests can pin "now" to a fixed instant
 * (e.g. via `.overrideProvider(CLOCK)` in an e2e spec) without mocking
 * global timers -- real timers stay intact for Prisma/Redis I/O.
 */
export interface Clock {
  now(): Date;
}

export const CLOCK = Symbol('CLOCK');

@Injectable()
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
