import { Prisma } from '@prisma/client';
import { createBusinessWithUniqueSlug } from './businesses.service';

type CreateResult = { id: string; slug: string };
type CreateArgs = { data: { slug: string } };
type CreateFn = (args: CreateArgs) => Promise<CreateResult>;
type FindUniqueFn = (args: {
  where: { slug: string };
}) => Promise<{ id: string } | null>;

/** A minimal, realistic P2002 unique-constraint-violation error, as Prisma actually throws it. */
function uniqueConstraintError(
  target: string[],
): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    `Unique constraint failed on the fields: (\`${target.join(', ')}\`)`,
    { code: 'P2002', clientVersion: '6.19.3', meta: { target } },
  );
}

/** A fake `Prisma.TransactionClient` exposing only what `createBusinessWithUniqueSlug` touches. */
function fakeTx(
  findUnique: jest.Mock<ReturnType<FindUniqueFn>, Parameters<FindUniqueFn>>,
  create: jest.Mock<ReturnType<CreateFn>, Parameters<CreateFn>>,
): Prisma.TransactionClient {
  return {
    business: { findUnique, create },
  } as unknown as Prisma.TransactionClient;
}

describe('createBusinessWithUniqueSlug', () => {
  it('retries with the next numeric suffix when the DB rejects a slug with P2002 (TOCTOU past the findUnique pre-check)', async () => {
    // The pre-check always reports "free" -- the collision is only
    // discovered at insert time, simulating a concurrent request that won
    // the race for `salon` between this call's check and its create.
    const findUnique = jest
      .fn<ReturnType<FindUniqueFn>, Parameters<FindUniqueFn>>()
      .mockResolvedValue(null);
    const create = jest
      .fn<ReturnType<CreateFn>, Parameters<CreateFn>>()
      .mockRejectedValueOnce(uniqueConstraintError(['slug']))
      .mockResolvedValueOnce({ id: 'biz_1', slug: 'salon-2' });
    const tx = fakeTx(findUnique, create);

    const result = await createBusinessWithUniqueSlug(tx, 'salon', {
      ownerId: 'user_1',
    } as never);

    expect(result).toEqual({ id: 'biz_1', slug: 'salon-2' });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].data.slug).toBe('salon');
    expect(create.mock.calls[1][0].data.slug).toBe('salon-2');
  });

  it('gives up after MAX_SLUG_ATTEMPTS consecutive slug collisions and throws a 500 with a clear message', async () => {
    const findUnique = jest
      .fn<ReturnType<FindUniqueFn>, Parameters<FindUniqueFn>>()
      .mockResolvedValue(null);
    const create = jest
      .fn<ReturnType<CreateFn>, Parameters<CreateFn>>()
      .mockRejectedValue(uniqueConstraintError(['slug']));
    const tx = fakeTx(findUnique, create);

    await expect(
      createBusinessWithUniqueSlug(tx, 'salon', { ownerId: 'user_1' } as never),
    ).rejects.toMatchObject({
      status: 500,
      response: expect.objectContaining({ statusCode: 500 }) as unknown,
    });
    // 5 attempts, no more.
    expect(create).toHaveBeenCalledTimes(5);
  });

  it("rethrows a non-slug unique violation unchanged (e.g. ownerId) -- not this function's concern", async () => {
    const findUnique = jest
      .fn<ReturnType<FindUniqueFn>, Parameters<FindUniqueFn>>()
      .mockResolvedValue(null);
    const ownerIdError = uniqueConstraintError(['ownerId']);
    const create = jest
      .fn<ReturnType<CreateFn>, Parameters<CreateFn>>()
      .mockRejectedValue(ownerIdError);
    const tx = fakeTx(findUnique, create);

    await expect(
      createBusinessWithUniqueSlug(tx, 'salon', { ownerId: 'user_1' } as never),
    ).rejects.toBe(ownerIdError);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('skips a slug the pre-check already knows is taken, without attempting to create it', async () => {
    const findUnique = jest
      .fn<ReturnType<FindUniqueFn>, Parameters<FindUniqueFn>>()
      .mockResolvedValueOnce({ id: 'existing' }) // "salon" taken
      .mockResolvedValueOnce(null); // "salon-2" free
    const create = jest
      .fn<ReturnType<CreateFn>, Parameters<CreateFn>>()
      .mockResolvedValueOnce({ id: 'biz_1', slug: 'salon-2' });
    const tx = fakeTx(findUnique, create);

    const result = await createBusinessWithUniqueSlug(tx, 'salon', {
      ownerId: 'user_1',
    } as never);

    expect(result).toEqual({ id: 'biz_1', slug: 'salon-2' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data.slug).toBe('salon-2');
  });
});
