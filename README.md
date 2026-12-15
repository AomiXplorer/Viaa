# Viaa — Viral Video Template Studio

Viaa is a Next.js (App Router, TypeScript, Tailwind CSS) functional integration client for the TemplateViral API (`https://templateviral.web.id`), enabling link resolution, photo slot customization, crop/zoom/reorder, reference engine preview & MP4 export, and export job telemetry tracking without server-side FFmpeg.

## End-to-End API Flow

1. **Link Resolution**: `POST /api/resolve-link` `{ url, key }` + queue polling via `GET /api/resolve-queue?key=...`
2. **Template Unlock / Import**: `POST /api/imports` `{ url, source_post }` (bridges `templateviral_unlocked` as `HttpOnly` `tv_unlocked` cookie)
3. **Metadata & Project Payload**: `GET /api/t/:id` + `GET /api/t/:id/job` (Alight Motion `scene`/`amPack` or CapCut `draft`/`effects`/`mediaIds`)
4. **Media Conversion Fallback**: `POST /api/convert-media` for non-native image formats
5. **Reference Rendering Engines**: Proxied under `/releases/:hash/*` (`am/engine.js`, `am/assets.js`, `capcut/engine.js`, `vesdk/*`) with COOP/COEP headers (`same-origin` + `credentialless`)
6. **Export Job Lifecycle**: `POST /api/t/:id/exports` (issues real Job ID) and `POST /api/t/:id/exports/:exportId` (reports `preparing`, `assets`, `audio`, `frames`, `muxing`, and `completed`/`failed`)

## Modular Client Architecture (`lib/api/`)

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

## Local Development & Verification

```bash
npm install
npx tsx --test lib/api/core.test.ts
npm run lint
npm run build
```
