import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, Server, Cpu, Layers, ShieldCheck } from 'lucide-react';
import { AOMIX_WHATSAPP_URL, TopNav } from './TopNav';

const ENDPOINTS = [
  {
    step: '01',
    method: 'POST',
    path: '/api/resolve-link',
    payload: '{ "url": "https://vt.tiktok.com/ZSGPR3TK9/", "key": "<resolveKey>" }',
    response: '{ post: { platform, id, author, title, duration_s }, presets: [{ app, id, link, existing_template }], external_links }',
    notes: 'Mendeteksi preset CapCut atau Alight Motion dari tautan TikTok, YouTube, atau share link.',
  },
  {
    step: '02',
    method: 'GET',
    path: '/api/resolve-queue?key=<resolveKey>',
    payload: 'Query: key',
    response: '{ position: number, state: "queued" | "running" | "done" }',
    notes: 'Memantau antrean resolusi link.',
  },
  {
    step: '03',
    method: 'POST',
    path: '/api/imports',
    payload: '{ "url": "<presetShareUrl>", "source_post": { ... } }',
    response: '{ status: "exists" | "queued", template: "1119", title }',
    notes: 'Mengimpor preset ke template ID dan meneruskan cookie unlocked.',
  },
  {
    step: '04',
    method: 'GET',
    path: '/api/templates?kind=all|app=alight-motion|capcut&q=...&cursor=...',
    payload: 'Query: kind, app, q, seed, cursor',
    response: '{ items: TemplateSummary[], next: string | null, counts }',
    notes: 'Daftar katalog template dengan filter engine dan pencarian.',
  },
  {
    step: '05',
    method: 'GET',
    path: '/api/t/:id & /api/t/:id/job',
    payload: 'Param: id',
    response: '{ engine, scene | draft, slots, texts, meta }',
    notes: 'Mengambil proyek, daftar slot foto, dan manifest aset.',
  },
  {
    step: '06',
    method: 'POST',
    path: '/api/convert-media?kind=image',
    payload: 'multipart/form-data (file)',
    response: 'Binary stream image/video',
    notes: 'Konversi fallback untuk format HEIC/foto non-standar.',
  },
  {
    step: '07',
    method: 'POST',
    path: '/api/t/:id/exports & /api/t/:id/exports/:exportId',
    payload: '{ width, height, fps, device } -> { status, stage, progress, duration_ms }',
    response: '{ id: "<exportJobId>" }',
    notes: 'Registrasi export job dan laporan checkpoint rendering ke backend referensi.',
  },
  {
    step: '08',
    method: 'GET',
    path: '/releases/:hash/am/engine.js & /releases/:hash/capcut/engine.js',
    payload: 'COOP: same-origin + COEP: credentialless',
    response: 'WebGL2 + WebCodecs (AM) & VESDK WASM (CapCut)',
    notes: 'Engine rendering resmi dari templateviral.web.id.',
  },
];

export function ApiDocsView() {
  return (
    <div className="min-h-screen bg-[var(--anime-night)] text-[var(--anime-ink)] flex flex-col">
      <TopNav />
      <main className="mx-auto w-full max-w-[1248px] flex-1 px-4 sm:px-6 py-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--anime-muted)] hover:text-[var(--anime-ink)] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Kembali ke Studio</span>
        </Link>

        <h1 className="mt-4 text-2xl sm:text-4xl font-semibold text-[var(--anime-ink)] tracking-tight">
          Arsitektur API
        </h1>
        <p className="mt-2 text-sm text-[var(--anime-muted)] max-w-2xl">
          Ringkasan endpoint proxy ke <span className="font-mono text-[var(--anime-ink)]">templateviral.web.id</span>.
        </p>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-4">
            <Server className="h-5 w-5 text-[var(--anime-accent-ink)]" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-[var(--anime-ink)]">API Proxy</h2>
            <p className="mt-1 text-xs text-[var(--anime-muted)]">
              Next.js Route Handlers meneruskan request dengan allowlist host, rate limiting, dan backoff.
            </p>
          </div>
          <div className="rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-4">
            <ShieldCheck className="h-5 w-5 text-[var(--anime-accent-ink)]" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-[var(--anime-ink)]">Cookie Bridge</h2>
            <p className="mt-1 text-xs text-[var(--anime-muted)]">
              Cookie <span className="font-mono">templateviral_unlocked</span> diteruskan aman sebagai HttpOnly cookie.
            </p>
          </div>
          <div className="rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)] p-4">
            <Cpu className="h-5 w-5 text-[var(--anime-accent-ink)]" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold text-[var(--anime-ink)]">Reference Engine</h2>
            <p className="mt-1 text-xs text-[var(--anime-muted)]">
              Rendering MP4 dijalankan langsung lewat modul resmi WebGL2/WebCodecs dan VESDK WASM.
            </p>
          </div>
        </div>

        <div className="mt-10 space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--anime-accent-ink)]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[var(--anime-ink)]">Daftar Endpoint</h2>
          </div>

          <div className="divide-y divide-[var(--anime-rule)] rounded-lg border border-[var(--anime-rule)] bg-[var(--anime-paper)]">
            {ENDPOINTS.map((ep) => (
              <div key={ep.step} className="p-5 space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-xs text-[var(--anime-accent-ink)] tabular-nums">{ep.step}.</span>
                  <span className="font-mono text-xs font-semibold text-[var(--anime-ink)]">{ep.method}</span>
                  <code className="font-mono text-xs sm:text-sm text-[var(--anime-ink)] break-all">
                    {ep.path}
                  </code>
                </div>
                <p className="text-xs text-[var(--anime-muted)]">{ep.notes}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-[11px] font-mono">
                  <div className="rounded-md bg-[var(--anime-night)] border border-[var(--anime-rule)] p-2.5 text-[var(--anime-secondary)] overflow-x-auto">
                    <div className="text-[var(--anime-muted)] mb-1">Request</div>
                    <div>{ep.payload}</div>
                  </div>
                  <div className="rounded-md bg-[var(--anime-night)] border border-[var(--anime-rule)] p-2.5 text-[var(--anime-secondary)] overflow-x-auto">
                    <div className="text-[var(--anime-muted)] mb-1">Response</div>
                    <div>{ep.response}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>

      <footer className="border-t border-[var(--anime-rule)] bg-[var(--anime-paper)] py-6">
        <div className="mx-auto max-w-[1248px] px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[var(--anime-muted)]">
          <span className="font-semibold text-[var(--anime-ink)]">viaa</span>
          <a
            href={AOMIX_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--anime-edge)] bg-[var(--anime-night)] px-4 py-2 text-xs font-semibold text-[var(--anime-ink)] hover:border-[var(--anime-accent-ink)]"
          >
            <span>Credit: AomiX</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--anime-accent-ink)]" aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
}
