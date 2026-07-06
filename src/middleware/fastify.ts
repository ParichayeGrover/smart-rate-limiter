import type { GenericRequest, GenericResponse, NextFunction, RateLimiterOptions } from '../types';
import { rateLimiter } from './rateLimiter';

/**
 * Fastify plugin adapter. Fastify passes `(request, reply)` and awaits a
 * promise instead of calling `next`. This wrapper glues our Express-style
 * middleware to that shape so users can do:
 *
 *   const app = Fastify();
 *   await app.register(fastifyRateLimiter, { max: 100, window: '1m' });
 */
export function fastifyRateLimiter(options: RateLimiterOptions = {}) {
  const mw = rateLimiter(options);

  const plugin = async (fastify: {
    addHook: (name: string, fn: (req: unknown, reply: unknown) => Promise<void>) => void;
    addOnCloseHook?: (fn: () => Promise<void>) => void;
    addHook_?: unknown;
  }) => {
    fastify.addHook('onRequest', async (rawReq: unknown, rawReply: unknown) => {
      const req = rawReq as GenericRequest;
      const reply = rawReply as GenericResponse & {
        raw: GenericResponse;
        code: (n: number) => unknown;
        send: (payload: unknown) => unknown;
        header: (name: string, value: string) => unknown;
      };
      const adapter = adaptReply(reply);
      await new Promise<void>((resolve, reject) => {
        const next: NextFunction = (err) => (err ? reject(err) : resolve());
        void mw(req, adapter, next);
      });
    });

    const fastifyWithClose = fastify as unknown as {
      addHook: (name: string, fn: () => Promise<void>) => void;
    };
    fastifyWithClose.addHook('onClose', async () => {
      await mw.close();
    });
  };

  return Object.assign(plugin, { close: () => mw.close() });
}

function adaptReply(reply: {
  code?: (n: number) => unknown;
  status?: (n: number) => unknown;
  send?: (payload: unknown) => unknown;
  header?: (name: string, value: string) => unknown;
  headers?: (headers: Record<string, string>) => unknown;
  raw?: GenericResponse;
}): GenericResponse {
  const raw = reply.raw ?? ({} as GenericResponse);
  const adapted = raw as GenericResponse;
  adapted.status = ((n: number) => {
    (reply.code ?? reply.status)?.call(reply, n);
    return adapted;
  }) as GenericResponse['status'];
  adapted.json = ((payload: unknown) => {
    reply.send?.call(reply, payload);
    return adapted;
  }) as GenericResponse['json'];
  adapted.send = ((payload: unknown) => {
    reply.send?.call(reply, payload);
    return adapted;
  }) as GenericResponse['send'];
  adapted.set = ((name: string, value: string) => {
    reply.header?.call(reply, name, value);
    return adapted;
  }) as GenericResponse['set'];
  return adapted;
}
