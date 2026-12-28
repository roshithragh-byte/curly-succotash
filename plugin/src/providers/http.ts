import { redactSecrets } from '../config/redaction.ts';
import type { NormalizedError, NormalizedErrorCode, ProviderId } from './types.ts';

export function makeNormalizedError(
  provider: ProviderId,
  code: NormalizedErrorCode,
  message: string,
  retryable: boolean,
  httpStatus?: number
): NormalizedError {
  return {
    code,
    message: redactSecrets(message),
    provider,
    retryable,
    ...(httpStatus !== undefined ? { httpStatus } : {}),
  };
}

export function mapProviderHttpError(
  provider: ProviderId,
  status: number,
  detail: string
): NormalizedError {
  if (status === 401 || status === 403) {
    return makeNormalizedError(
      provider,
      'invalid_api_key',
      detail || `Authentication failed (HTTP ${status}).`,
      false,
      status
    );
  }
  if (status === 429) {
    return makeNormalizedError(
      provider,
      'rate_limited',
      detail || 'Rate limit exceeded (HTTP 429).',
      true,
      status
    );
  }
  if (status >= 400 && status < 500) {
    return makeNormalizedError(
      provider,
      'invalid_request',
      detail || `Invalid request (HTTP ${status}).`,
      false,
      status
    );
  }
  return makeNormalizedError(
    provider,
    'provider_unavailable',
    detail || `Provider error (HTTP ${status}).`,
    true,
    status
  );
}

export function extractErrorMessage(rawText: string, status: number): string {
  try {
    const data = JSON.parse(rawText) as {
      error?: { message?: string } | string;
      detail?: string;
      title?: string;
      message?: string;
    };
    if (typeof data?.error === 'string') return data.error;
    if (data?.error?.message) return data.error.message;
    if (data?.detail) return data.detail;
    if (data?.title) return data.title;
    if (data?.message) return data.message;
  } catch {
    // Non-JSON error body
  }
  return rawText.slice(0, 200) || `HTTP ${status}`;
}

export async function readResponseTextBounded(
  resp: Response,
  maxBytes: number,
  provider: ProviderId
): Promise<string> {
  if (!resp.body) {
    const text = await resp.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Provider "${provider}" response exceeded ${maxBytes} bytes.`);
    }
    return text;
  }
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`Provider "${provider}" response exceeded ${maxBytes} bytes.`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total).toString('utf8');
}
