import { useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, FileSpreadsheet, FileText, Files,
  FileImage, Image as ImageIcon, ImagePlus, Languages, LockKeyhole, Menu, Search,
  ShieldCheck, Sparkles, UploadCloud, X, Download, LoaderCircle, Zap, RefreshCw,
  Scissors, Combine, ScanText, FileOutput, Minimize2, Maximize2, WandSparkles,
  Home, CircleHelp
} from "lucide-react";
import { processTool } from "./processors.js";

const tools = [
  { id: "pdf-to-excel", name: "PDF to Excel", subtitle: "Turn PDF tables into editable spreadsheets.", category: "PDF tools", icon: FileSpreadsheet, color: "violet", formats: "PDF → XLSX", accept: ".pdf", badge: "Popular" },
  { id: "image-to-excel", name: "Image to Excel", subtitle: "Extract rows and columns from table photos.", category: "OCR & text", icon: FileSpreadsheet, color: "green", formats: "JPG · PNG → XLSX", accept: "image/*", badge: "Popular" },
  { id: "image-to-text", name: "Image to Text", subtitle: "Copy text from photos and scanned images.", category: "OCR & text", icon: ScanText, color: "blue", formats: "JPG · PNG → TXT", accept: "image/*" },
  { id: "pdf-to-text", name: "PDF to Text", subtitle: "Extract selectable text or OCR scanned pages.", category: "OCR & text", icon: FileText, color: "blue", formats: "PDF → TXT", accept: ".pdf" },
  { id: "pdf-to-image", name: "PDF to Image", subtitle: "Convert every PDF page into a PNG image.", category: "PDF tools", icon: FileImage, color: "orange", formats: "PDF → PNG", accept: ".pdf" },
  { id: "image-to-pdf", name: "Image to PDF", subtitle: "Create a PDF document from an image.", category: "PDF tools", icon: FileOutput, color: "rose", formats: "JPG · PNG → PDF", accept: "image/*" },
  { id: "image-upscaler", name: "Image Upscaler", subtitle: "Enlarge images smoothly to 2× or 4×.", category: "Image tools", icon: Maximize2, color: "purple", formats: "JPG · PNG → PNG", accept: "image/*", badge: "2× / 4×" },
  { id: "image-compressor", name: "Image Compressor", subtitle: "Reduce image file size before sharing.", category: "Image tools", icon: Minimize2, color: "teal", formats: "JPG · PNG → JPG / PNG", accept: "image/*" },
  { id: "image-converter", name: "Image Converter", subtitle: "Convert images to PNG, JPG or WebP.", category: "Image tools", icon: RefreshCw, color: "amber", formats: "JPG · PNG · WebP", accept: "image/*" },
  { id: "pdf-merge", name: "Merge PDF", subtitle: "Combine multiple PDF files into one.", category: "PDF tools", icon: Combine, color: "indigo", formats: "PDF + PDF → PDF", accept: ".pdf", multiple: true },
  { id: "pdf-split", name: "Split PDF", subtitle: "Separate every page into its own PDF.", category: "PDF tools", icon: Scissors, color: "pink", formats: "PDF → ZIP of PDFs", accept: ".pdf" }
];

const categories = [
  { name: "All tools", icon: Sparkles },
  { name: "PDF tools", icon: Files },
  { name: "Image tools", icon: ImageIcon },
  { name: "OCR & text", icon: ScanText }
];

