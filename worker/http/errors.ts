import type { ApiError } from '@shared/domain'
import { z } from 'zod'
import { UpstreamError } from '../providers/http'

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export const notFound = (what: string) => new HttpError(404, 'NOT_FOUND', `${what} not found`)

/** Maps any thrown value to an HTTP status and the shared ApiError body. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof HttpError) {
    return { error: { status: error.status, code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } }
  }
  if (error instanceof z.ZodError) {
    return {
      error: {
        status: 400,
        code: 'INVALID_QUERY',
        message: 'Invalid request parameters',
        details: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    }
  }
  if (error instanceof UpstreamError) {
    const [status, code] =
      error.kind === 'timeout'
        ? [504, 'UPSTREAM_TIMEOUT']
        : error.kind === 'invalid_response'
          ? [502, 'UPSTREAM_INVALID_RESPONSE']
          : [502, 'UPSTREAM_UNAVAILABLE']
    return {
      error: {
        status,
        code,
        message: `${error.message}. No cached data is available to fall back on.`,
        details: { upstreamStatus: error.status, attempts: error.attempts },
      },
    }
  }
  console.error(error)
  return { error: { status: 500, code: 'INTERNAL_ERROR', message: 'Unexpected server error' } }
}
