import { PDFDocument, StandardFonts, degrees, rgb } from "@cantoo/pdf-lib";
import JSZip from "jszip";

const pdfBlob = (bytes) => new Blob([bytes], { type: "application/pdf" });
const load = async (file) => PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
const done = async (doc, name, note) => ({ blob: pdfBlob(await doc.save()), name, note });
const fmt = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const toBlob = (canvas, type, q) => new Promise((r) => canvas.toBlob(r, type, q));
const hexToRgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
// Standard PDF fonts only support Latin characters. Replace anything else.
const clean = (s) =>
  s.replace(/\xAD/g, "").replace(/\s/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF\u2018\u2019\u201C\u201D\u2013\u2014\u2022\u2026\u20AC\u2122]/g, "?");

/* ---------- pdf.js helpers ---------- */

async function getPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return pdfjs;
}

export async function openPdf(file, password) {
  const pdfjs = await getPdfjs();
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password }).promise;
}

async function renderToCanvas(page, scale) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

export async function renderPage(pdf, n, scale) {
  const page = await pdf.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const canvas = await renderToCanvas(page, scale);
  return { url: canvas.toDataURL("image/jpeg", 0.92), pw: base.width, ph: base.height };
}

async function rasterize(file, scale, quality, onProgress) {
  const pdf = await openPdf(file);
  const out = await PDFDocument.create();
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress?.(`Page ${i} of ${pdf.numPages}`);
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const canvas = await renderToCanvas(page, scale);
    const blob = await toBlob(canvas, "image/jpeg", quality);
    const img = await out.embedJpg(await blob.arrayBuffer());
    out.addPage([base.width, base.height]).drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
    page.cleanup();
  }
  return out;
}

/* ---------- organize ---------- */

export async function mergePdfs(files) {
  const out = await PDFDocument.create();
  for (const file of files) {
    const src = await load(file);
    (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
  }
  return done(out, "merged.pdf");
}

function parseRanges(text, total) {
  const t = text.trim();
  if (!t) return Array.from({ length: total }, (_, i) => [i]);
  return t.split(",").map((part) => {
    const [a, b = a] = part.split("-").map((n) => parseInt(n.trim(), 10));
    if (!(a >= 1) || !(b >= a) || b > total) {
      throw new Error(`"${part.trim()}" is not a valid range. This file has ${total} pages.`);
    }
    return Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i);
  });
}

export async function splitPdf(file, rangeText) {
  const src = await load(file);
  const groups = parseRanges(rangeText, src.getPageCount());
  const parts = [];
  for (const g of groups) {
    const doc = await PDFDocument.create();
    (await doc.copyPages(src, g)).forEach((p) => doc.addPage(p));
    parts.push(await doc.save());
  }
  if (parts.length === 1) return { blob: pdfBlob(parts[0]), name: "split.pdf" };
  const zip = new JSZip();
  parts.forEach((bytes, i) => zip.file(`part-${i + 1}.pdf`, bytes));
  return { blob: await zip.generateAsync({ type: "blob" }), name: "split-pdfs.zip" };
}

export async function removePages(file, text) {
  const doc = await load(file);
  const drop = [...new Set(parseRanges(text, doc.getPageCount()).flat())].sort((a, b) => b - a);
  if (drop.length >= doc.getPageCount()) throw new Error("You cannot remove every page of the PDF.");
  drop.forEach((i) => doc.removePage(i));
  return done(doc, "pages-removed.pdf");
}

export async function extractPages(file, text) {
  const src = await load(file);
  const keep = [...new Set(parseRanges(text, src.getPageCount()).flat())].sort((a, b) => a - b);
  const out = await PDFDocument.create();
  (await out.copyPages(src, keep)).forEach((p) => out.addPage(p));
  return done(out, "extracted.pdf");
}

/* ---------- optimize ---------- */

const LEVELS = { low: [2, 0.85], medium: [1.5, 0.65], high: [1.1, 0.5] };

export async function compressPdf(file, level, onProgress) {
  const [scale, quality] = LEVELS[level] || LEVELS.medium;
  const out = await rasterize(file, scale, quality, onProgress);
  const bytes = await out.save();
  if (bytes.length >= file.size) {
    throw new Error("This PDF is already small. Compressing it would not make it smaller.");
  }
  return { blob: pdfBlob(bytes), name: "compressed.pdf", note: `Size reduced from ${fmt(file.size)} to ${fmt(bytes.length)}.` };
}