const infoByTool = {
  "pdf-to-excel": { title: "Convert PDF to Excel", detail: "Extract tables from searchable PDFs. Scanned pages are automatically sent through OCR.", note: "Text and table positions are reconstructed where possible; complex layouts may need a quick tidy-up in Excel." },
  "image-to-excel": { title: "Convert Image to Excel", detail: "Extract table-like rows from a photograph or screenshot and export them as an Excel workbook.", note: "The image is automatically enlarged and contrast-enhanced before OCR. Table grid lines are detected to keep every value in its correct column. English OCR is selected by default for product codes and prices." },
  "image-to-text": { title: "Extract Text from Image", detail: "Recognize printed text in photos and screenshots using English or Urdu OCR.", note: "QGE TOOLS automatically enlarges, sharpens and improves contrast before OCR. Very blurred, handwritten or missing characters may still be uncertain." },
  "pdf-to-text": { title: "Extract Text from PDF", detail: "Read selectable text directly and automatically OCR scanned PDF pages.", note: "OCR language data is downloaded on first use; document processing happens in your browser." },
  "pdf-to-image": { title: "Convert PDF to Images", detail: "Render every page as a high-resolution PNG and package the results into one ZIP file.", note: "Large documents may use significant browser memory." },
  "image-to-pdf": { title: "Convert Image to PDF", detail: "Place a JPG, PNG or other browser-supported image on a PDF page.", note: "The PDF page matches the image dimensions." },
  "image-upscaler": { title: "Upscale Image", detail: "Enlarge an image to 2× or 4× using high-quality browser resampling.", note: "This is a free resize-based upscaler, not a generative AI model. It cannot recreate details missing from the original." },
  "image-compressor": { title: "Compress Image", detail: "Adjust output quality to reduce file size while keeping the image dimensions.", note: "JPEG compression may not preserve transparency. Choose PNG when transparency matters." },
  "image-converter": { title: "Convert Image Format", detail: "Save an image as PNG, JPG or WebP.", note: "JPG does not support transparent backgrounds." },
  "pdf-merge": { title: "Merge PDF Files", detail: "Combine two or more PDF documents into one file in the selected order.", note: "Password-protected PDFs are not supported in this first release." },
  "pdf-split": { title: "Split PDF Pages", detail: "Create a separate PDF for each page and download all pages as a ZIP file.", note: "Very large PDFs may take a little longer to process." }
};

function Brand({ compact = false }) {
  return (
    <div className="brand">
      <div className="brand-mark"><span>Q</span><i /></div>
      {!compact && <div className="brand-copy"><strong>QGE <em>TOOLS</em></strong><small>EVERY FILE. ONE PLACE.</small></div>}
    </div>
  );
}

function ToolCard({ tool, onClick }) {
  const Icon = tool.icon;
  return (
    <button className="tool-card" onClick={onClick}>
      <div className="tool-card-top">
        <span className={"tool-icon " + tool.color}><Icon size={21} strokeWidth={1.9} /></span>
        {tool.badge && <span className="tool-badge">{tool.badge}</span>}
        <ArrowRight className="card-arrow" size={17} />
      </div>
      <div className="tool-card-title">{tool.name}</div>
      <p>{tool.subtitle}</p>
      <div className="tool-card-bottom"><span>{tool.category}</span><b>{tool.formats}</b></div>
    </button>
  );
}

