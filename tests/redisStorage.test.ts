import { RedisStorage } from '../src/storage/redis';
import { TOKEN_BUCKET_LUA, SLIDING_WINDOW_LUA, FIXED_WINDOW_LUA } from '../src/algorithms/luaScripts';

describe('RedisStorage (mocked client)', () => {
  const makeClient = (evalResult: [number, number, number]) => ({
    eval: jest.fn().mockResolvedValue(evalResult),
    quit: jest.fn().mockResolvedValue('OK' as const),
    disconnect: jest.fn(),
    status: 'ready',
  });

  it('runs token-bucket script and maps decision', async () => {
    const client = makeClient([1, 9, 42_000]);
    const storage = new RedisStorage(client);
    const decision = await storage.check({
      key: 'ratelimit:u:1:/api/x', capacity: 10, refillRatePerMs: 10 / 60_000,
      cost: 1, algorithm: 'token-bucket', windowMs: 60_000, now: 1_000,
    });
    expect(client.eval).toHaveBeenCalledWith(
      TOKEN_BUCKET_LUA,
      1,
      'ratelimit:u:1:/api/x',
      10,
      (10 / 60_000) * 1000,
      1,
      1_000,
      60_000,
    );
    expect(decision.allowed).toBe(true);
    expect(decision.remaining).toBe(9);
    await storage.close();
  });

  it('runs sliding-window script when configured', async () => {
    const client = makeClient([0, 0, 5_000]);
    const storage = new RedisStorage(client);
    await storage.check({
      key: 'k', capacity: 3, refillRatePerMs: 0.001,
      cost: 1, algorithm: 'sliding-window', windowMs: 1_000, now: 100,
    });
    expect(client.eval.mock.calls[0][0]).toBe(SLIDING_WINDOW_LUA);
    await storage.close();
  });

  it('runs fixed-window script when configured', async () => {
    const client = makeClient([1, 2, 5_000]);
    const storage = new RedisStorage(client);
    await storage.check({
      key: 'k', capacity: 3, refillRatePerMs: 0.001,
      cost: 1, algorithm: 'fixed-window', windowMs: 1_000, now: 100,
    });
    expect(client.eval.mock.calls[0][0]).toBe(FIXED_WINDOW_LUA);
    await storage.close();
  });

  it('close() falls back to disconnect if quit throws', async () => {
    const client = makeClient([1, 1, 1]);
    client.quit.mockRejectedValueOnce(new Error('boom'));
    const storage = new RedisStorage(client);
    await storage.close();
    expect(client.disconnect).toHaveBeenCalled();
  });
});