export async function repairPdf(file, onProgress) {
  try {
    const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const out = await PDFDocument.create();
    (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
    if (!out.getPageCount()) throw new Error("No pages");
    return done(out, "repaired.pdf", "The file was rebuilt successfully.");
  } catch {
    try {
      const out = await rasterize(file, 1.5, 0.8, onProgress);
      if (!out.getPageCount()) throw new Error("No pages");
      return done(out, "repaired.pdf", "The file structure was damaged, so pages were saved as images. Text is not selectable.");
    } catch {
      throw new Error("This file is too damaged to repair.");
    }
  }
}

export async function ocrPdf(file, onProgress) {
  const { createWorker } = await import("tesseract.js");
  const pdf = await openPdf(file);
  onProgress?.("Loading OCR engine");
  const worker = await createWorker("eng");
  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const scale = 2;
  let words = 0;
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      onProgress?.(`Reading page ${i} of ${pdf.numPages}`);
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const canvas = await renderToCanvas(page, scale);
      const { data } = await worker.recognize(canvas);
      const blob = await toBlob(canvas, "image/jpeg", 0.85);
      const img = await out.embedJpg(await blob.arrayBuffer());
      const p = out.addPage([base.width, base.height]);
      p.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
      for (const w of data.words || []) {
        const t = clean(w.text || "").trim();
        if (!t) continue;
        const natural = font.widthOfTextAtSize(t, 1);
        const { x0, y0, x1, y1 } = w.bbox;
        const size = (x1 - x0) / scale / natural;
        if (!natural || !(size >= 1)) continue;
        p.drawText(t, {
          x: x0 / scale,
          y: base.height - y1 / scale + ((y1 - y0) / scale) * 0.2,
          size, font, opacity: 0,
        });
        words++;
      }
      page.cleanup();
    }
  } finally {
    await worker.terminate();
  }
  if (!words) throw new Error("No text was found in this PDF.");
  return done(out, "searchable.pdf", `Text recognised: ${words} words.`);
}

/* ---------- convert ---------- */

export async function imagesToPdf(files) {
  const doc = await PDFDocument.create();
  for (const file of files) {
    const bytes = await file.arrayBuffer();
    const img = file.type === "image/png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const page = doc.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  return done(doc, "images.pdf");
}

export async function pdfToJpg(file) {
  const pdf = await openPdf(file);
  const zip = new JSZip();
  let single = null;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const canvas = await renderToCanvas(page, 2);
    single = await toBlob(canvas, "image/jpeg", 0.92);
    zip.file(`page-${i}.jpg`, single);
  }
  if (pdf.numPages === 1) return { blob: single, name: "page-1.jpg" };
  return { blob: await zip.generateAsync({ type: "blob" }), name: "pdf-pages.zip" };
}

/* Word to PDF */

const PAGE_W = 595.28, PAGE_H = 841.89, MARGIN = 56;

function runsOf(node, st = { b: false, i: false }, out = []) {
  node.childNodes.forEach((n) => {
    if (n.nodeType === 3) out.push({ t: n.textContent, ...st });
    else if (n.nodeName === "BR") out.push({ br: true });
    else if (n.nodeType === 1 && !/^(IMG|UL|OL|TABLE)$/.test(n.nodeName)) {
      runsOf(n, { b: st.b || /^(STRONG|B)$/.test(n.nodeName), i: st.i || /^(EM|I)$/.test(n.nodeName) }, out);
    }
  });
  return out;
}

function layoutLines(tokens, size, maxW) {
  const lines = [];
  let cur = [], w = 0;
  const flush = () => {
    while (cur.length && cur.at(-1).s === " ") cur.pop();
    lines.push(cur);
    cur = [];
    w = 0;
  };
  for (const t of tokens) {
    if (t.br) { flush(); continue; }
    if (t.s === " " && !cur.length) continue;
    const tw = t.f.widthOfTextAtSize(t.s, size);
    if (t.s !== " " && tw > maxW) {
      for (const ch of t.s) {
        const cw = t.f.widthOfTextAtSize(ch, size);
        if (w + cw > maxW && cur.length) flush();
        cur.push({ s: ch, f: t.f });
        w += cw;
      }
      continue;
    }
    if (t.s !== " " && w + tw > maxW && cur.length) flush();
    cur.push(t);
    w += tw;
  }
  if (cur.length) flush();
  return lines;
}

