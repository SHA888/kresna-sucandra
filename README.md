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
npm test                 # or: node analytics.mjs chromium
```

## Analytics and privacy

- Metricool loads only on `kresnasucandra.com`, and only after the visitor allows it. The logic is the inline script in `Base.astro`.
- If what visitors agree to changes, update both languages in `privacy.astro` and raise `VERSION` in that script so they are asked again.

## Structure

```
public/
├── CNAME               # custom domain, do not remove
├── favicon.svg
├── images/             # approved portrait, used unmodified
└── fonts/              # self-hosted fonts and their licences
src/
├── layouts/Base.astro  # metadata, header, navigation, footer, analytics choice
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
│   └── AnalyticsNotice.astro  # first-visit notice and preferences
├── styles/global.css   # fonts, colour tokens, type scale, shared classes
└── pages/
    ├── index.astro     # assembles components, nothing else
    └── privacy.astro   # /privacy/, English and Indonesian
tests/                  # browser checks
```

## Editing content

- Publish a role, affiliation, number, link or project claim only after checking it at its source. If it cannot be confirmed, leave it out.
- Project stage labels must match what the project's own repository says.
- Keep existing section IDs working, since they may be linked from elsewhere.
- Use the semantic colour variables (`--text`, `--link`, `--surface` and so on), not raw hex values.

## Font licences

Manrope and IBM Plex Sans are used under the SIL Open Font License 1.1. The licence texts are in `public/fonts/`.
