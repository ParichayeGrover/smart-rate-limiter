import type { GenericResponse } from '../types';

/**
 * Intercept the response body of an Express-like handler so that we can
 * feed it into the semantic cache after the handler runs. Wraps `res.json`
 * and `res.send`; falls back to a passthrough when neither is defined.
 */
export interface CapturedResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

export function captureResponse(
  res: GenericResponse,
  onCaptured: (captured: CapturedResponse) => void,
): void {
  let status = 200;
  const headers: Record<string, string> = {};

  const originalStatus = res.status?.bind(res);
  if (originalStatus) {
    res.status = ((code: number) => {
      status = code;
      return originalStatus(code);
    }) as GenericResponse['status'];
  }

  const originalSetHeader = res.setHeader?.bind(res);
  if (originalSetHeader) {
    res.setHeader = ((name: string, value: number | string | readonly string[]) => {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return originalSetHeader(name, value);
    }) as typeof res.setHeader;
  }

  const originalJson = res.json?.bind(res);
  if (originalJson) {
    res.json = ((payload: unknown) => {
      onCaptured({ status: status || (res.statusCode ?? 200), body: payload, headers });
      return originalJson(payload);
    }) as GenericResponse['json'];
  }

  const originalSend = res.send?.bind(res);
  if (originalSend) {
    res.send = ((payload: unknown) => {
      onCaptured({ status: status || (res.statusCode ?? 200), body: payload, headers });
      return originalSend(payload);
    }) as GenericResponse['send'];
  }
}
