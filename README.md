# Viaa — Viral Video Template Studio

Viaa is a Next.js (App Router, TypeScript, Tailwind CSS) functional integration client for the TemplateViral API (`https://templateviral.web.id`), enabling link resolution, photo slot customization, crop/zoom/reorder, reference engine preview & MP4 export, and export job telemetry tracking without server-side FFmpeg.

## Link Routing

The search box accepts three kinds of links, and each one takes its own route:

| Pasted link | Detected by (`lib/api/linkParser.ts`) | Route |
| --- | --- | --- |
| Alight Motion share link (`alightcreative.com/am/share/...`) | host + path | `POST /api/imports` → `/t/:id` editor |
| CapCut template link (`capcut.com/template-detail/<id>`, `capcut.com/t/<code>`) | host + path | `POST /api/imports` → `/t/:id` editor |
| TikTok / YouTube post | host | `POST /api/resolve-link` → preset picker → import |

CapCut and Alight Motion links never go through the video resolver, so they no
longer bounce back with the resolver's "paste a TikTok or YouTube link" answer.
Upstream rejections are translated into Indonesian guidance in
`localizeUpstreamError`, and short Alight Motion links without a `/p/` segment are
called out specifically.

## End-to-End API Flow

1. **Link Resolution**: `POST /api/resolve-link` `{ url, key }` + queue polling via `GET /api/resolve-queue?key=...`
2. **Template Unlock / Import**: `POST /api/imports` `{ url, source_post }` (bridges `templateviral_unlocked` as `HttpOnly` `tv_unlocked` cookie)
3. **Metadata & Project Payload**: `GET /api/t/:id` + `GET /api/t/:id/job` (Alight Motion `scene`/`amPack` or CapCut `draft`/`effects`/`mediaIds`)
4. **Media Conversion Fallback**: `POST /api/convert-media` for non-native image formats
5. **Reference Rendering Engines**: Proxied under `/releases/:hash/*` (`am/engine.js`, `am/assets.js`, `capcut/engine.js`, `vesdk/*`) with COOP/COEP headers (`same-origin` + `credentialless`)
6. **Export Job Lifecycle**: `POST /api/t/:id/exports` (issues real Job ID) and `POST /api/t/:id/exports/:exportId` (reports `preparing`, `assets`, `audio`, `frames`, `muxing`, and `completed`/`failed`)

## Modular Client Architecture (`lib/api/`)

- `linkParser.ts` — Pasted-text normalisation and CapCut/Alight Motion vs TikTok/YouTube routing
- `videoResolver.ts` — URL validation, platform detection, resolver + queue polling, and import unlock
- `videoMetadata.ts` — Template catalog, metadata, job payloads, and asset URL builders
- `photoUpload.ts` — Photo decoding, `/api/convert-media` fallback, aspect-fill crop math, and cropped Blob rendering
- `editorConfig.ts` — Slot mapping, reordering, CapCut/Alight Motion payload builders, and local snapshot persistence
- `renderClient.ts` — WebCodecs probe, resolution/bitrate config, and reference engine execution
- `renderStatus.ts` — Upstream export job registration, checkpoint reporting, and `localStorage` refresh recovery
- `downloadClient.ts` — Object URL lifecycle management and MP4 file download

## Environment Variables

See `.env.example`:

- `TEMPLATEVIRAL_API_BASE` — Upstream reference API base URL (default: `https://templateviral.web.id`)
- `TEMPLATEVIRAL_RELEASE` — Reference release bundle hash

## Home Page

- No top navigation bar: the hero and the catalog's own filter tabs carry the page, and the brand plus the AomiX credit sit in the footer.
- Dark-only palette (`--anime-*` tokens in `app/globals.css`, taken from the Aznime palette); the light theme and `ThemeToggle` were removed.
- `TypeGarden` paints the headline into a canvas with the same token colors.
- `Reveal` fades sections in on scroll, `TemplateCover` blurs each thumbnail until it decodes so the grid no longer flashes, and the search button runs a sweep plus a staged label (`Mencari…` / `Antrean #n` / `Menyiapkan…`) while it works.
- The mascot sits in a framed card next to the search panel.

## Upstream Unlock Tokens

An imported template is only readable while the request carries its
`templateviral_unlocked` token, and the upstream honours just the **first**
cookie of that name. The bridge in `lib/proxy/unlockTokens.ts` therefore stores
the tokens as a comma list and forwards the single token that matches the
template id in the request path, newest first. Forwarding the whole list is what
made `/api/t/:id` answer 404 for a template that had just been imported.

## Local Development & Verification

```bash
npm install
npx tsx --test lib/api/core.test.ts lib/proxy/unlockTokens.test.ts
npm run lint
npm run build
```
