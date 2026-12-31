# kresna-portfolio

Personal website of Kresna Sucandra, built with [Astro](https://astro.build) and deployed on GitHub Pages at https://kresnasucandra.com.

## Stack

- **Astro 4**: static site generator
- **Vanilla CSS**: scoped per component, shared tokens in `src/styles/global.css`
- **pnpm 9 / Node 22**
- **GitHub Pages**: deployed by GitHub Actions (`.github/workflows/deploy.yml`)

## Dev

```bash
pnpm install --frozen-lockfile
pnpm dev
```

## Build and deploy

```bash
pnpm build       # outputs to dist/
pnpm preview     # serves dist/ locally
```

Pushing to `main` publishes to the live site immediately. Work on a branch and review the built output before merging.

## Browser tests

The tests have their own `package.json`, so the site's dependencies and deployment are unaffected. All requests are intercepted; nothing reaches Metricool.

```bash
pnpm build
cd tests && npm ci && npx playwright install
npm test                 # or: node site.mjs chromium
```

## Analytics and privacy

- Metricool runs only on the homepage of `https://kresnasucandra.com`, and only after the visitor allows it for that page view. The browser keeps a receipt of the last choice for up to 180 days; it never turns analytics on.
- The notice is `AnalyticsNotice.astro`; the preferences button and all logic are in `AnalyticsPreferences.astro`.
- `docs/analytics-activation.md` lists what must be settled before release and how to verify or roll back.
- If the behaviour changes, update both languages in `privacy.astro`.

## Structure

```
public/
├── CNAME               # custom domain, do not remove
├── favicon.svg
├── images/             # approved portrait, used unmodified
└── fonts/              # self-hosted fonts and their licences
src/
├── layouts/Base.astro  # metadata, header, navigation, footer
├── components/
│   ├── Hero.astro
│   ├── Domains.astro   # areas-of-work index (#domains)
│   ├── Medicine.astro  # #medicine and legacy #medicine-science
│   ├── Science.astro   # #science
│   ├── Projects.astro  # #technology and #projects, edit projects[]
│   ├── Stack.astro     # #stack, rendered inside Projects
│   ├── Ventures.astro  # #enterprise and #ventures
│   ├── Arts.astro      # #arts-humanities
│   ├── About.astro
│   ├── Contact.astro
│   ├── AnalyticsNotice.astro       # homepage consent notice
│   └── AnalyticsPreferences.astro  # footer control and analytics logic
├── styles/global.css   # fonts, colour tokens, type scale, shared classes
└── pages/
    ├── index.astro     # assembles components, nothing else
    └── privacy.astro   # /privacy/, English and Indonesian
docs/analytics-activation.md    # open questions, verification and rollback
tests/                  # browser checks
```

## Editing content

- Publish a role, affiliation, number, link or project claim only after checking it at its source. If it cannot be confirmed, leave it out.
- Project stage labels must match what the project's own repository says.
- Keep existing section IDs working, since they may be linked from elsewhere.
- Use the semantic colour variables (`--text`, `--link`, `--surface` and so on), not raw hex values.

## Font licences

Manrope and IBM Plex Sans are used under the SIL Open Font License 1.1. The licence texts are in `public/fonts/`.
