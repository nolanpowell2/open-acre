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