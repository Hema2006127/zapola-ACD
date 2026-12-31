import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronRight, ChevronLeft, ZoomIn, ZoomOut, Loader2, FileText, Download, Maximize2, Minimize2 } from 'lucide-react';
import { useLessonTracker } from '../lib/useLessonTracker';
import { apiRequest } from '../lib/api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const VIEWPORT_PADDING = 18;
// Browsers (especially iOS Safari) refuse canvases above ~16.7M pixels — stay under it.
const MAX_CANVAS_PIXELS = 16_000_000;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;

// Asks the server for access (subscription check), then fetches the file from where it points:
// a short-lived Supabase Storage link in production, or the local /stream route.
async function getPdfAccess(lessonId, download = false) {
  const access = await apiRequest(`/api/pdfs/${lessonId}/access${download ? '?download=1' : ''}`);
  const res = await fetch(access.url);
  if (!res.ok) throw new Error('تعذر تحميل ملف الـ PDF');
  return { res, filename: access.filename };
}

async function fetchPdfBytes(lessonId) {
  const { res } = await getPdfAccess(lessonId);
  return res.arrayBuffer();
}

export default function ProtectedPdfViewer({ lessonId, title }) {
  const canvasRef = useRef(null);
  const viewportRef = useRef(null);
  const rootRef = useRef(null);
  // Full screen: the browser's real full screen when it allows it, otherwise (iPhone) the viewer covers the page
  const [nativeFs, setNativeFs] = useState(false);
  const [pseudoFs, setPseudoFs] = useState(false);
  const fullscreen = nativeFs || pseudoFs;
  const tracker = useLessonTracker(lessonId);

  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1); // 1 = fit page width
  const [containerWidth, setContainerWidth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Load the document
  useEffect(() => {
    let cancelled = false;
    let loadedDoc = null;

    async function loadPdf() {
      setLoading(true);
      setError('');
      setPdfDoc(null);
      setPageNum(1);
      setNumPages(0);
      setZoom(1);

      try {
        const buf = await fetchPdfBytes(lessonId);
        loadedDoc = await pdfjsLib.getDocument({
          data: new Uint8Array(buf),
          // a malicious PDF can't run code through font tricks
          isEvalSupported: false,
          // pdf.js draws the letters itself instead of handing the font to the browser: some PDFs (Word exports
          // with broken TrueType hinting) have fonts Chrome / Edge reject, which garbles the text and spacing
          disableFontFace: true,
          // fonts the PDF doesn't embed (Arial, Times…) and CID text — copied to /pdfjs by scripts/copy-pdfjs-assets.mjs
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
        }).promise;
        if (cancelled) {
          loadedDoc.destroy();
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
      } catch (err) {
        if (!cancelled) setError(err.message || 'تعذر فتح الملف');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadPdf();
    return () => {
      cancelled = true;
      try {
        loadedDoc?.destroy?.();
      } catch {
        // ignore
      }
    };
  }, [lessonId]);

  // Track available width so the page always fits the screen (phones included)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Analytics: reading time (only while the tab is visible) + furthest page reached
  useEffect(() => {
    if (!pdfDoc) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') tracker.addSeconds(1);
    }, 1000);
    return () => clearInterval(id);
  }, [pdfDoc, tracker]);

  useEffect(() => {
    if (numPages > 0) tracker.setProgress(pageNum, numPages);
  }, [pageNum, numPages, tracker]);

  // Render the current page sharply: CSS size = fit-width × zoom, backing pixels ≥ 2× that
  useEffect(() => {
    let renderTask = null;
    let cancelled = false;

    async function renderPage() {
      if (!pdfDoc || !canvasRef.current || !containerWidth) return;
      const page = await pdfDoc.getPage(pageNum);
      if (cancelled) return;

      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = Math.max(0.1, (containerWidth - VIEWPORT_PADDING * 2) / baseViewport.width);
      const cssViewport = page.getViewport({ scale: fitScale * zoom });

      let outputScale = Math.max(window.devicePixelRatio || 1, 2);
      const pixels = cssViewport.width * cssViewport.height * outputScale * outputScale;
      if (pixels > MAX_CANVAS_PIXELS) outputScale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);

      const canvas = canvasRef.current;
      const context = canvas.getContext('2d');
      canvas.width = Math.floor(cssViewport.width * outputScale);
      canvas.height = Math.floor(cssViewport.height * outputScale);
      canvas.style.width = `${Math.floor(cssViewport.width)}px`;
      canvas.style.height = `${Math.floor(cssViewport.height)}px`;

      renderTask = page.render({
        canvasContext: context,
        viewport: cssViewport,
        transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null,
      });
      try {
        await renderTask.promise;
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') console.error(err);
      }
    }

    renderPage();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel?.();
      } catch {
        // ignore
      }
    };
  }, [pdfDoc, pageNum, zoom, containerWidth]);

  const [downloading, setDownloading] = useState(false);
  // Save with the original (Arabic-safe) file name via a blob link
  const downloadPdf = async () => {
    setDownloading(true);
    try {
      const { res, filename } = await getPdfAccess(lessonId, true);
      const blobUrl = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    } catch (err) {
      setError(err.message || 'تعذر تحميل الملف');
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    const onChange = () => setNativeFs(Boolean(document.fullscreenElement || document.webkitFullscreenElement) && (document.fullscreenElement || document.webkitFullscreenElement) === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    if (fullscreen) {
      if (nativeFs) await (document.exitFullscreen?.() || document.webkitExitFullscreen?.());
      setPseudoFs(false);
      return;
    }
    const el = rootRef.current;
    try {
      if (el?.requestFullscreen) await el.requestFullscreen();
      else if (el?.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else setPseudoFs(true);
    } catch {
      setPseudoFs(true);
    }
  };

  // In full screen: ← / → turn pages, Esc closes the fallback full screen
  useEffect(() => {
    if (!fullscreen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setPseudoFs(false);
      else if (e.key === 'ArrowLeft') setPageNum((p) => Math.min(numPages || 1, p + 1));
      else if (e.key === 'ArrowRight') setPageNum((p) => Math.max(1, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, numPages]);

  // the fallback full screen shouldn't let the page behind it scroll
  useEffect(() => {
    if (!pseudoFs) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [pseudoFs]);

  const changeZoom = (delta) => setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((z + delta).toFixed(2)))));

  return (
    <div
      ref={rootRef}
      className="classic-card"
      style={{
        overflow: 'hidden',
        border: '1px solid rgba(196, 150, 58, 0.35)',
        background: 'var(--reader-bg)',
        ...(fullscreen ? { display: 'flex', flexDirection: 'column', borderRadius: 0 } : {}),
        ...(pseudoFs ? { position: 'fixed', inset: 0, zIndex: 3000, height: '100dvh' } : {}),
      }}
    >
      {/* Toolbar */}
      <div
        style={{
          background: '#122338',
          color: '#fff',
          padding: '10px 14px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <FileText size={18} color="#e7cf96" />
          <span style={{ fontWeight: 700, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <button type="button" disabled={pageNum <= 1} onClick={() => setPageNum((p) => Math.max(1, p - 1))} style={pdfToolBtn} title="الصفحة السابقة">
            <ChevronRight size={16} />
          </button>
          <span style={{ fontSize: '0.82rem', paddingInline: '6px', color: '#e2e8f0' }}>
            {numPages > 0 ? `صفحة ${pageNum} من ${numPages}` : '...'}
          </span>
          <button
            type="button"
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            style={pdfToolBtn}
            title="الصفحة التالية"
          >
            <ChevronLeft size={16} />
          </button>

          <span style={{ width: '1px', height: '18px', background: 'rgba(255,255,255,0.2)', marginInline: '4px' }} />

          <button type="button" onClick={() => changeZoom(-0.25)} style={pdfToolBtn} title="تصغير">
            <ZoomOut size={16} />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="رجّع الحجم لعرض الصفحة"
            style={{ ...pdfToolBtn, background: 'transparent', fontSize: '0.78rem', minWidth: '42px', color: '#e7cf96', fontFamily: 'inherit' }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={() => changeZoom(0.25)} style={pdfToolBtn} title="تكبير">
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            style={{ ...pdfToolBtn, ...(fullscreen ? { background: '#c4963a' } : {}) }}
            title={fullscreen ? 'خروج من ملء الشاشة' : 'ملء الشاشة'}
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>

          <span style={{ width: '1px', height: '18px', background: 'rgba(255,255,255,0.2)', marginInline: '4px' }} />

          <button
            type="button"
            onClick={downloadPdf}
            disabled={downloading}
            style={{ ...pdfToolBtn, gap: '6px', padding: '5px 10px', background: '#c4963a', fontWeight: 700, fontSize: '0.8rem' }}
            title="تحميل الملف"
          >
            {downloading ? <Loader2 size={15} className="spin-icon" /> : <Download size={15} />}
            <span>تحميل</span>
          </button>
        </div>
      </div>

      {/* Page viewport */}
      <div
        ref={viewportRef}
        style={{
          position: 'relative',
          minHeight: '420px',
          maxHeight: fullscreen ? 'none' : '80vh',
          flex: fullscreen ? 1 : undefined,
          overflow: 'auto',
          display: 'flex',
          justifyContent: zoom > 1 ? 'flex-start' : 'center',
          alignItems: loading || error ? 'center' : 'flex-start',
          padding: `${VIEWPORT_PADDING}px`,
        }}
      >
        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#122338', fontWeight: 700, margin: 'auto' }}>
            <Loader2 size={20} className="spin-icon" />
            <span>جاري تحميل ملف الـ PDF...</span>
          </div>
        )}

        {error && (
          <div style={{ color: 'var(--red-text)', background: 'var(--tint-red)', padding: '12px 18px', borderRadius: '12px', fontWeight: 700, margin: 'auto' }}>
            {error}
          </div>
        )}

        {!loading && !error && (
          <canvas
            ref={canvasRef}
            style={{ display: 'block', background: '#fff', borderRadius: '6px', boxShadow: '0 10px 30px rgba(18,35,56,0.16)', flexShrink: 0 }}
          />
        )}
      </div>
    </div>
  );
}

const pdfToolBtn = {
  background: 'rgba(255,255,255,0.12)',
  color: '#fff',
  border: 'none',
  borderRadius: '8px',
  padding: '5px 8px',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};