function ToolWorkspace({ tool, onBack }) {
  const meta = infoByTool[tool.id];
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [results, setResults] = useState([]);
  const [error, setError] = useState("");
  const [language, setLanguage] = useState(tool.id === "image-to-excel" || tool.id === "pdf-to-excel" ? "eng" : "eng+urd");
  const [extractMode, setExtractMode] = useState("table");
  const [scale, setScale] = useState("2");
  const [quality, setQuality] = useState("0.72");
  const [format, setFormat] = useState(tool.id === "image-converter" ? "image/webp" : "image/jpeg");
  const inputRef = useRef(null);
  const multi = Boolean(tool.multiple);
  const accepted = tool.accept;

  const clearFiles = () => {
    setFiles([]);
    setResults([]);
    setError("");
    setProgress(0);
    setStatus("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const receiveFiles = (incoming) => {
    const list = Array.from(incoming || []).filter(Boolean);
    if (!list.length) return;
    setFiles(multi ? [...files, ...list] : [list[0]]);
    setResults([]);
    setError("");
  };

  const run = async () => {
    if (!files.length) return;
    setBusy(true);
    setError("");
    setResults([]);
    setProgress(0);
    setStatus("Preparing your files");
    try {
      const output = await processTool(tool.id, files, { language, scale, quality, format, mode: extractMode }, (value, message) => {
        if (typeof value === "number") setProgress(Math.max(0, Math.min(100, Math.round(value * 100))));
        if (message) setStatus(message);
      });
      setResults(output.map((item) => ({ ...item, url: URL.createObjectURL(item.blob) })));
      setProgress(100);
      setStatus("Your files are ready");
    } catch (exception) {
      setError(exception?.message || "Something went wrong. Please try another file.");
      setStatus("");
    } finally {
      setBusy(false);
    }
  };

  const removeFile = (index) => setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));

  return (
    <section className="workspace">
      <div className="crumbs">
        <button onClick={onBack}><ArrowLeft size={16} /> All tools</button>
        <span>/</span><span>{tool.name}</span>
      </div>
      <div className="workspace-heading">
        <div>
          <div className={"tool-icon large " + tool.color}><tool.icon size={25} /></div>
          <h1>{meta.title}</h1>
          <p>{meta.detail}</p>
        </div>
        <div className="private-chip"><LockKeyhole size={14} /> Files stay on your device</div>
      </div>

      <div className="work-panel">
        <div
          className={"drop-zone " + (dragging ? "dragging" : "") + (files.length ? " has-files" : "")}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); receiveFiles(event.dataTransfer.files); }}
        >
          <input ref={inputRef} type="file" accept={accepted} multiple={multi} hidden onChange={(event) => receiveFiles(event.target.files)} />
          {files.length === 0 ? (
            <>
              <div className="upload-visual"><UploadCloud size={30} strokeWidth={1.7} /></div>
              <h2>Drop your {multi ? "files" : "file"} here</h2>
              <p>or browse from your device</p>
              <button className="primary-button browse-button" onClick={() => inputRef.current?.click()}>Choose {multi ? "files" : "file"} <ArrowRight size={16} /></button>
              <span className="file-hint">Supported: {accepted === "image/*" ? "JPG, PNG, WebP and more" : accepted.replaceAll(".", "").replaceAll(",", ", ").toUpperCase()} · Processed locally</span>
            </>
          ) : (
            <div className="selected-files">
              <div className="selected-head"><div><Check size={17} /> {files.length} {files.length === 1 ? "file selected" : "files selected"}</div><button onClick={clearFiles}>Clear all</button></div>
              {files.map((file, index) => (
                <div className="file-row" key={file.name + file.size + index}>
                  <div className="file-type-icon">{file.type.includes("image") ? <ImageIcon size={18} /> : <FileText size={18} />}</div>
                  <div className="file-name"><strong>{file.name}</strong><small>{(file.size / 1024 / 1024).toFixed(2)} MB</small></div>
                  <button className="remove-file" onClick={() => removeFile(index)} aria-label="Remove file"><X size={16} /></button>
                </div>
              ))}
              <button className="secondary-add" onClick={() => inputRef.current?.click()}><UploadCloud size={15} /> Add {multi ? "more files" : "another file"}</button>
            </div>
          )}
        </div>

        <div className="options-row">
          {(tool.id.includes("excel") || tool.id.includes("text")) && (
            <label className="option-control"><span><Languages size={15} /> OCR language</span><select value={language} onChange={(event) => setLanguage(event.target.value)}><option value="eng">English (best for tables)</option><option value="eng+urd">English + Urdu</option><option value="urd">Urdu</option></select></label>
          )}
          {tool.id === "image-to-excel" && (
            <label className="option-control"><span>Extract</span><select value={extractMode} onChange={(event) => setExtractMode(event.target.value)}><option value="table">Only Table</option><option value="all">Extract All Data</option></select></label>
          )}
          {tool.id === "image-upscaler" && (
            <label className="option-control"><span><Maximize2 size={15} /> Upscale size</span><select value={scale} onChange={(event) => setScale(event.target.value)}><option value="2">2× larger</option><option value="4">4× larger</option></select></label>
          )}
          {tool.id === "image-compressor" && (
            <>
              <label className="option-control"><span><Minimize2 size={15} /> Output quality</span><select value={quality} onChange={(event) => setQuality(event.target.value)}><option value="0.9">High · 90%</option><option value="0.72">Balanced · 72%</option><option value="0.5">Smaller · 50%</option><option value="0.3">Smallest · 30%</option></select></label>
              <label className="option-control"><span>Format</span><select value={format} onChange={(event) => setFormat(event.target.value)}><option value="image/jpeg">JPG</option><option value="image/png">PNG</option></select></label>
            </>
          )}
          {tool.id === "image-converter" && (
            <label className="option-control"><span><RefreshCw size={15} /> Convert to</span><select value={format} onChange={(event) => setFormat(event.target.value)}><option value="image/webp">WebP</option><option value="image/jpeg">JPG</option><option value="image/png">PNG</option></select></label>
          )}
          {!tool.id.includes("excel") && !tool.id.includes("text") && tool.id !== "image-upscaler" && tool.id !== "image-compressor" && tool.id !== "image-converter" && (
            <div className="privacy-note"><ShieldCheck size={16} /> No account. No server upload.</div>
          )}
        </div>

        {busy && (
          <div className="progress-wrap">
            <div className="progress-label"><span><LoaderCircle className="spin" size={15} /> {status || "Processing"}</span><b>{progress}%</b></div>
            <div className="progress-track"><div style={{ width: progress + "%" }} /></div>
          </div>
        )}
        {error && <div className="error-box"><CircleHelp size={17} /> {error}</div>}
        {results.length > 0 && (
          <div className="result-box">
            <div className="result-title"><span className="success-check"><Check size={16} /></span><div><strong>Conversion complete</strong><small>Your download is ready.</small></div></div>
            {results.map((result) => (
              <a className="download-row" href={result.url} download={result.name} key={result.name}><div><FileText size={18} /><span>{result.name}</span></div><span className="download-action">Download <Download size={15} /></span></a>
            ))}
          </div>
        )}
        <button className="primary-button process-button" disabled={!files.length || busy} onClick={run}>
          {busy ? <><LoaderCircle className="spin" size={17} /> Processing...</> : <><Sparkles size={17} /> {results.length ? "Process again" : "Convert now"} <ArrowRight size={16} /></>}
        </button>
        <p className="panel-foot"><LockKeyhole size={13} /> Your files are processed in this browser and are not uploaded to QGE TOOLS.</p>
      </div>
      <div className="note-card"><Sparkles size={17} /><p><strong>Helpful tip</strong>{meta.note}</p></div>
    </section>
  );
}

