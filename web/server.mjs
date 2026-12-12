import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleHistoricalImageryRequest } from './server/historicalImageryProxy.mjs'
import { handleRecentImageryRequest } from './server/recentImageryProxy.mjs'

const DIST_DIRECTORY = fileURLToPath(new URL('./dist/', import.meta.url))
const PORT = Number(process.env.PORT) || 4173
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
}

const server = createServer((request, response) => {
  const pathname = new URL(
    request.url ?? '/',
    `http://${request.headers.host ?? 'localhost'}`,
  ).pathname

  if (pathname === '/api/historical-imagery') {
    void handleHistoricalImageryRequest(request, response)
    return
  }

  if (pathname === '/api/recent-imagery') {
    void handleRecentImageryRequest(request, response)
    return
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain' })
    response.end('Method not allowed.')
    return
  }

  void serveStaticFile(request, response, pathname)
})

async function serveStaticFile(request, response, pathname) {
  let filePath
  try {
    filePath = resolve(DIST_DIRECTORY, `.${decodeURIComponent(pathname)}`)
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain' })
    response.end('Invalid path.')
    return
  }

  if (
    filePath !== DIST_DIRECTORY.slice(0, -1) &&
    !filePath.startsWith(`${DIST_DIRECTORY.slice(0, -1)}${sep}`)
  ) {
    response.writeHead(403, { 'Content-Type': 'text/plain' })
    response.end('Forbidden.')
    return
  }

  let fileStats
  try {
    fileStats = await stat(filePath)
    if (!fileStats.isFile()) filePath = resolve(DIST_DIRECTORY, 'index.html')
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`Unable to read app asset: ${error.message}`)
      response.writeHead(500, { 'Content-Type': 'text/plain' })
      response.end('Unable to serve the app.')
      return
    }
    filePath = resolve(DIST_DIRECTORY, 'index.html')
  }

  response.writeHead(200, {
    'Cache-Control': pathname.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
    'Content-Length': (await stat(filePath)).size,
    'Content-Type': CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream',
  })

  if (request.method === 'HEAD') {
    response.end()
    return
  }

  const stream = createReadStream(filePath)
  stream.on('error', (error) => {
    console.error(`Unable to stream app asset: ${error.message}`)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  })
  stream.pipe(response)
}

server.listen(PORT, () => {
  console.log(`OpenAcre listening on http://localhost:${PORT}`)
})
