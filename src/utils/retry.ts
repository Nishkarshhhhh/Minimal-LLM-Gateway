import { AppError } from '../middleware/error.middleware';

const TRANSIENT_STATUS_CODES = new Set([429, 502, 503, 504]);
const NON_TRANSIENT_STATUS_CODES = new Set([400, 401, 403, 404, 422]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isTransientProviderError(err: unknown): boolean {
  if (err instanceof AppError) {
    if (NON_TRANSIENT_STATUS_CODES.has(err.statusCode)) {
      return false;
    }
    return TRANSIENT_STATUS_CODES.has(err.statusCode);
  }

  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return true;
    }
    if (err instanceof TypeError) {
      return true;
    }
  }

  return false;
}

export interface TimeoutRetryOptions {
  timeoutMs: number;
  retryDelayMs: number;
  maxRetries?: number;
}

export async function executeWithTimeoutAndRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: TimeoutRetryOptions
): Promise<T> {
  const maxRetries = options.maxRetries ?? 1;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, options.timeoutMs);

    try {
      return await operation(controller.signal);
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError');

      const normalizedError = isAbort
        ? new AppError(
            504,
            'PROVIDER_TIMEOUT',
            'Upstream LLM provider request timed out'
          )
        : err;

      if (attempt < maxRetries && isTransientProviderError(normalizedError)) {
        if (options.retryDelayMs > 0) {
          await sleep(options.retryDelayMs);
        }
        continue;
      }

      throw normalizedError;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AppError(
    502,
    'PROVIDER_ERROR',
    'Upstream LLM provider request failed'
  );
}