export default function App() {
  const [selectedTool, setSelectedTool] = useState(null);
  const [category, setCategory] = useState("All tools");
  const [search, setSearch] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);

  const visibleTools = useMemo(() => tools.filter((tool) => {
    const matchesCategory = category === "All tools" || tool.category === category;
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || (tool.name + " " + tool.subtitle + " " + tool.category).toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  }), [category, search]);

  const goHome = () => {
    setSelectedTool(null);
    setSearch("");
    setCategory("All tools");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <button className="brand-button" onClick={goHome} aria-label="QGE TOOLS home"><Brand /></button>
          <nav className="top-links"><button onClick={goHome}>Home</button><a href="#tools">All tools</a><a href="#how-it-works">How it works</a></nav>
          <div className="topbar-right"><span className="free-pill"><Zap size={13} fill="currentColor" /> 100% FREE TO USE</span><button className="mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Open menu"><Menu size={21} /></button></div>
        </div>
        {mobileMenu && <div className="mobile-menu"><button onClick={goHome}>Home</button><a href="#tools" onClick={() => setMobileMenu(false)}>All tools</a><a href="#how-it-works" onClick={() => setMobileMenu(false)}>How it works</a></div>}
      </header>

      <main>
        {selectedTool ? (
          <ToolWorkspace key={selectedTool.id} tool={selectedTool} onBack={() => setSelectedTool(null)} />
        ) : (
          <>
            <section className="hero">
              <div className="hero-glow glow-one" /><div className="hero-glow glow-two" />
              <div className="hero-content">
                <div className="eyebrow"><span className="eyebrow-dot" /> YOUR EVERYDAY FILE TOOLKIT</div>
                <h1>Every file task.<br /><span>Made simple.</span></h1>
                <p>Convert, extract, compress and enhance your files — with free tools that work right in your browser.</p>
                <div className="hero-search"><Search size={19} /><input value={search} onChange={(event) => { setSearch(event.target.value); setCategory("All tools"); }} placeholder="What do you want to do today?" /><kbd>⌕</kbd></div>
                <div className="hero-trust"><span><Check size={14} /> Free forever</span><span><Check size={14} /> No sign-up</span><span><Check size={14} /> Files stay on your device</span></div>
              </div>
              <div className="hero-art" aria-hidden="true">
                <div className="orbit orbit-one" /><div className="orbit orbit-two" />
                <div className="floating-file file-a"><FileSpreadsheet size={26} /><b>XLSX</b></div>
                <div className="floating-file file-b"><FileText size={27} /><b>PDF</b></div>
                <div className="floating-file file-c"><ImageIcon size={25} /><b>IMAGE</b></div>
                <div className="hero-stack"><div className="stack-paper paper-back" /><div className="stack-paper paper-mid" /><div className="stack-paper paper-front"><div className="paper-top"><span>QGE</span><i>TOOLS</i></div><div className="paper-lines"><b /><b /><b /><b /></div><div className="paper-grid"><i /><i /><i /><i /><i /><i /></div><div className="paper-stamp"><Sparkles size={15} /></div></div></div>
                <div className="hero-orb" />
              </div>
            </section>

            <section className="tool-section" id="tools">
              <div className="section-heading"><div><div className="eyebrow muted">TOOLS LIBRARY</div><h2>What can we help you with?</h2><p>Choose a tool and get things done in seconds.</p></div><span className="tool-count">{tools.length} useful tools</span></div>
              <div className="tool-layout">
                <aside className="category-sidebar">
                  <span className="sidebar-label">CATEGORIES</span>
                  {categories.map((item) => {
                    const Icon = item.icon;
                    return <button key={item.name} className={category === item.name ? "category-button active" : "category-button"} onClick={() => setCategory(item.name)}><Icon size={17} /><span>{item.name}</span><ArrowRight size={14} /></button>;
                  })}
                  <div className="sidebar-promo"><div className="promo-icon"><ShieldCheck size={20} /></div><b>Your files. Your device.</b><p>Tools run locally in your browser, keeping your documents private.</p></div>
                </aside>
                <div className="tools-grid-wrap">
                  <div className="grid-toolbar"><span>{category === "All tools" ? "All tools" : category}</span><span>{visibleTools.length} results</span></div>
                  {visibleTools.length ? <div className="tools-grid">{visibleTools.map((tool) => <ToolCard key={tool.id} tool={tool} onClick={() => { setSelectedTool(tool); window.scrollTo({ top: 0, behavior: "smooth" }); }} />)}</div> : <div className="empty-state"><Search size={28} /><strong>No tools found</strong><p>Try a different search or category.</p><button onClick={() => { setSearch(""); setCategory("All tools"); }}>Show all tools</button></div>}
                </div>
              </div>
            </section>

            <section className="how-section" id="how-it-works">
              <div className="how-heading"><div className="eyebrow muted">SIMPLE BY DESIGN</div><h2>Three steps. That's it.</h2><p>No account, no complicated setup, no waiting around.</p></div>
              <div className="steps-grid">
                <div className="step-card"><div className="step-number">01</div><div className="step-icon"><UploadCloud size={23} /></div><h3>Choose your file</h3><p>Upload a document or image from your device.</p></div>
                <div className="step-card"><div className="step-number">02</div><div className="step-icon"><WandSparkles size={23} /></div><h3>Let the tool work</h3><p>Processing happens locally in your browser.</p></div>
                <div className="step-card"><div className="step-number">03</div><div className="step-icon"><Download size={23} /></div><h3>Download the result</h3><p>Save your converted file, ready to use.</p></div>
              </div>
            </section>
            <section className="privacy-banner"><div className="privacy-banner-icon"><LockKeyhole size={22} /></div><div><b>Private by design.</b><p>Your selected files are processed on your device. QGE TOOLS does not upload your documents to its own server.</p></div><span><ShieldCheck size={17} /> Browser-based</span></section>
          </>
        )}
      </main>

      <footer className="footer"><div className="footer-inner"><button className="footer-brand" onClick={goHome}><Brand /></button><span>Free tools for everyday work.</span><div className="footer-right"><span>Made for everyone</span><span className="footer-dot" /> <span>© {new Date().getFullYear()} QGE TOOLS</span></div></div></footer>
    </div>
  );
}
