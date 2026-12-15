import Link from 'next/link';
import { ArrowLeft, Server, Cpu, Layers, ShieldCheck } from 'lucide-react';
import { TopNav } from './TopNav';

const ENDPOINTS = [
  {
    step: '01',
    method: 'POST',
    path: '/api/resolve-link',
    upstream: 'https://templateviral.web.id/api/resolve-link',
    payload: '{ "url": "https://vt.tiktok.com/ZSGPR3TK9/", "key": "<resolveKey>" }',
    response: '{ post: { platform, id, author, title, duration_s }, presets: [{ app, id, link, existing_template }], external_links, scanned }',
    notes: 'Resolves TikTok, YouTube, CapCut, and Alight Motion share links by scanning captions, creator replies, and bio links.',
  },
  {
    step: '02',
    method: 'GET',
    path: '/api/resolve-queue?key=<resolveKey>',
    upstream: 'https://templateviral.web.id/api/resolve-queue',
    payload: 'Query parameter: key',
    response: '{ position: number, state: "queued" | "running" | "done" }',
    notes: 'Polled every 1.5s while a link resolution request is active in the upstream queue.',
  },
  {
    step: '03',
    method: 'POST',
    path: '/api/imports',
    upstream: 'https://templateviral.web.id/api/imports',
    payload: '{ "url": "<presetShareUrl>", "source_post": { ... } }',
    response: '{ status: "exists" | "queued", template: "1119", title, templates, missing_fonts }',
    notes: 'Registers or unlocks the resolved preset. Returns Set-Cookie: templateviral_unlocked which our proxy bridges into an HttpOnly cookie on our origin.',
  },
  {
    step: '04',
    method: 'GET',
    path: '/api/templates?kind=all|app=alight-motion|capcut&q=...&cursor=...',
    upstream: 'https://templateviral.web.id/api/templates',
    payload: 'Query parameters: kind, app, q, seed, cursor',
    response: '{ items: TemplateSummary[], next: string | null, counts: { all, ai, mine } }',
    notes: 'Paginated template catalog with search and engine filtering.',
  },
  {
    step: '05',
    method: 'GET',
    path: '/api/t/:id & /api/t/:id/job',
    upstream: 'https://templateviral.web.id/api/t/:id/job',
    payload: 'Path parameter: id (and bridged unlocked cookie)',
    response: 'Alight Motion: { engine: "am", scene, amPack, slots, texts, meta } · CapCut: { draft, slots, texts, mediaIds, effects, meta }',
    notes: 'Fetches full project graph, slot dimensions, and asset manifest required by the reference editor.',
  },
  {
    step: '06',
    method: 'POST',
    path: '/api/convert-media?kind=image',
    upstream: 'https://templateviral.web.id/api/convert-media',
    payload: 'multipart/form-data (file)',
    response: 'Converted browser-decodable image/video binary stream',
    notes: 'Used automatically as fallback when user uploads HEIC or formats not natively decodable by createImageBitmap.',
  },
  {
    step: '07',
    method: 'POST',
    path: '/api/t/:id/exports & /api/t/:id/exports/:exportId',
    upstream: 'https://templateviral.web.id/api/t/:id/exports',
    payload: '{ id, width, height, fps, device, requested } -> { status, stage, progress, duration_ms }',
    response: '{ id: "<exportJobId>" }',
    notes: 'Registers the export run ID on TemplateViral and reports rendering stage/progress/completion checkpoints.',
  },
  {
    step: '08',
    method: 'GET',
    path: '/releases/:hash/am/engine.js & /releases/:hash/capcut/engine.js',
    upstream: 'https://templateviral.web.id/releases/2303f2da52b5233e65f3a972db914ce0cfee0b18/...',
    payload: 'COOP: same-origin + COEP: credentialless',
    response: 'Reference WebGL2 + WebCodecs (AM) & VESDK WASM (CapCut) rendering engines',
    notes: 'TemplateViral has no server-side /api/render FFmpeg endpoint. MP4 rendering runs in-browser using these official proxied engine modules.',
  },
];

export function ApiDocsView() {
  return (
    <div className="min-h-screen bg-[#09090a] flex flex-col">
      <TopNav />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 py-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Viaa Studio</span>
        </Link>

        <h1 className="mt-4 text-2xl sm:text-4xl font-bold text-white tracking-tight">
          Reverse-Engineered API &amp; Rendering Architecture
        </h1>
        <p className="mt-3 text-sm sm:text-base text-zinc-400 max-w-3xl">
          Every endpoint below was verified directly from live network traffic on{' '}
          <span className="font-mono text-zinc-200">templateviral.web.id</span>. No synthetic
          endpoints, mock job IDs, or standalone FFmpeg rendering servers are used.
        </p>

        {/* Key architectural findings */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-xl border border-white/10 bg-[#121215] p-4">
            <Server className="h-5 w-5 text-[#d4ff2b]" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-white">Next.js API Proxy</h2>
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
              Server-side Route Handlers forward requests to templateviral.web.id with strict host
              allowlisting, timeouts, rate limiting, and exponential backoff.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#121215] p-4">
            <ShieldCheck className="h-5 w-5 text-[#d4ff2b]" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-white">Unlocked Cookie Bridge</h2>
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
              Importing a TikTok-resolved preset sets an upstream{' '}
              <span className="font-mono text-zinc-200">templateviral_unlocked</span> cookie,
              bridged safely into an <span className="font-mono text-zinc-200">HttpOnly</span>{' '}
              cookie on our origin.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#121215] p-4">
            <Cpu className="h-5 w-5 text-[#d4ff2b]" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-white">Reference Render Engine</h2>
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
              TemplateViral executes MP4 rendering via its published WebGL2/WebCodecs (Alight
              Motion) and VESDK WASM (CapCut) modules—not a backend FFmpeg worker.
            </p>
          </div>
        </div>

        {/* Endpoint Catalog */}
        <div className="mt-10 space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#d4ff2b]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-white">Verified API Endpoints &amp; Call Sequence</h2>
          </div>

          <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#121215]">
            {ENDPOINTS.map((ep) => (
              <div key={ep.step} className="p-5 space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-xs text-[#d4ff2b] tabular-nums">{ep.step}.</span>
                  <span className="font-mono text-xs font-semibold text-white">{ep.method}</span>
                  <code className="font-mono text-xs sm:text-sm text-zinc-100 break-all">
                    {ep.path}
                  </code>
                </div>
                <p className="text-xs text-zinc-400">{ep.notes}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-[11px] font-mono">
                  <div className="rounded-lg bg-[#09090a] border border-white/8 p-2.5 text-zinc-300 overflow-x-auto">
                    <div className="text-zinc-500 mb-1">Request</div>
                    <div>{ep.payload}</div>
                  </div>
                  <div className="rounded-lg bg-[#09090a] border border-white/8 p-2.5 text-zinc-300 overflow-x-auto">
                    <div className="text-zinc-500 mb-1">Response</div>
                    <div>{ep.response}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