export async function wordToPdf(file, onProgress) {
  if (!/\.docx$/i.test(file.name)) throw new Error("Only DOCX files are supported. Save the file as DOCX in Word and try again.");
  onProgress?.("Reading document");
  const mod = await import("mammoth/mammoth.browser.js");
  const mammoth = mod.default || mod;
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  const body = new DOMParser().parseFromString(html, "text/html").body;

  const doc = await PDFDocument.create();
  const F = {
    r: await doc.embedFont(StandardFonts.Helvetica),
    b: await doc.embedFont(StandardFonts.HelveticaBold),
    i: await doc.embedFont(StandardFonts.HelveticaOblique),
    bi: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const maxW = PAGE_W - 2 * MARGIN;
  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  let drawn = 0;
  const ensure = (h) => {
    if (y - h < MARGIN && y < PAGE_H - MARGIN) { page = doc.addPage([PAGE_W, PAGE_H]); y = PAGE_H - MARGIN; }
  };

  const toTokens = (runs, forceBold) => {
    const tokens = [];
    runs.forEach((r) => {
      if (r.br) { tokens.push({ br: true }); return; }
      const f = F[(r.b || forceBold ? "b" : "") + (r.i ? "i" : "") || "r"];
      (r.t.match(/\S+|\s+/g) || []).forEach((s) => tokens.push({ s: /\s/.test(s[0]) ? " " : clean(s), f }));
    });
    return tokens;
  };

  const drawLine = (line, x, baseline, size) => {
    for (const t of line) {
      if (t.s !== " ") page.drawText(t.s, { x, y: baseline, size, font: t.f, color: rgb(0.1, 0.1, 0.12) });
      x += t.f.widthOfTextAtSize(t.s, size);
    }
  };

  const text = (el, { size, bold, indent = 0, prefix = "", before = 0, after = 6 }) => {
    const lines = layoutLines(toTokens(runsOf(el), bold), size, maxW - indent - (prefix ? 16 : 0));
    if (lines.length) y -= before;
    const lh = size * 1.35;
    lines.forEach((line, i) => {
      ensure(lh);
      if (i === 0 && prefix) page.drawText(prefix, { x: MARGIN + indent, y: y - size, size, font: F.r });
      drawLine(line, MARGIN + indent + (prefix ? 16 : 0), y - size, size);
      y -= lh;
      drawn++;
    });
    if (lines.length) y -= after;
  };

  const images = async (el, indent = 0) => {
    for (const im of el.querySelectorAll("img")) {
      const m = /^data:image\/(png|jpe?g);base64,/i.exec(im.getAttribute("src") || "");
      if (!m) continue;
      try {
        const pic = /png/i.test(m[1]) ? await doc.embedPng(im.getAttribute("src")) : await doc.embedJpg(im.getAttribute("src"));
        const k = Math.min(1, (maxW - indent) / pic.width, (PAGE_H - 2 * MARGIN) / pic.height);
        const w = pic.width * k, h = pic.height * k;
        ensure(h);
        page.drawImage(pic, { x: MARGIN + indent, y: y - h, width: w, height: h });
        y -= h + 8;
        drawn++;
      } catch { /* skip unsupported image */ }
    }
  };

  const table = (el) => {
    for (const tr of el.querySelectorAll("tr")) {
      const cells = [...tr.children];
      if (!cells.length) continue;
      const colW = maxW / cells.length;
      const cl = cells.map((c) => layoutLines(toTokens(runsOf(c), false), 10, colW - 10));
      const h = Math.max(1, ...cl.map((l) => l.length)) * 13.5 + 8;
      ensure(h);
      cells.forEach((_, ci) => {
        page.drawRectangle({ x: MARGIN + ci * colW, y: y - h, width: colW, height: h, borderColor: rgb(0.7, 0.7, 0.72), borderWidth: 0.5 });
        cl[ci].forEach((line, li) => drawLine(line, MARGIN + ci * colW + 5, y - 14 - li * 13.5, 10));
      });
      y -= h;
      drawn++;
    }
    y -= 8;
  };

  const SIZES = { H1: 24, H2: 20, H3: 17, H4: 15, H5: 13, H6: 12 };
  const block = async (el, indent = 0) => {
    const tag = el.nodeName;
    if (SIZES[tag]) { text(el, { size: SIZES[tag], bold: true, before: 8, after: 6, indent }); await images(el, indent); }
    else if (tag === "UL" || tag === "OL") {
      let n = 1;
      for (const li of el.children) {
        if (li.nodeName !== "LI") continue;
        text(li, { size: 11, prefix: tag === "OL" ? `${n++}.` : "\u2022", indent, after: 3 });
        await images(li, indent + 16);
        for (const sub of li.children) if (/^(UL|OL)$/.test(sub.nodeName)) await block(sub, indent + 18);
      }
      y -= 4;
    } else if (tag === "TABLE") table(el);
    else { text(el, { size: 11, indent }); await images(el, indent); }
  };

  for (const el of body.children) await block(el);
  if (!drawn) throw new Error("No readable content was found in this document.");
  return done(doc, file.name.replace(/\.docx$/i, "") + ".pdf");
}

/* PDF to Word */

const xmlEsc = (s) =>
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// items: pdf.js text items of one page -> [{ text, h, width }]
export function pageLines(items) {
  const its = items
    .filter((it) => typeof it.str === "string")
    .map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: it.height || Math.abs(it.transform[3]) || 10 }));
  its.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of its) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - it.y) <= Math.max(2, it.h * 0.5)) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  return rows.map((r) => {
    r.items.sort((a, b) => a.x - b.x);
    let text = "", end = null;
    for (const it of r.items) {
      if (end !== null && it.x - end > it.h * 0.15 && !text.endsWith(" ") && !it.s.startsWith(" ")) text += " ";
      text += it.s;
      end = it.x + it.w;
    }
    const x0 = r.items[0].x;
    return { text: text.trim(), y: r.y, h: Math.max(...r.items.map((i) => i.h)), width: end - x0 };
  }).filter((l) => l.text);
}

