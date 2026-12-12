# OpenAcre

## Web app

Install the web app dependencies once:

```powershell
npm --prefix web install
```

Then run the development server from the repository root:

```powershell
npm run dev
```

The root npm scripts delegate to the corresponding scripts in `web`. You can
also run `npm run build`, `npm run lint`, or `npm run preview` from the root.

The production server serves the built app and proxies Iowa historical aerial
imagery and satellite imagery:

```powershell
npm run build
npm start
```

Set the `PORT` environment variable to change the server port (default `4173`).

The **Recent** basemap lists up to two Iowa satellite capture dates per month,
reaching back to 1995. Landsat Collection 2 Level-2 imagery provides coverage
from 1995 through June 2015 at 30 m resolution; Sentinel-2 L2A imagery provides
10 m resolution from June 2015 onward. Scenes with more than 60% cloud cover
are excluded, and the clearest available dates in the first and second halves
of each month are selected. Choosing a date shows a same-day mosaic. Imagery is
provided by USGS/NASA Landsat and Copernicus Sentinel-2, processed by Microsoft
Planetary Computer. The Node server proxies catalog and tile requests so the
browser does not need provider credentials or cross-origin tile access.