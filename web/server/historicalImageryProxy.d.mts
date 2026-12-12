import type { IncomingMessage, ServerResponse } from 'node:http'

export function handleHistoricalImageryRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void>
