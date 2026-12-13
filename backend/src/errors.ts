export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** A failure talking to the upstream data provider. Never shown raw to clients. */
export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly kind: 'rate_limited' | 'no_data' | 'unavailable' | 'bad_symbol' | 'no_api_key',
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

export const badRequest = (message: string, hint?: string) => new ApiError(400, 'bad_request', message, hint);
export const notFound = (message: string, hint?: string) => new ApiError(404, 'not_found', message, hint);
