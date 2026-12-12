import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { useRegisterBackDismissible, useRegisterBackModal } from '../../hooks/useBackNavigation';
import type { PrintableDocument } from './PrintDocumentModal';
import type { DocumentShareFormat, ExportedDocumentFile } from '../../utils/documentExport';

export interface AdminShareExtraOption {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

export interface AdminShareMenuButtonProps {
  document?: PrintableDocument | null;
  getDocument?: () => PrintableDocument | null;
  onPrint?: () => void;
  onSavePdf?: () => void;
  onExportExcel?: () => void;
  extraOptions?: AdminShareExtraOption[];
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
}

interface MenuCoords {
  top: number;
  left: number;
}

type ShareFeedbackState =
  | {
      kind: 'error';
      title: string;
      message: string;
      offerPdfFallback?: boolean;
      fallbackDoc?: PrintableDocument | null;
    }
  | {
      kind: 'whatsapp_ready';
      exported: ExportedDocumentFile;
      docTitle: string;
      mode: 'gesture_retry' | 'manual_download';
      message: string;
    }
  | null;

const MENU_WIDTH = 228;

const WhatsAppBrandIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      fill="#25D366"
      d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2Z"
    />
    <path
      fill="#FFFFFF"
      d="M17.47 15.86c-.23.64-1.33 1.23-1.84 1.3-.47.07-1.08.1-1.74-.11-.4-.13-.91-.3-1.57-.58-2.76-1.19-4.56-3.98-4.7-4.17-.14-.18-1.12-1.49-1.12-2.85 0-1.35.71-2.02.96-2.3.25-.27.55-.34.73-.34.18 0 .37 0 .53.01.17.01.4-.07.62.47.23.56.78 1.92.85 2.06.07.14.11.3.02.48-.09.18-.14.3-.27.46-.14.16-.29.36-.41.48-.14.14-.28.29-.12.56.16.27.71 1.18 1.53 1.91 1.05.94 1.94 1.23 2.21 1.37.27.14.43.11.59-.07.16-.18.69-.8.87-1.08.18-.27.37-.23.62-.14.25.09 1.6.76 1.88.9.27.14.46.2.53.32.06.11.06.66-.17 1.3Z"
    />
  </svg>
);

/**
 * Botón unificado institucional de compartir y exportar:
 * - Fondo blanco, borde fino, esquinas redondeadas e icono universal Share2 en rojo #D20201.
 * - Desplegable ordenado con:
 *   1. Imprimir (azul)
 *   2. Guardar PDF (rojo)
 *   3. Guardar imagen PNG (morado)
 *   4. Exportar Excel (verde, cuando aplica)
 *   5. Separador visual
 *   6. Compartir por WhatsApp -> Imagen PNG / Documento PDF
 */
