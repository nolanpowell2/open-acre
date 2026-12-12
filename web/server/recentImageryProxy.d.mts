import type { IncomingMessage, ServerResponse } from 'node:http'

export function handleRecentImageryRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void>
