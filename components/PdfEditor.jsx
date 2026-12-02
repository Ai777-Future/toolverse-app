"use client";
import { useEffect, useRef, useState } from "react";
import { openPdf, renderPage } from "@/lib/pdf";

let uid = 1;
const clamp = (v) => Math.min(1, Math.max(0, v));
const pct = (v) => `${v * 100}%`;
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const btn = (on) => ({
  border: `1px solid ${on ? "#7c3aed" : "rgba(127,127,127,.45)"}`,
  borderRadius: 8, padding: "6px 12px", background: on ? "rgba(124,58,237,.12)" : "transparent",
  color: "inherit", cursor: "pointer", font: "inherit",
});
const row = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "8px 0" };

export default function PdfEditor({ file, items, setItems }) {
  const [doc, setDoc] = useState(null);
  const [page, setPage] = useState(1);
  const [img, setImg] = useState(null);
  const [mode, setMode] = useState("select");
  const [sel, setSel] = useState(null);
  const [color, setColor] = useState("#d62828");
  const [rectStyle, setRectStyle] = useState("fill");
  const [draft, setDraft] = useState(null);
  const [dispW, setDispW] = useState(600);
  const [err, setErr] = useState("");
  const wrap = useRef(null);
  const drag = useRef(null);
  const imgInput = useRef(null);

  useEffect(() => {
    let on = true;
    openPdf(file).then((d) => on && setDoc(d)).catch(() => on && setErr("This PDF could not be opened for editing."));
    return () => { on = false; };
  }, [file]);

  useEffect(() => {
    if (!doc) return;
    let on = true;
    renderPage(doc, page, 1.5).then((r) => on && setImg(r));
    return () => { on = false; };
  }, [doc, page]);

  useEffect(() => {
    const el = wrap.current;
    const ro = new ResizeObserver(() => setDispW(el.clientWidth));
    ro.observe(el);
    setDispW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const update = (id, patch) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const pos = (e) => {
    const r = wrap.current.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  };
  const goto = (n) => { setPage(n); setSel(null); setImg(null); };

  const down = (e) => {
    if (!img) return;
    const [x, y] = pos(e);
    if (mode === "text") {
      const it = { id: uid++, page, type: "text", x, y, text: "Text", size: 18, color };
      setItems((l) => [...l, it]);
      setSel(it.id);
      setMode("select");
    } else if (mode === "rect") {
      drag.current = { kind: "draw", x, y };
      setDraft({ x, y, w: 0, h: 0 });
      e.currentTarget.setPointerCapture(e.pointerId);
    } else setSel(null);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = pos(e);
    if (d.kind === "draw") setDraft({ x: Math.min(x, d.x), y: Math.min(y, d.y), w: Math.abs(x - d.x), h: Math.abs(y - d.y) });
    else if (d.kind === "move") update(d.id, { x: clamp(x - d.ox), y: clamp(y - d.oy) });
    else if (d.kind === "resize") {
      const w = Math.max(0.03, x - d.it.x);
      if (d.it.type === "image") update(d.id, { w, h: w * d.it.ratio * (img.pw / img.ph) });
      else update(d.id, { w, h: Math.max(0.02, y - d.it.y) });
    }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === "draw" && draft && draft.w > 0.01 && draft.h > 0.01) {
      const it = { id: uid++, page, type: "rect", style: rectStyle, color, ...draft };
      setItems((l) => [...l, it]);
      setSel(it.id);
      setMode("select");
    }
    setDraft(null);
  };

  const addImage = (f) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const im = new Image();
      im.onload = () => {
        const ratio = im.naturalHeight / im.naturalWidth;
        const w = 0.3;
        const it = {
          id: uid++, page, type: "image", x: 0.35, y: 0.35, w, ratio,
          h: w * ratio * ((img?.pw || 1) / (img?.ph || 1.4)), url: r.result, mime: f.type,
        };
        setItems((l) => [...l, it]);
        setSel(it.id);
        setMode("select");
      };
      im.src = r.result;
    };
    r.readAsDataURL(f);
  };

  const pageItems = items.filter((i) => i.page === page);
  const cur = items.find((i) => i.id === sel && i.page === page);
  const s = img ? dispW / img.pw : 1;
  const hint = { text: "Click on the page to place text.", rect: "Drag on the page to draw a shape." }[mode];

  if (err) return <p className="err">{err}</p>;

  return (
    <div>
      <div style={row}>
        <button style={btn(mode === "select")} onClick={() => setMode("select")}>Select</button>
        <button style={btn(mode === "text")} onClick={() => setMode("text")}>Add text</button>
        <button style={btn(mode === "rect")} onClick={() => setMode("rect")}>Add shape</button>
        <button style={btn(false)} onClick={() => imgInput.current.click()}>Add image</button>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Color
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
        <select value={rectStyle} onChange={(e) => setRectStyle(e.target.value)} style={{ padding: "6px 8px" }}>
          <option value="fill">Solid shape (also hides content)</option>
          <option value="highlight">Highlight</option>
          <option value="outline">Outline</option>
        </select>
        <input ref={imgInput} type="file" hidden accept="image/png,image/jpeg"
          onChange={(e) => { addImage(e.target.files[0]); e.target.value = ""; }} />
      </div>
      {hint && <p className="hint">{hint}</p>}

      <div ref={wrap}
        style={{
          position: "relative", width: "100%", maxWidth: 720, margin: "12px auto", lineHeight: 0, userSelect: "none",
          touchAction: mode === "select" ? "pan-y" : "none", cursor: mode === "select" ? "default" : "crosshair",
          border: "1px solid rgba(127,127,127,.35)", minHeight: 120,
        }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        {img ? <img src={img.url} alt="" draggable={false} style={{ width: "100%", display: "block" }} />
          : <div style={{ padding: 40, lineHeight: 1.4 }}>Loading page...</div>}
        {img && pageItems.map((it) => {
          const on = it.id === sel;
          const base = {
            position: "absolute", left: pct(it.x), top: pct(it.y), cursor: mode === "select" ? "move" : "crosshair",
            outline: on ? "2px solid #7c3aed" : "1px dashed rgba(124,58,237,.35)", touchAction: "none",
          };
          const start = (e) => {
            if (mode !== "select") return;
            e.stopPropagation();
            const [x, y] = pos(e);
            drag.current = { kind: "move", id: it.id, ox: x - it.x, oy: y - it.y };
            setSel(it.id);
            e.currentTarget.setPointerCapture(e.pointerId);
          };
          const handle = on && it.type !== "text" && (
            <div style={{ position: "absolute", right: -7, bottom: -7, width: 14, height: 14, background: "#7c3aed", cursor: "nwse-resize", borderRadius: 3 }}
              onPointerDown={(e) => {
                e.stopPropagation();
                drag.current = { kind: "resize", id: it.id, it };
                e.currentTarget.setPointerCapture(e.pointerId);
              }} />
          );
          if (it.type === "text") {
            return (
              <div key={it.id} onPointerDown={start}
                style={{ ...base, fontSize: it.size * s, lineHeight: 1.2, color: it.color, whiteSpace: "pre", fontFamily: "Helvetica, Arial, sans-serif" }}>
                {it.text}
              </div>
            );
          }
          if (it.type === "rect") {
            const st = it.style === "outline"
              ? { border: `${2 * s}px solid ${it.color}` }
              : { background: it.style === "highlight" ? rgba(it.color, 0.35) : it.color };
            return <div key={it.id} onPointerDown={start} style={{ ...base, width: pct(it.w), height: pct(it.h), ...st }}>{handle}</div>;
          }
          return (
            <div key={it.id} onPointerDown={start} style={{ ...base, width: pct(it.w), height: pct(it.h) }}>
              <img src={it.url} alt="" draggable={false} style={{ width: "100%", height: "100%", display: "block", pointerEvents: "none" }} />
              {handle}
            </div>
          );
        })}
        {draft && (
          <div style={{ position: "absolute", left: pct(draft.x), top: pct(draft.y), width: pct(draft.w), height: pct(draft.h), border: `1px dashed ${color}` }} />
        )}
      </div>

      {doc && doc.numPages > 1 && (
        <div style={{ ...row, justifyContent: "center" }}>
          <button style={btn(false)} disabled={page <= 1} onClick={() => goto(page - 1)}>Previous</button>
          <span>Page {page} of {doc.numPages}</span>
          <button style={btn(false)} disabled={page >= doc.numPages} onClick={() => goto(page + 1)}>Next</button>
        </div>
      )}

      {cur && (
        <div style={row}>
          {cur.type === "text" && (
            <>
              <textarea rows={2} value={cur.text} onChange={(e) => update(cur.id, { text: e.target.value })}
                style={{ flex: "1 1 220px", padding: 6, font: "inherit" }} />
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Size
                <input type="number" min="6" max="120" value={cur.size} style={{ width: 70 }}
                  onChange={(e) => update(cur.id, { size: Math.min(120, Math.max(6, Number(e.target.value) || 6)) })} />
              </label>
            </>
          )}
          {cur.type !== "image" && (
            <input type="color" value={cur.color} onChange={(e) => update(cur.id, { color: e.target.value })} />
          )}
          {cur.type === "rect" && (
            <select value={cur.style} onChange={(e) => update(cur.id, { style: e.target.value })} style={{ padding: "6px 8px" }}>
              <option value="fill">Solid shape</option>
              <option value="highlight">Highlight</option>
              <option value="outline">Outline</option>
            </select>
          )}
          <button style={btn(false)} onClick={() => { setItems((l) => l.filter((i) => i.id !== cur.id)); setSel(null); }}>Delete</button>
        </div>
      )}
      {items.length === 0 && <p className="hint">Add text, a shape or an image, then press Save PDF.</p>}
    </div>
  );
}
