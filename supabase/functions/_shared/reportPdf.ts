// Builds the job field-report PDF. Pure function: the pdf-lib module is injected
// so the same code runs in Deno (edge function) and Node (tests).
// Uses only erasable TypeScript syntax so Node can run it with --experimental-strip-types.

export type ReportEntry = {
  kind: 'before' | 'progress' | 'after' | 'note' | 'issue';
  note: string | null;
  author_name: string | null;
  created_at: string;
  image?: { bytes: Uint8Array } | null;
};

export type ReportData = {
  lang: 'en' | 'es';
  reportNumber: string;
  providerName: string;
  jobTitle: string;
  address: string;
  scheduledDate: string;
  completedAt?: string | null;
  summary: string;
  team: string[];
  entries: ReportEntry[];
  generatedAt: string;
};

const T = {
  en: {
    title: 'JOB REPORT', provider: 'Provider', job: 'Job', address: 'Address', date: 'Scheduled', completed: 'Completed',
    team: 'Team on site', summary: 'Work summary', noSummary: 'No summary provided.', activity: 'Activity & photos', compare: 'Before & after',
    page: 'Page', of: 'of', unavailable: '[image unavailable]', generated: 'Generated',
    kinds: { before: 'BEFORE', progress: 'IN PROGRESS', after: 'AFTER', note: 'NOTE', issue: 'ISSUE' },
    ref: 'Report',
  },
  es: {
    title: 'REPORTE DE TRABAJO', provider: 'Proveedor', job: 'Trabajo', address: 'Dirección', date: 'Programado', completed: 'Completado',
    team: 'Equipo en sitio', summary: 'Resumen del trabajo', noSummary: 'Sin resumen.', activity: 'Actividad y fotos', compare: 'Antes y después',
    page: 'Página', of: 'de', unavailable: '[imagen no disponible]', generated: 'Generado',
    kinds: { before: 'ANTES', progress: 'DURANTE', after: 'DESPUÉS', note: 'NOTA', issue: 'PROBLEMA' },
    ref: 'Reporte',
  },
};

const KIND_ORDER = { before: 0, progress: 1, note: 2, issue: 3, after: 4 };
const MAX_IMG_W = 400;
const MAX_IMG_H = 250;

