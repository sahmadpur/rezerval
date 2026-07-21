import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../core/prisma.service';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  let service: AuditService;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [AuditService, PrismaService],
    }).compile();

    service = moduleRef.get(AuditService);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
  });

  afterEach(async () => {
    await prisma.auditLog.deleteMany({
      where: { action: { startsWith: 'test.' } },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('persists an audit row with all fields', async () => {
    await service.log({
      actorId: 'user_123',
      action: 'test.full',
      targetType: 'Business',
      targetId: 'biz_456',
      metadata: { foo: 'bar', count: 2 },
      ip: '127.0.0.1',
    });

    const rows = await prisma.auditLog.findMany({
      where: { action: 'test.full' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: 'user_123',
      action: 'test.full',
      targetType: 'Business',
      targetId: 'biz_456',
      metadata: { foo: 'bar', count: 2 },
      ip: '127.0.0.1',
    });
    expect(rows[0].createdAt).toBeInstanceOf(Date);
  });

  it('persists an audit row when only the required `action` field is given', async () => {
    await service.log({ action: 'test.minimal' });

    const rows = await prisma.auditLog.findMany({
      where: { action: 'test.minimal' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].actorId).toBeNull();
    expect(rows[0].targetType).toBeNull();
    expect(rows[0].targetId).toBeNull();
    expect(rows[0].metadata).toBeNull();
    expect(rows[0].ip).toBeNull();
  });
});
