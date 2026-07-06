import { captureResponse } from '../src/middleware/interceptor';
import type { GenericResponse } from '../src/types';

function makeMockResponse() {
  const state = { status: 0, headers: {} as Record<string, string>, body: undefined as unknown };
  const res = {
    statusCode: 200,
    status(code: number) { state.status = code; return this; },
    json(payload: unknown) { state.body = payload; return this; },
    send(payload: unknown) { state.body = payload; return this; },
    setHeader(name: string, value: number | string) { state.headers[name] = String(value); return this; },
    end() { /* noop */ },
  } as unknown as GenericResponse;
  return { res, state };
}

describe('captureResponse', () => {
  it('captures json() output', () => {
    const { res } = makeMockResponse();
    const captured = jest.fn();
    captureResponse(res, captured);
    res.status?.(201);
    res.json?.({ ok: true });
    expect(captured).toHaveBeenCalledWith(expect.objectContaining({ status: 201, body: { ok: true } }));
  });

  it('captures send() output', () => {
    const { res } = makeMockResponse();
    const captured = jest.fn();
    captureResponse(res, captured);
    res.send?.('hello');
    expect(captured).toHaveBeenCalledWith(expect.objectContaining({ body: 'hello' }));
  });

  it('records headers', () => {
    const { res } = makeMockResponse();
    const captured = jest.fn();
    captureResponse(res, captured);
    res.setHeader?.('X-Custom', '1');
    res.json?.({});
    expect(captured.mock.calls[0][0].headers['x-custom']).toBe('1');
  });
});
