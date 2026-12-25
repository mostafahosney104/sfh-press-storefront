# S.F.H PRESS — Official Storefront

Live site: https://sfh-press.pages.dev

## Structure
- `scripts/buildModernPortal.js`: Generates the Nordic Editorial storefront (`index.html`, `catalog.json`, `covers/*.webp`, `sitemap.xml`, `robots.txt`).
- `services/smartLinkService.js`: Generates individual book landing pages (`/<project_id>/index.html`).
- `templates/links.html`: Links hub page (`/links`).

## Workflow
1. Open a Pull Request against `main` with your storefront or book-page improvements.
2. Once reviewed and merged, the studio syncs and deploys the updated build to `https://sfh-press.pages.dev`.
