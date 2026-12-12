const IMAGE_SERVER_BASE =
  'https://ortho.gis.iastate.edu/arcgis/rest/services/ortho'

const IMAGE_SERVERS = {
  '1930s': 'ortho_1930',
  '1950s': 'ortho_1950',
  '1960s': 'ortho_1960',
  '1970s': 'ortho_1970',
  '1980s': 'ortho_1980',
  '1990s': 'ortho_1990',
}

const MAX_BBOX_SPAN = 2_500_000

export async function handleHistoricalImageryRequest(request, response) {
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET', 'Content-Type': 'text/plain' })
    response.end('Method not allowed.')
    return
  }

  try {
    const requestUrl = new URL(request.url ?? '/', 'http://localhost')
    const period = requestUrl.searchParams.get('period')
    const imageServer = IMAGE_SERVERS[period]
    const bbox = requestUrl.searchParams.get('bbox')

    if (!imageServer || !isValidBbox(bbox)) {
      response.writeHead(400, { 'Content-Type': 'text/plain' })
      response.end('Invalid historical imagery request.')
      return
    }

    const upstreamUrl = new URL(
      `${IMAGE_SERVER_BASE}/${imageServer}/ImageServer/exportImage`,
    )
    upstreamUrl.searchParams.set('bbox', bbox)
    upstreamUrl.searchParams.set('bboxSR', '3857')
    upstreamUrl.searchParams.set('imageSR', '3857')
    upstreamUrl.searchParams.set('size', '256,256')
    upstreamUrl.searchParams.set('format', 'jpgpng')
    upstreamUrl.searchParams.set('transparent', 'true')
    upstreamUrl.searchParams.set('f', 'image')

    const upstreamResponse = await fetch(upstreamUrl)
    if (!upstreamResponse.ok) {
      throw new Error(
        `Iowa imagery service returned HTTP ${upstreamResponse.status}.`,
      )
    }

    const contentType = upstreamResponse.headers.get('content-type')
    if (!contentType?.startsWith('image/')) {
      throw new Error('Iowa imagery service returned a non-image response.')
    }

    response.writeHead(200, {
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    })
    response.end(Buffer.from(await upstreamResponse.arrayBuffer()))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Historical imagery proxy failed: ${message}`)
    if (!response.headersSent) {
      response.writeHead(502, { 'Content-Type': 'text/plain' })
    }
    response.end('Historical imagery service is unavailable.')
  }
}

function isValidBbox(value) {
  if (!value) return false

  const coordinates = value.split(',').map(Number)
  if (
    coordinates.length !== 4 ||
    coordinates.some((coordinate) => !Number.isFinite(coordinate))
  ) {
    return false
  }

  const [west, south, east, north] = coordinates
  return (
    west < east &&
    south < north &&
    east - west <= MAX_BBOX_SPAN &&
    north - south <= MAX_BBOX_SPAN
  )
}
