import { deflateSync } from 'node:zlib'

const PLANETARY_COMPUTER_BASE =
  'https://planetarycomputer.microsoft.com/api'
const STAC_SEARCH_URL = `${PLANETARY_COMPUTER_BASE}/stac/v1/search`
const MOSAIC_REGISTER_URL =
  `${PLANETARY_COMPUTER_BASE}/data/v1/mosaic/register`
const IMAGE_SOURCES = {
  landsat: {
    collection: 'landsat-c2-l2',
    assets: ['red', 'green', 'blue'],
  },
  sentinel: {
    collection: 'sentinel-2-l2a',
    assets: ['B04', 'B03', 'B02'],
  },
}
const IOWA_BBOX = [-96.64, 40.37, -90.14, 43.5]
const DEFAULT_MAP_CENTER = [-93.45, 42]
const CLOUD_COVER_LIMIT = 60
const DATE_CACHE_DURATION = 6 * 60 * 60 * 1000
const MAX_SEARCH_PAGES = 6
const MAX_LANDSAT_SEARCH_PAGES = 12
const LANDSAT_SEARCH_LIMIT = 1000
const LANDSAT_START_DATE = '1995-01-01'
const LANDSAT_END_DATE = '2015-06-30'
const SENTINEL_START_DATE = '2015-06-01'
const MIN_TILE_ZOOM = 9
const MAX_TILE_ZOOM = 18
const EMPTY_TILE_PNG = createTransparentPng()

let dateCache
let dateCachePromise
const mosaicIds = new Map()
const mosaicIdPromises = new Map()

export async function handleRecentImageryRequest(request, response) {
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET', 'Content-Type': 'text/plain' })
    response.end('Method not allowed.')
    return
  }

  const requestUrl = new URL(request.url ?? '/', 'http://localhost')
  if (requestUrl.searchParams.get('dates') === '1') {
    await handleDateRequest(response)
    return
  }

  const date = requestUrl.searchParams.get('date')
  const zoom = Number(requestUrl.searchParams.get('z'))
  const x = Number(requestUrl.searchParams.get('x'))
  const y = Number(requestUrl.searchParams.get('y'))
  if (
    !isValidDate(date) ||
    !Number.isInteger(zoom) ||
    zoom < MIN_TILE_ZOOM ||
    zoom > MAX_TILE_ZOOM ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= 2 ** zoom ||
    y >= 2 ** zoom
  ) {
    response.writeHead(400, { 'Content-Type': 'text/plain' })
    response.end('Invalid recent imagery tile request.')
    return
  }

  await handleTileRequest(response, date, zoom, x, y)
}

async function handleDateRequest(response) {
  try {
    const result = await getAvailableDates()
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    })
    response.end(JSON.stringify(result))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Recent imagery date lookup failed: ${message}`)
    response.writeHead(502, { 'Content-Type': 'text/plain' })
    response.end('Recent imagery dates are unavailable.')
  }
}

async function handleTileRequest(response, date, zoom, x, y) {
  try {
    const { dates } = await getAvailableDates()
    const capture = dates.find((entry) => entry.date === date)
    if (!capture) {
      response.writeHead(404, { 'Content-Type': 'text/plain' })
      response.end('No recent imagery is available for that date.')
      return
    }

    const source = IMAGE_SOURCES[capture.source]
    if (!source) {
      throw new Error('Recent imagery catalog returned an invalid source.')
    }

    const mosaicId = await getMosaicId(date, capture.source)
    const tileUrl = new URL(
      `${PLANETARY_COMPUTER_BASE}/data/v1/mosaic/${mosaicId}/tiles/WebMercatorQuad/${zoom}/${x}/${y}`,
    )
    for (const asset of source.assets) {
      tileUrl.searchParams.append('assets', asset)
    }
    tileUrl.searchParams.set('nodata', '0')
    tileUrl.searchParams.set(
      'color_formula',
      'Gamma RGB 3.2 Saturation 0.8 Sigmoidal RGB 25 0.35',
    )
    tileUrl.searchParams.set('collection', source.collection)

    const upstreamResponse = await fetchWithTimeout(tileUrl)
    if (!upstreamResponse.ok) {
      if (upstreamResponse.status === 404) {
        const errorBody = await upstreamResponse.text()
        if (errorBody.includes('No assets found for tile')) {
          response.writeHead(200, {
            'Cache-Control':
              'public, max-age=86400, stale-while-revalidate=604800',
            'Content-Type': 'image/png',
            'X-Content-Type-Options': 'nosniff',
          })
          response.end(EMPTY_TILE_PNG)
          return
        }
      }
      throw new Error(
        `Planetary Computer tile service returned HTTP ${upstreamResponse.status}.`,
      )
    }

    const contentType = upstreamResponse.headers.get('content-type')
    if (!contentType?.startsWith('image/')) {
      throw new Error('Planetary Computer returned a non-image tile.')
    }

    response.writeHead(200, {
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    })
    response.end(Buffer.from(await upstreamResponse.arrayBuffer()))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Recent imagery tile request failed: ${message}`)
    if (!response.headersSent) {
      response.writeHead(502, { 'Content-Type': 'text/plain' })
    }
    response.end('Recent imagery is unavailable.')
  }
}