export async function buildReportPdf(lib: any, d: ReportData): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = lib;
  const t = T[d.lang] ?? T.en;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const allowed: Set<number> = new Set(font.getCharacterSet());

  // WinAnsi only: replace anything the font cannot encode so drawText never throws.
  const clean = (s: unknown): string =>
    Array.from(String(s ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  '))
      .map((ch) => (ch === '\n' || allowed.has(ch.codePointAt(0)!) ? ch : '?'))
      .join('');

  const PW = 595.28, PH = 841.89, M = 48, CW = PW - 2 * M;
  const navy = rgb(0.106, 0.227, 0.42), cyan = rgb(0, 0.706, 0.847), grey = rgb(0.4, 0.45, 0.5), ink = rgb(0.05, 0.1, 0.16);
  const line = rgb(0.86, 0.89, 0.93);

  let page = pdf.addPage([PW, PH]);
  let y = PH - M;

  const wrap = (text: string, f: any, size: number, width: number): string[] => {
    const out: string[] = [];
    for (const para of clean(text).split('\n')) {
      if (!para.trim()) { out.push(''); continue; }
      let cur = '';
      for (const word of para.split(/\s+/)) {
        let w = word;
        // hard-break words longer than the line
        while (f.widthOfTextAtSize(w, size) > width) {
          let i = w.length;
          while (i > 1 && f.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
          if (cur) { out.push(cur); cur = ''; }
          out.push(w.slice(0, i)); w = w.slice(i);
        }
        const test = cur ? `${cur} ${w}` : w;
        if (f.widthOfTextAtSize(test, size) <= width) cur = test;
        else { out.push(cur); cur = w; }
      }
      out.push(cur);
    }
    return out;
  };

  const ensure = (h: number) => {
    if (y - h < M + 20) { page = pdf.addPage([PW, PH]); y = PH - M; }
  };

  const text = (s: string, o: { size?: number; f?: any; color?: any; x?: number; width?: number; gap?: number } = {}) => {
    const size = o.size ?? 10, f = o.f ?? font, lh = size * 1.4;
    for (const ln of wrap(s, f, size, o.width ?? CW)) {
      ensure(lh);
      if (ln) page.drawText(ln, { x: o.x ?? M, y: y - size, size, font: f, color: o.color ?? ink });
      y -= lh;
    }
    y -= o.gap ?? 0;
  };

  // ── Header band ────────────────────────────────────────────────────────────
  page.drawRectangle({ x: 0, y: PH - 86, width: PW, height: 86, color: navy });
  page.drawText('ProVendor', { x: M, y: PH - 48, size: 22, font: bold, color: rgb(1, 1, 1) });
  page.drawText(clean(t.title), { x: M, y: PH - 68, size: 11, font, color: rgb(0.7, 0.9, 1) });
  const ref = clean(`${t.ref} ${d.reportNumber}`);
  page.drawText(ref, { x: PW - M - bold.widthOfTextAtSize(ref, 11), y: PH - 48, size: 11, font: bold, color: rgb(1, 1, 1) });
  y = PH - 86 - 24;

  // ── Meta ───────────────────────────────────────────────────────────────────
  const meta: [string, string][] = [
    [t.provider, d.providerName], [t.job, d.jobTitle], [t.address, d.address], [t.date, d.scheduledDate],
  ];
  if (d.completedAt) meta.push([t.completed, d.completedAt]);
  for (const [k, v] of meta) {
    ensure(16);
    page.drawText(clean(k.toUpperCase()), { x: M, y: y - 9, size: 8, font: bold, color: grey });
    const lines = wrap(v || '—', font, 10, CW - 110);
    let yy = y;
    for (const ln of lines) { page.drawText(ln, { x: M + 110, y: yy - 10, size: 10, font, color: ink }); yy -= 14; }
    y = Math.min(y - 16, yy - 2);
  }
  y -= 6;
  page.drawLine({ start: { x: M, y }, end: { x: PW - M, y }, thickness: 0.7, color: line });
  y -= 16;

  const heading = (s: string) => {
    ensure(30);
    page.drawText(clean(s.toUpperCase()), { x: M, y: y - 10, size: 10, font: bold, color: cyan });
    y -= 22;
  };

  if (d.team.length) { heading(t.team); text(d.team.join(', '), { gap: 12 }); }
  heading(t.summary);
  text(d.summary?.trim() || t.noSummary, { color: d.summary?.trim() ? ink : grey, gap: 14 });

  // ── Before / after comparison (paired side by side) ───────────────────────
  const withImg = (k: string) => d.entries
    .filter((e) => e.kind === k && e.image)
    .sort((x, y) => x.created_at.localeCompare(y.created_at));
  const befores = withImg('before'), afters = withImg('after');
  const pairs = Math.min(befores.length, afters.length);
  const paired = new Set<ReportEntry>();
  if (pairs > 0) {
    heading(t.compare);
    const colW = (CW - 14) / 2, maxH = 190;
    const embed = async (e: ReportEntry) => {
      try {
        const b = e.image!.bytes;
        const im = b[0] === 0x89 && b[1] === 0x50 ? await pdf.embedPng(b) : await pdf.embedJpg(b);
        const sc = Math.min(colW / im.width, maxH / im.height, 1);
        return { im, w: im.width * sc, h: im.height * sc };
      } catch (_err) { return null; }
    };
    for (let i = 0; i < pairs; i++) {
      const [L, R] = [await embed(befores[i]), await embed(afters[i])];
      if (!L || !R) continue;
      paired.add(befores[i]); paired.add(afters[i]);
      const rowH = Math.max(L.h, R.h);
      ensure(rowH + 40);
      page.drawText(clean(t.kinds.before), { x: M, y: y - 9, size: 8, font: bold, color: navy });
      page.drawText(clean(t.kinds.after), { x: M + colW + 14, y: y - 9, size: 8, font: bold, color: rgb(0.02, 0.6, 0.4) });
      y -= 14;
      page.drawImage(L.im, { x: M, y: y - L.h, width: L.w, height: L.h });
      page.drawImage(R.im, { x: M + colW + 14, y: y - R.h, width: R.w, height: R.h });
      y -= rowH + 8;
      for (const [e, x] of [[befores[i], M], [afters[i], M + colW + 14]] as [ReportEntry, number][]) {
        if (e.note?.trim()) {
          const ln = wrap(e.note, font, 8.5, colW)[0] ?? '';
          page.drawText(ln, { x, y: y - 8, size: 8.5, font, color: grey });
        }
      }
      y -= 18;
    }
    y -= 6;
  }

  if (d.entries.some((e) => !paired.has(e))) { ensure(150); heading(t.activity); }

  // ── Entries ────────────────────────────────────────────────────────────────
  const entries = d.entries.filter((e) => !paired.has(e)).sort((a, b) =>
    (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || a.created_at.localeCompare(b.created_at));

  for (const e of entries) {
    const when = new Date(e.created_at);
    const stamp = `${when.toISOString().slice(0, 10)} ${when.toISOString().slice(11, 16)} UTC`;

    // Embed first so the whole entry (label + note + photo) can be kept on one page.
    let img: any = null, w = 0, h = 0;
    if (e.image) {
      try {
        const b = e.image.bytes;
        const isPng = b[0] === 0x89 && b[1] === 0x50;
        img = isPng ? await pdf.embedPng(b) : await pdf.embedJpg(b);
        const sc = Math.min(MAX_IMG_W / img.width, MAX_IMG_H / img.height, 1);
        w = img.width * sc; h = img.height * sc;
      } catch (_err) { img = null; }
    }
    const noteLines = e.note?.trim() ? wrap(e.note, font, 10, CW).length : 0;
    const needed = 22 + noteLines * 14 + 4 + (e.image ? (img ? h + 10 : 14) : 0) + 18;
    ensure(Math.min(needed, PH - 2 * M - 20));

    const label = clean(t.kinds[e.kind] ?? e.kind);
    const pillW = bold.widthOfTextAtSize(label, 8) + 12;
    page.drawRectangle({ x: M, y: y - 14, width: pillW, height: 14, color: e.kind === 'issue' ? rgb(0.94, 0.28, 0.44) : navy });
    page.drawText(label, { x: M + 6, y: y - 10.5, size: 8, font: bold, color: rgb(1, 1, 1) });
    page.drawText(clean(`${e.author_name ?? ''}  ·  ${stamp}`), { x: M + pillW + 8, y: y - 10.5, size: 8.5, font, color: grey });
    y -= 22;
    if (e.note?.trim()) text(e.note, { size: 10, gap: 4 });

    if (e.image) {
      if (img) {
        ensure(h + 8);
        page.drawRectangle({ x: M - 1, y: y - h - 1, width: w + 2, height: h + 2, borderColor: line, borderWidth: 0.7 });
        page.drawImage(img, { x: M, y: y - h, width: w, height: h });
        y -= h + 10;
      } else {
        text(t.unavailable, { size: 9, color: grey });
      }
    }
    y -= 8;
    page.drawLine({ start: { x: M, y: y + 2 }, end: { x: PW - M, y: y + 2 }, thickness: 0.4, color: line });
    y -= 10;
  }

  // ── Footer on every page ───────────────────────────────────────────────────
  const pages = pdf.getPages();
  pages.forEach((p: any, i: number) => {
    const foot = clean(`${t.generated} ${d.generatedAt}   |   ${t.page} ${i + 1} ${t.of} ${pages.length}`);
    p.drawText(foot, { x: M, y: 24, size: 8, font, color: grey });
  });

  return await pdf.save();
}