export function linesToParas(lines) {
  if (!lines.length) return [];
  const hs = lines.map((l) => l.h).sort((a, b) => a - b);
  const body = hs[Math.floor(hs.length / 2)];
  const maxWidth = Math.max(...lines.map((l) => l.width));
  const paras = [];
  let prev = null;
  for (const l of lines) {
    const head = l.h >= body * 1.25;
    const join = prev && !prev.head && !head && prev.line.width > maxWidth * 0.75 && prev.line.y - l.y <= prev.line.h * 1.7;
    if (join) prev.text += " " + l.text;
    else paras.push((prev = { text: l.text, head, line: l, sz: Math.min(72, Math.max(16, Math.round(l.h * 2))) }));
    if (join) prev.line = { ...prev.line, y: l.y, width: l.width };
  }
  return paras.map((p) => ({ text: p.text, bold: p.head, sz: p.head ? p.sz : Math.min(28, Math.max(18, Math.round(body * 2))) }));
}

export async function buildDocx(pages) {
  const para = (p) =>
    `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:rPr>${p.bold ? "<w:b/>" : ""}<w:sz w:val="${p.sz}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(p.text)}</w:t></w:r></w:p>`;
  const parts = pages.map((paras) => paras.map(para).join(""));
  const bodyXml = parts.join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  const zip = new JSZip();
  const add = (name, xml) => zip.file(name, xml, { createFolders: false });
  add("[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  add("_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  add("word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

export async function pdfToWord(file, onProgress) {
  const pdf = await openPdf(file);
  const pages = [];
  let chars = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress?.(`Page ${i} of ${pdf.numPages}`);
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const paras = linesToParas(pageLines(tc.items));
    paras.forEach((p) => { chars += p.text.length; });
    pages.push(paras);
    page.cleanup();
  }
  if (!chars) throw new Error("No selectable text was found. This looks like a scanned PDF. Run OCR PDF first, then convert it.");
  return { blob: await buildDocx(pages), name: file.name.replace(/\.pdf$/i, "") + ".docx" };
}

/* ---------- edit ---------- */

export async function rotatePdf(file, angle) {
  const doc = await load(file);
  doc.getPages().forEach((p) => p.setRotation(degrees((p.getRotation().angle + angle) % 360)));
  return done(doc, "rotated.pdf");
}

export async function addPageNumbers(file, pos) {
  const doc = await load(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.getPages().forEach((p, i) => {
    const { width } = p.getSize();
    const s = String(i + 1);
    const w = font.widthOfTextAtSize(s, 11);
    const x = pos === "left" ? 36 : pos === "right" ? width - 36 - w : (width - w) / 2;
    p.drawText(s, { x, y: 24, size: 11, font, color: rgb(0.2, 0.2, 0.25) });
  });
  return done(doc, "numbered.pdf");
}

export async function addWatermark(file, text) {
  const doc = await load(file);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.getPages().forEach((p) => {
    const { width, height } = p.getSize();
    const size = Math.min(width, height) / 8;
    const w = font.widthOfTextAtSize(text, size);
    const k = Math.SQRT1_2;
    p.drawText(text, {
      x: width / 2 - (w / 2) * k + (size / 3) * k,
      y: height / 2 - (w / 2) * k - (size / 3) * k,
      size, font, color: rgb(0.43, 0.16, 0.85), opacity: 0.22, rotate: degrees(45),
    });
  });
  return done(doc, "watermarked.pdf");
}

export async function cropPdf(file, mm) {
  if (!(mm > 0)) throw new Error("Enter a crop margin greater than 0.");
  const m = mm * 2.835;
  const doc = await load(file);
  doc.getPages().forEach((p) => {
    const { x, y, width, height } = p.getMediaBox();
    if (width <= 2 * m || height <= 2 * m) throw new Error("The crop margin is larger than the page.");
    p.setCropBox(x + m, y + m, width - 2 * m, height - 2 * m);
  });
  return done(doc, "cropped.pdf");
}

// items: [{ page, type: "text" | "rect" | "image", x, y, w, h, ... }] with x, y, w, h as fractions of the page
export async function editPdf(file, items) {
  const doc = await load(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  for (const it of items) {
    const p = pages[it.page - 1];
    if (!p) continue;
    const { width: W, height: H } = p.getSize();
    if (it.type === "text") {
      it.text.split("\n").forEach((ln, i) => {
        const t = clean(ln);
        if (!t.trim()) return;
        p.drawText(t, { x: it.x * W, y: H - it.y * H - it.size * (1 + 1.2 * i), size: it.size, font, color: hexToRgb(it.color) });
      });
    } else if (it.type === "rect") {
      const c = hexToRgb(it.color);
      const box = { x: it.x * W, y: H - (it.y + it.h) * H, width: it.w * W, height: it.h * H };
      if (it.style === "outline") p.drawRectangle({ ...box, borderColor: c, borderWidth: 2 });
      else p.drawRectangle({ ...box, color: c, opacity: it.style === "highlight" ? 0.35 : 1 });
    } else if (it.type === "image") {
      const pic = it.mime === "image/png" ? await doc.embedPng(it.url) : await doc.embedJpg(it.url);
      p.drawImage(pic, { x: it.x * W, y: H - (it.y + it.h) * H, width: it.w * W, height: it.h * H });
    }
  }
  return done(doc, "edited.pdf");
}

/* ---------- security ---------- */

export async function protectPdf(file, password) {
  let doc;
  try {
    doc = await PDFDocument.load(await file.arrayBuffer());
  } catch (e) {
    if (/encrypt/i.test(`${e.name} ${e.message}`)) throw new Error("This PDF is already password protected. Unlock it first.");
    throw e;
  }
  await doc.encrypt({
    userPassword: password,
    ownerPassword: password,
    permissions: {
      printing: "highResolution", modifying: true, copying: true, annotating: true,
      fillingForms: true, contentAccessibility: true, documentAssembly: true,
    },
  });
  return done(doc, "protected.pdf");
}

export async function unlockPdf(file, password) {
  const buf = await file.arrayBuffer();
  const pdfjs = await getPdfjs();
  try {
    const test = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), password }).promise;
    await test.destroy();
  } catch (e) {
    if (e?.name === "PasswordException") throw new Error(password ? "The password is incorrect." : "This PDF needs a password to open.");
    throw e;
  }
  const doc = await PDFDocument.load(buf, { password: password || "" });
  return done(doc, "unlocked.pdf");
}

export async function signPdf(file, dataUrl, pos) {
  const doc = await load(file);
  const img = await doc.embedPng(dataUrl);
  const page = doc.getPages().at(-1);
  const { width } = page.getSize();
  const w = 170, h = (img.height / img.width) * w;
  const x = pos === "left" ? 40 : pos === "right" ? width - 40 - w : (width - w) / 2;
  page.drawImage(img, { x, y: 50, width: w, height: h });
  return done(doc, "signed.pdf");
}