async function getAvailableDates() {
  if (dateCache && dateCache.expiresAt > Date.now()) {
    return dateCache.value
  }
  if (dateCachePromise) return dateCachePromise

  dateCachePromise = loadAvailableDates()
    .then((value) => {
      dateCache = {
        expiresAt: Date.now() + DATE_CACHE_DURATION,
        value,
      }
      return value
    })
    .finally(() => {
      dateCachePromise = undefined
    })
  return dateCachePromise
}

async function loadAvailableDates() {
  const endDate = new Date().toISOString().slice(0, 10)
  const [landsat, sentinel] = await Promise.all([
    searchCollectionDates({
      source: 'landsat',
      startDate: LANDSAT_START_DATE,
      endDate: LANDSAT_END_DATE,
      limit: LANDSAT_SEARCH_LIMIT,
      maxPages: MAX_LANDSAT_SEARCH_PAGES,
      sortDirection: 'asc',
    }),
    searchCollectionDates({
      source: 'sentinel',
      startDate: SENTINEL_START_DATE,
      endDate,
      limit: 10000,
      maxPages: MAX_SEARCH_PAGES,
      sortDirection: 'desc',
    }),
  ])
  const datesByDay = new Map()
  for (const capture of [...landsat.dates, ...sentinel.dates]) {
    const existing = datesByDay.get(capture.date)
    if (!existing || capture.source === 'sentinel') {
      datesByDay.set(capture.date, capture)
    }
  }

  const dates = selectMonthlyCaptures([...datesByDay.values()])
  if (dates.length === 0) {
    throw new Error('No recent satellite imagery was found for Iowa.')
  }

  return {
    dates,
    isPartial: landsat.isPartial || sentinel.isPartial,
  }
}

async function searchCollectionDates({
  source,
  startDate,
  endDate,
  limit,
  maxPages,
  sortDirection,
}) {
  let searchUrl = STAC_SEARCH_URL
  let searchBody = {
    collections: [IMAGE_SOURCES[source].collection],
    bbox: IOWA_BBOX,
    datetime: `${startDate}T00:00:00Z/${endDate}T23:59:59Z`,
    limit,
    query: {
      'eo:cloud_cover': { lt: CLOUD_COVER_LIMIT },
    },
    sortby: [{ field: 'datetime', direction: sortDirection }],
    fields: {
      include: [
        'id',
        'bbox',
        'properties.datetime',
        'properties.eo:cloud_cover',
      ],
      exclude: ['geometry', 'links', 'assets'],
    },
  }
  const datesByDay = new Map()
  let isPartial = false

  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchJson(searchUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(searchBody),
    })
    if (!Array.isArray(result.features)) {
      throw new Error('Planetary Computer returned an invalid date catalog.')
    }

    for (const feature of result.features) {
      const dateTime = feature.properties?.datetime
      const cloudCover = feature.properties?.['eo:cloud_cover']
      if (
        typeof dateTime !== 'string' ||
        typeof cloudCover !== 'number' ||
        !Number.isFinite(cloudCover)
      ) {
        continue
      }

      const date = dateTime.slice(0, 10)
      const existing = datesByDay.get(date)
      const bounds = feature.bbox
      const hasCenterCoverage =
        Array.isArray(bounds) &&
        bounds.length === 4 &&
        bounds[0] <= DEFAULT_MAP_CENTER[0] &&
        bounds[2] >= DEFAULT_MAP_CENTER[0] &&
        bounds[1] <= DEFAULT_MAP_CENTER[1] &&
        bounds[3] >= DEFAULT_MAP_CENTER[1]
      datesByDay.set(date, {
        date,
        source,
        bestTileCloudCover: Math.min(
          existing?.bestTileCloudCover ?? cloudCover,
          cloudCover,
        ),
        hasCenterCoverage:
          (existing?.hasCenterCoverage ?? false) || hasCenterCoverage,
      })
    }

    const next = result.links?.find((link) => link.rel === 'next')
    if (!next) break
    if (page === maxPages - 1) {
      isPartial = true
      break
    }

    const nextUrl = new URL(next.href)
    if (
      nextUrl.origin !== new URL(STAC_SEARCH_URL).origin ||
      nextUrl.pathname !== new URL(STAC_SEARCH_URL).pathname ||
      next.method !== 'POST' ||
      !next.body ||
      typeof next.body !== 'object'
    ) {
      throw new Error('Planetary Computer returned an invalid search page.')
    }
    searchUrl = nextUrl.toString()
    searchBody = next.body
  }

  return { dates: [...datesByDay.values()], isPartial }
}

