import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { handleHistoricalImageryRequest } from './server/historicalImageryProxy.mjs'
import { handleRecentImageryRequest } from './server/recentImageryProxy.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'historical-imagery-proxy',
      configureServer(server) {
        server.middlewares.use(
          '/api/historical-imagery',
          handleHistoricalImageryRequest,
        )
      },
    },
    {
      name: 'recent-imagery-proxy',
      configureServer(server) {
        server.middlewares.use(
          '/api/recent-imagery',
          handleRecentImageryRequest,
        )
      },
    },
  ],
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
})
