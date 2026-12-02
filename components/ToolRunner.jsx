"use client";
import { useRef, useState } from "react";
import {
  mergePdfs, splitPdf, removePages, extractPages, rotatePdf, addPageNumbers, addWatermark, imagesToPdf,
  pdfToJpg, cropPdf, signPdf, compressPdf, repairPdf, ocrPdf, wordToPdf, pdfToWord, editPdf, protectPdf, unlockPdf,
} from "@/lib/pdf";
import PdfEditor from "./PdfEditor";

const DEFAULTS = { ranges: "", rotate: "90", position: "center", text: "CONFIDENTIAL", crop: "10", sign: "right", level: "medium", password: "" };

export default function ToolRunner({ tool }) {
  const [files, setFiles] = useState([]);
  const [opt, setOpt] = useState(DEFAULTS[tool.opt] ?? "");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [editItems, setEditItems] = useState([]);
  const input = useRef(null);
  const pad = useRef(null);
  const [signed, setSigned] = useState(false);
  const min = tool.slug === "merge-pdf" ? 2 : 1;
  const kind = tool.kind || "PDF";
  const ok =
    files.length >= min &&
    (!tool.req || opt.trim()) &&
    (tool.opt !== "sign" || signed) &&
    (tool.opt !== "edit" || editItems.length > 0);

  const actions = {
    "merge-pdf": () => mergePdfs(files),
    "split-pdf": () => splitPdf(files[0], opt),
    "remove-pages": () => removePages(files[0], opt),
    "extract-pages": () => extractPages(files[0], opt),
    "compress-pdf": (p) => compressPdf(files[0], opt, p),
    "repair-pdf": (p) => repairPdf(files[0], p),
    "ocr-pdf": (p) => ocrPdf(files[0], p),
    "rotate-pdf": () => rotatePdf(files[0], Number(opt)),
    "add-page-numbers": () => addPageNumbers(files[0], opt),
    "add-watermark": () => addWatermark(files[0], opt.trim()),
    "jpg-to-pdf": () => imagesToPdf(files),
    "word-to-pdf": (p) => wordToPdf(files[0], p),
    "pdf-to-word": (p) => pdfToWord(files[0], p),
    "pdf-to-jpg": () => pdfToJpg(files[0]),
    "crop-pdf": () => cropPdf(files[0], Number(opt)),
    "edit-pdf": () => editPdf(files[0], editItems),
    "protect-pdf": () => protectPdf(files[0], opt),
    "unlock-pdf": () => unlockPdf(files[0], opt),
    "sign-pdf": () => signPdf(files[0], pad.current.toDataURL("image/png"), opt),
  };

  const add = (list) => {
    const next = Array.from(list);
    setResult(null);
    setError("");
    setEditItems([]);
    setFiles(tool.multiple ? [...files, ...next] : next.slice(0, 1));
  };
  const remove = (i) => { setFiles(files.filter((_, k) => k !== i)); setSigned(false); setEditItems([]); };
  const move = (i, d) => {
    const c = [...files];
    const j = i + d;
    if (j < 0 || j >= c.length) return;
    [c[i], c[j]] = [c[j], c[i]];
    setFiles(c);
  };
  const reset = () => { setFiles([]); setResult(null); setError(""); setEditItems([]); };

  const run = async () => {
    setBusy(true);
    setError("");
    setProgress("");
    try {
      const out = await actions[tool.slug](setProgress);
      setResult({ url: URL.createObjectURL(out.blob), name: out.name, note: out.note });
    } catch (e) {
      setError(e.message || "This file could not be processed. Check that it is valid and not password protected.");
    }
    setProgress("");
    setBusy(false);
  };

  if (result) {
    return (
      <div className="center done">
        <h2>Your file is ready</h2>
        {result.note && <p className="hint">{result.note}</p>}
        <a className="big" href={result.url} download={result.name}>Download {result.name}</a>
        <button className="link" onClick={reset}>Process another file</button>
      </div>
    );
  }

  return (
    <div className="center"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      {files.length === 0 ? (
        <>
          <button className="big" onClick={() => input.current.click()}>
            Select {kind} {tool.multiple ? "files" : "file"}
          </button>
          <p className="hint">or drop {tool.multiple ? "files" : "a file"} here</p>
        </>
      ) : (
        <div className="panel">
          <ul className="files">
            {files.map((f, i) => (
              <li key={f.name + i}>
                <span className="fname">{f.name}</span>
                <span className="acts">
                  {tool.multiple && files.length > 1 && (
                    <>
                      <button onClick={() => move(i, -1)}>Up</button>
                      <button onClick={() => move(i, 1)}>Down</button>
                    </>
                  )}
                  <button onClick={() => remove(i)}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
          {tool.multiple && <button className="link" onClick={() => input.current.click()}>Add more files</button>}

          {tool.opt === "ranges" && (
            <label className="opt">Pages{tool.req ? "" : " (optional)"}
              <input value={opt} onChange={(e) => setOpt(e.target.value)}
                placeholder={tool.req ? "Example: 1-3, 5, 8-10" : "Example: 1-3, 5. Leave empty for one file per page."} />
            </label>
          )}
          {tool.opt === "level" && (
            <label className="opt">Compression level
              <select value={opt} onChange={(e) => setOpt(e.target.value)}>
                <option value="low">Less compression, best quality</option>
                <option value="medium">Recommended</option>
                <option value="high">Extreme compression, lower quality</option>
              </select>
            </label>
          )}
          {tool.opt === "rotate" && (
            <label className="opt">Rotate by
              <select value={opt} onChange={(e) => setOpt(e.target.value)}>
                <option value="90">90 degrees clockwise</option>
                <option value="180">180 degrees</option>
                <option value="270">90 degrees counterclockwise</option>
              </select>
            </label>
          )}
          {(tool.opt === "position" || tool.opt === "sign") && (
            <label className="opt">Position
              <select value={opt} onChange={(e) => setOpt(e.target.value)}>
                <option value="left">Bottom left</option>
                <option value="center">Bottom center</option>
                <option value="right">Bottom right</option>
              </select>
            </label>
          )}
          {tool.opt === "text" && (
            <label className="opt">Watermark text
              <input value={opt} onChange={(e) => setOpt(e.target.value)} placeholder="Use plain letters and numbers" />
            </label>
          )}
          {tool.opt === "password" && (
            <label className="opt">
              {tool.slug === "protect-pdf" ? "Password (you will need it to open the file)" : "Password (leave empty if the file has none)"}
              <input type={tool.slug === "protect-pdf" ? "text" : "password"} autoComplete="off"
                value={opt} onChange={(e) => setOpt(e.target.value)} />
            </label>
          )}
          {tool.opt === "crop" && (
            <label className="opt">Crop margin in millimetres, from every side
              <input type="number" min="1" value={opt} onChange={(e) => setOpt(e.target.value)} />
            </label>
          )}
          {tool.opt === "edit" && (
            <PdfEditor key={files[0].name + files[0].size} file={files[0]} items={editItems} setItems={setEditItems} />
          )}
          {tool.opt === "sign" && (
            <div className="opt">Draw your signature below
              <SignPad canvasRef={pad} onDraw={() => setSigned(true)} />
              <button className="link" onClick={() => { const c = pad.current; c.getContext("2d").clearRect(0, 0, c.width, c.height); setSigned(false); }}>Clear signature</button>
            </div>
          )}
          {tool.note && <p className="hint">{tool.note}</p>}
          {error && <p className="err">{error}</p>}
          {files.length < min && <p className="hint">Add at least {min} files to continue.</p>}
          <button className="big" disabled={busy || !ok} onClick={run}>
            {busy ? progress || "Working..." : tool.cta || tool.name}
          </button>
        </div>
      )}
      <input ref={input} type="file" hidden accept={tool.accept} multiple={tool.multiple}
        onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <p className="private">Your files are processed in your browser and never uploaded.</p>
    </div>
  );
}

function SignPad({ canvasRef, onDraw }) {
  const drawing = useRef(false);
  const pt = (e) => {
    const c = e.currentTarget, r = c.getBoundingClientRect();
    return [(e.clientX - r.left) * (c.width / r.width), (e.clientY - r.top) * (c.height / r.height)];
  };
  const down = (e) => {
    const ctx = e.currentTarget.getContext("2d");
    drawing.current = true;
    ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.strokeStyle = "#1b1233";
    ctx.beginPath(); ctx.moveTo(...pt(e));
    e.currentTarget.setPointerCapture(e.pointerId);
    onDraw();
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext("2d");
    ctx.lineTo(...pt(e)); ctx.stroke();
  };
  return <canvas ref={canvasRef} className="pad" width={560} height={180}
    onPointerDown={down} onPointerMove={move} onPointerUp={() => { drawing.current = false; }} />;
}