function selectMonthlyCaptures(dates) {
  const datesByMonth = new Map()
  for (const date of dates) {
    const month = date.date.slice(0, 7)
    const monthDates = datesByMonth.get(month) ?? []
    monthDates.push(date)
    datesByMonth.set(month, monthDates)
  }

  const selectedDates = []
  for (const monthDates of datesByMonth.values()) {
    const firstHalf = monthDates.filter(
      (entry) => Number(entry.date.slice(8, 10)) <= 15,
    )
    const secondHalf = monthDates.filter(
      (entry) => Number(entry.date.slice(8, 10)) > 15,
    )
    const firstCapture = clearestDate(firstHalf)
    const secondCapture = clearestDate(secondHalf)
    if (firstCapture) selectedDates.push(firstCapture)
    if (secondCapture) selectedDates.push(secondCapture)
  }

  return selectedDates.sort((first, second) =>
    first.date.localeCompare(second.date),
  )
}

function clearestDate(dates) {
  const centerCoveredDates = dates.filter((entry) => entry.hasCenterCoverage)
  const candidates =
    centerCoveredDates.length > 0 ? centerCoveredDates : dates
  return candidates.reduce(
    (clearest, candidate) =>
      !clearest ||
      candidate.bestTileCloudCover < clearest.bestTileCloudCover
        ? candidate
        : clearest,
    undefined,
  )
}

async function getMosaicId(date, source) {
  const cacheKey = `${source}:${date}`
  const cachedId = mosaicIds.get(cacheKey)
  if (cachedId) return cachedId
  const pendingId = mosaicIdPromises.get(cacheKey)
  if (pendingId) return pendingId

  const promise = registerMosaic(date, source)
  mosaicIdPromises.set(cacheKey, promise)
  try {
    const mosaicId = await promise
    mosaicIds.set(cacheKey, mosaicId)
    return mosaicId
  } finally {
    mosaicIdPromises.delete(cacheKey)
  }
}

async function registerMosaic(date, sourceName) {
  const source = IMAGE_SOURCES[sourceName]
  const result = await fetchJson(MOSAIC_REGISTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collections: [source.collection],
      bbox: IOWA_BBOX,
      datetime: `${date}T00:00:00Z/${date}T23:59:59Z`,
      query: {
        'eo:cloud_cover': { lt: CLOUD_COVER_LIMIT },
      },
    }),
  })
  if (typeof result.id !== 'string' || !/^pc1\./.test(result.id)) {
    throw new Error('Planetary Computer returned an invalid mosaic identifier.')
  }
  return result.id
}

async function fetchJson(url, options) {
  const response = await fetchWithTimeout(url, options)
  if (!response.ok) {
    throw new Error(`Planetary Computer returned HTTP ${response.status}.`)
  }
  return response.json()
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20000)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timeout)
  }
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }
  const parsedDate = new Date(`${value}T00:00:00Z`)
  return (
    Number.isFinite(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === value
  )
}

function createTransparentPng() {
  const width = 256
  const height = 256
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6

  const scanlines = Buffer.alloc(height * (width * 4 + 1))
  const imageData = deflateSync(scanlines)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    createPngChunk('IHDR', header),
    createPngChunk('IDAT', imageData),
    createPngChunk('IEND', Buffer.alloc(0)),
  ])
}

function createPngChunk(type, data) {
  const typeData = Buffer.from(type)
  const chunk = Buffer.alloc(data.length + 12)
  chunk.writeUInt32BE(data.length, 0)
  typeData.copy(chunk, 4)
  data.copy(chunk, 8)
  chunk.writeUInt32BE(
    calculateCrc32(Buffer.concat([typeData, data])),
    data.length + 8,
  )
  return chunk
}

function calculateCrc32(data) {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}