export const AdminShareMenuButton: React.FC<AdminShareMenuButtonProps> = ({
  document: directDocument,
  getDocument,
  onPrint,
  onSavePdf,
  onExportExcel,
  extraOptions,
  disabled = false,
  ariaLabel = 'Imprimir / Compartir',
  title = 'Imprimir / Compartir',
}) => {
  const [open, setOpen] = useState(false);
  const [whatsAppExpanded, setWhatsAppExpanded] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ShareFeedbackState>(null);

  useRegisterBackDismissible(open && !busyAction, () => {
    setOpen(false);
    setWhatsAppExpanded(false);
  });
  useRegisterBackModal(Boolean(feedback), () => setFeedback(null), !busyAction);

  const [coords, setCoords] = useState<MenuCoords>({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const resolvePrintableDoc = (): PrintableDocument | null => {
    if (getDocument) return getDocument();
    return directDocument ?? null;
  };

  const canBuildDoc = Boolean(getDocument || directDocument);
  const hasPdfAction = canBuildDoc || Boolean(onSavePdf);
  const hasPngAction = canBuildDoc;
  const hasWhatsAppAction = canBuildDoc;
  const hasPrintAction = Boolean(onPrint);
  const hasExcelAction = Boolean(onExportExcel);
  const hasExtra = Boolean(extraOptions && extraOptions.length > 0);
  const hasAnyAction =
    hasPrintAction || hasPdfAction || hasPngAction || hasExcelAction || hasWhatsAppAction || hasExtra;

  const updatePosition = () => {
    const btn = buttonRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const estimatedH = whatsAppExpanded ? 340 : 265;

    let left = rect.right - MENU_WIDTH;
    if (left < 10) left = 10;
    if (left + MENU_WIDTH > viewportW - 10) {
      left = Math.max(10, viewportW - MENU_WIDTH - 10);
    }

    let top = rect.bottom + 6;
    if (top + estimatedH > viewportH - 12 && rect.top - estimatedH - 6 > 12) {
      top = Math.max(12, rect.top - estimatedH - 6);
    }

    setCoords({ top, left });
  };

  useEffect(() => {
    if (!open) {
      setWhatsAppExpanded(false);
      return;
    }

    updatePosition();

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (busyAction) return;
      const target = event.target as Node | null;
      if (
        (buttonRef.current && buttonRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyAction) {
        setOpen(false);
      }
    };

    const handleScrollOrResize = () => {
      if (!busyAction) {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, busyAction, whatsAppExpanded]);

  if (!hasAnyAction) return null;

  const runImmediateAction = (fn?: () => void) => {
    setOpen(false);
    setWhatsAppExpanded(false);
    if (fn) fn();
  };

  const handleSaveRealPdf = async () => {
    const targetDoc = resolvePrintableDoc();
    if (!targetDoc) {
      if (onSavePdf) {
        runImmediateAction(onSavePdf);
      }
      return;
    }
    setBusyAction('pdf');
    try {
      const { generateDocumentPdf, downloadBlobFile } = await import('../../utils/documentExport');
      const exported = await generateDocumentPdf(targetDoc);
      downloadBlobFile(exported.blob, exported.filename);
      setOpen(false);
      setWhatsAppExpanded(false);
    } catch (err: unknown) {
      setOpen(false);
      setFeedback({
        kind: 'error',
        title: 'No se pudo generar el PDF',
        message:
          err instanceof Error
            ? err.message
            : 'Ocurrió un problema al generar el archivo PDF. Puede intentar con Imprimir.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePng = async () => {
    const targetDoc = resolvePrintableDoc();
    if (!targetDoc) return;
    setBusyAction('png');
    try {
      const { generateDocumentPng, downloadBlobFile } = await import('../../utils/documentExport');
      const exported = await generateDocumentPng(targetDoc);
      downloadBlobFile(exported.blob, exported.filename);
      setOpen(false);
      setWhatsAppExpanded(false);
    } catch (err: unknown) {
      setOpen(false);
      setFeedback({
        kind: 'error',
        title: 'No se pudo guardar como PNG',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo generar la imagen PNG completa.',
        offerPdfFallback: true,
        fallbackDoc: targetDoc,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareWhatsApp = async (format: DocumentShareFormat) => {
    const targetDoc = resolvePrintableDoc();
    if (!targetDoc) return;
    setBusyAction(format === 'png' ? 'wa-png' : 'wa-pdf');
    try {
      const {
        generateDocumentPng,
        generateDocumentPdf,
        tryShareFileNatively,
        downloadBlobFile,
      } = await import('../../utils/documentExport');

      const exported =
        format === 'png'
          ? await generateDocumentPng(targetDoc)
          : await generateDocumentPdf(targetDoc);

      const shareOutcome = await tryShareFileNatively(
        exported,
        targetDoc.title || 'Documento Tienda Ibnias'
      );

      setOpen(false);
      setWhatsAppExpanded(false);

      if (shareOutcome.status === 'shared' || shareOutcome.status === 'cancelled') {
        return;
      }

      if (shareOutcome.status === 'gesture_expired') {
        setFeedback({
          kind: 'whatsapp_ready',
          exported,
          docTitle: targetDoc.title || 'Documento Tienda Ibnias',
          mode: 'gesture_retry',
          message: shareOutcome.message,
        });
        return;
      }

      // En escritorio o navegadores sin Web Share de archivos: descargar archivo real y explicar adjunto manual
      downloadBlobFile(exported.blob, exported.filename);
      setFeedback({
        kind: 'whatsapp_ready',
        exported,
        docTitle: targetDoc.title || 'Documento Tienda Ibnias',
        mode: 'manual_download',
        message: `Se descargó «${exported.filename}» en tu dispositivo. Abre WhatsApp y adjunta ese archivo en el chat correspondiente.`,
      });
    } catch (err: unknown) {
      setOpen(false);
      setFeedback({
        kind: 'error',
        title:
          format === 'png'
            ? 'No se pudo generar la imagen PNG'
            : 'No se pudo generar el documento PDF',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo preparar el archivo para compartir.',
        offerPdfFallback: format === 'png',
        fallbackDoc: format === 'png' ? targetDoc : null,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryNativeShare = async () => {
    if (!feedback || feedback.kind !== 'whatsapp_ready') return;
    const { exported, docTitle } = feedback;
    const { tryShareFileNatively, downloadBlobFile } = await import('../../utils/documentExport');
    const outcome = await tryShareFileNatively(exported, docTitle);
    if (outcome.status === 'shared' || outcome.status === 'cancelled') {
      setFeedback(null);
      return;
    }
    downloadBlobFile(exported.blob, exported.filename);
    setFeedback({
      ...feedback,
      mode: 'manual_download',
      message: `Se descargó «${exported.filename}» en tu dispositivo. Abre WhatsApp y adjunta el archivo en el chat.`,
    });
  };

  const menuContent = (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      data-admin-share-menu="true"
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: `${MENU_WIDTH}px`,
      }}
      className="z-[95] rounded-2xl bg-white border border-slate-200 shadow-xl shadow-slate-900/12 py-1.5"
    >
      {hasPrintAction && (
        <button
          type="button"
          role="menuitem"
          disabled={Boolean(busyAction)}
          onClick={() => runImmediateAction(onPrint)}
          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2.5 transition cursor-pointer disabled:opacity-50"
        >
          <Printer className="h-4 w-4 text-blue-600 shrink-0" />
          <span>Imprimir</span>
        </button>
      )}

      {hasPdfAction && (
        <button
          type="button"
          role="menuitem"
          disabled={Boolean(busyAction)}
          onClick={() => void handleSaveRealPdf()}
          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center justify-between gap-2.5 transition cursor-pointer disabled:opacity-50"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <FileText className="h-4 w-4 text-[#D20201] shrink-0" />
            <span className="truncate">Guardar PDF</span>
          </span>
          {busyAction === 'pdf' && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D20201] shrink-0" />}
        </button>
      )}

      {hasPngAction && (
        <button
          type="button"
          role="menuitem"
          disabled={Boolean(busyAction)}
          onClick={() => void handleSavePng()}
          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center justify-between gap-2.5 transition cursor-pointer disabled:opacity-50"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <ImageIcon className="h-4 w-4 text-violet-600 shrink-0" />
            <span className="truncate">Guardar imagen PNG</span>
          </span>
          {busyAction === 'png' && <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600 shrink-0" />}
        </button>
      )}

      {hasExcelAction && (
        <button
          type="button"
          role="menuitem"
          disabled={Boolean(busyAction)}
          onClick={() => runImmediateAction(onExportExcel)}
          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2.5 transition cursor-pointer disabled:opacity-50"
        >
          <FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Exportar Excel</span>
        </button>
      )}

      {hasWhatsAppAction && (
        <>
          <div className="my-1 border-t border-slate-100" role="separator" />
          <button
            type="button"
            role="menuitem"
            aria-expanded={whatsAppExpanded}
            disabled={Boolean(busyAction)}
            onClick={() => setWhatsAppExpanded((prev) => !prev)}
            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <WhatsAppBrandIcon className="h-4 w-4 shrink-0" />
              <span className="truncate">Compartir por WhatsApp</span>
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 text-slate-400 shrink-0 transition-transform duration-150 ${
                whatsAppExpanded ? 'rotate-90 text-slate-600' : ''
              }`}
            />
          </button>

          {whatsAppExpanded && (
            <div
              data-whatsapp-format-submenu="true"
              className="mx-2 mb-1 mt-0.5 rounded-xl bg-slate-50 border border-slate-200/80 p-1 space-y-0.5"
            >
              <button
                type="button"
                role="menuitem"
                disabled={Boolean(busyAction)}
                onClick={() => void handleShareWhatsApp('png')}
                className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-slate-800 hover:bg-white hover:shadow-2xs flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  <ImageIcon className="h-3.5 w-3.5 text-violet-600 shrink-0" />
                  <span>Imagen PNG</span>
                </span>
                {busyAction === 'wa-png' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600 shrink-0" />
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={Boolean(busyAction)}
                onClick={() => void handleShareWhatsApp('pdf')}
                className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-slate-800 hover:bg-white hover:shadow-2xs flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  <FileText className="h-3.5 w-3.5 text-[#D20201] shrink-0" />
                  <span>Documento PDF</span>
                </span>
                {busyAction === 'wa-pdf' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D20201] shrink-0" />
                )}
              </button>
            </div>
          )}
        </>
      )}

      {hasExtra && (
        <>
          <div className="my-1 border-t border-slate-100" role="separator" />
          {extraOptions?.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              disabled={opt.disabled || Boolean(busyAction)}
              onClick={() => runImmediateAction(opt.onClick)}
              className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 flex items-center gap-2.5 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span className="shrink-0 flex items-center justify-center">{opt.icon}</span>
              <span className="truncate">{opt.label}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );

  const feedbackModal =
    feedback && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[125] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs no-print"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm rounded-3xl bg-white border border-slate-200 shadow-2xl p-6 relative text-center space-y-4">
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="absolute right-4 top-4 h-8 w-8 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>

              {feedback.kind === 'error' ? (
                <>
                  <div className="h-12 w-12 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
                    <AlertTriangle className="h-6 w-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-slate-900">{feedback.title}</h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {feedback.message}
                    </p>
                  </div>
                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setFeedback(null)}
                      className="flex-1 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
                    >
                      Cerrar
                    </button>
                    {feedback.offerPdfFallback && feedback.fallbackDoc && (
                      <button
                        type="button"
                        onClick={async () => {
                          const target = feedback.fallbackDoc;
                          setFeedback(null);
                          if (!target) return;
                          const { generateDocumentPdf, downloadBlobFile } = await import(
                            '../../utils/documentExport'
                          );
                          const pdfFile = await generateDocumentPdf(target);
                          downloadBlobFile(pdfFile.blob, pdfFile.filename);
                        }}
                        className="flex-1 h-11 rounded-xl bg-[#D20201] hover:bg-[#B80201] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="h-4 w-4" />
                        <span>Guardar PDF</span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="h-12 w-12 rounded-full bg-[#EAFBF0] border border-[#BFECCB] flex items-center justify-center mx-auto">
                    <WhatsAppBrandIcon className="h-6 w-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-slate-900">
                      {feedback.mode === 'gesture_retry'
                        ? 'Archivo listo para compartir'
                        : 'Archivo descargado'}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {feedback.message}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 break-all">
                      {feedback.exported.filename}
                    </p>
                  </div>

                  <div className="space-y-2 pt-1">
                    {feedback.mode === 'gesture_retry' ? (
                      <button
                        type="button"
                        onClick={() => void handleRetryNativeShare()}
                        className="w-full h-11 rounded-xl bg-[#D20201] hover:bg-[#B80201] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Share2 className="h-4 w-4" />
                        <span>Compartir ahora</span>
                      </button>
                    ) : (
                      <a
                        href="https://web.whatsapp.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setFeedback(null)}
                        className="w-full h-11 rounded-xl bg-[#25D366] hover:bg-[#1FB858] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ExternalLink className="h-4 w-4" />
                        <span>Abrir WhatsApp Web</span>
                      </a>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const { downloadBlobFile } = await import('../../utils/documentExport');
                          downloadBlobFile(feedback.exported.blob, feedback.exported.filename);
                        }}
                        className="h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Descargar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFeedback(null)}
                        className="h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        Cerrar
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!open) updatePosition();
          setOpen((prev) => !prev);
        }}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        data-admin-share-button="true"
        className="h-9 w-9 md:w-auto md:px-3 rounded-xl border border-slate-200 bg-white hover:bg-[#FFF2F2]/60 active:bg-[#FDE4E4] text-[#D20201] inline-flex items-center justify-center md:gap-2 shrink-0 transition touch-manipulation cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D20201]"
      >
        <Share2 className="h-4 w-4 text-[#D20201] shrink-0" />
        <span className="hidden md:inline text-xs font-semibold text-[#D20201] whitespace-nowrap">
          Imprimir / Compartir
        </span>
      </button>
      {open &&
        (typeof document !== 'undefined' ? createPortal(menuContent, document.body) : menuContent)}
      {feedbackModal}
    </>
  );
};
