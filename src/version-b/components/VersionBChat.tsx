import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type {
  AiBackendStatusResponse,
  ModelValidationResult,
} from '../../features/ai/aiClient';
import {
  MAX_REFERENCE_IMAGES,
  prepareReferenceImageFiles,
  type PreparedReferenceImage,
} from '../../features/ai/imageAttachments';
import type { AITargetVersion, VersionBChatMessage } from '../types';
import { QUICK_INSTRUCTIONS } from '../data/versionBData';
import {
  AlertTriangleIcon,
  GlobeIcon,
  ImagePlusIcon,
  SendIcon,
  XIcon,
} from './VersionBIcons';

interface VersionBChatProps {
  messages: VersionBChatMessage[];
  targetVersion: AITargetVersion;
  webSearchEnabled?: boolean;
  isGenerating: boolean;
  isExternalReadOnly?: boolean;
  draft: string;
  compact?: boolean;
  aiStatus?: AiBackendStatusResponse | null;
  modelValidation?: ModelValidationResult | null;
  isValidatingModels?: boolean;
  hasPendingDiffReview?: boolean;
  pendingDiffId?: string | null;
  onChangeDraft: (next: string) => void;
  onChangeTargetVersion: (next: AITargetVersion) => void;
  onToggleWebSearch?: () => void;
  onSendMessage: (
    content: string,
    target: AITargetVersion,
    bothConfirmed: boolean,
    attachments?: PreparedReferenceImage[],
  ) => void;
  onValidateModels?: () => void;
  onDismissModelValidation?: () => void;
  onReopenPendingDiff?: () => void;
  onHideChat?: () => void;
}

const TARGET_OPTIONS: ReadonlyArray<{
  value: AITargetVersion;
  label: string;
}> = [
  { value: 'A', label: 'Diseño A' },
  { value: 'B', label: 'Diseño B' },
  { value: 'both', label: 'Ambos' },
];

export function VersionBChat({
  messages,
  targetVersion,
  webSearchEnabled = true,
  isGenerating,
  isExternalReadOnly = false,
  draft,
  compact = false,
  aiStatus,
  modelValidation,
  isValidatingModels = false,
  hasPendingDiffReview = false,
  pendingDiffId = null,
  onChangeDraft,
  onChangeTargetVersion,
  onToggleWebSearch,
  onSendMessage,
  onValidateModels,
  onDismissModelValidation,
  onReopenPendingDiff,
  onHideChat,
}: VersionBChatProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const documentFileInputRef = useRef<HTMLInputElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const [bothConfirmed, setBothConfirmed] = useState<boolean>(false);
  const [validationNotice, setValidationNotice] = useState<string | null>(null);
  const [offerDocumentPicker, setOfferDocumentPicker] = useState<boolean>(false);
  const [pendingImages, setPendingImages] = useState<PreparedReferenceImage[]>(
    [],
  );
  const [isProcessingImages, setIsProcessingImages] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [lightboxImage, setLightboxImage] = useState<{
    name: string;
    src: string;
  } | null>(null);

  useEffect(() => {
    if (!lightboxImage) {
      return;
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightboxImage(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

  useEffect(() => {
    const el = logRef.current;
    if (!el) {
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [messages.length, isGenerating]);

  const handleAddFiles = async (files: FileList | File[]) => {
    if (isExternalReadOnly || isGenerating || isProcessingImages) {
      return;
    }
    if (!files || files.length === 0) {
      return;
    }
    setIsProcessingImages(true);
    try {
      const { accepted, errors, shouldOfferFilePicker } =
        await prepareReferenceImageFiles(files, pendingImages.length);
      if (accepted.length > 0) {
        setPendingImages((prev) =>
          [...prev, ...accepted].slice(0, MAX_REFERENCE_IMAGES),
        );
      }
      if (errors.length > 0) {
        setValidationNotice(errors[0]);
        setOfferDocumentPicker(shouldOfferFilePicker);
      } else {
        setValidationNotice(null);
        setOfferDocumentPicker(false);
      }
    } catch (err) {
      setValidationNotice(
        err instanceof Error
          ? err.message
          : 'No se pudo adjuntar la imagen seleccionada.',
      );
      setOfferDocumentPicker(true);
    } finally {
      setIsProcessingImages(false);
    }
  };

  const handleFileInputChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const inputEl = event.currentTarget;
    const selected = inputEl.files ? Array.from(inputEl.files) : [];
    try {
      if (selected.length > 0) {
        await handleAddFiles(selected);
      }
    } finally {
      inputEl.value = '';
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (isExternalReadOnly || isGenerating) {
      return;
    }
    const items = event.clipboardData?.items;
    if (!items || items.length === 0) {
      return;
    }
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          imageFiles.push(file);
        }
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault();
      void handleAddFiles(imageFiles);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLFormElement>) => {
    if (isExternalReadOnly || isGenerating) {
      return;
    }
    if (Array.from(event.dataTransfer.types).includes('Files')) {
      event.preventDefault();
      if (!isDragOver) {
        setIsDragOver(true);
      }
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLFormElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLFormElement>) => {
    setIsDragOver(false);
    if (isExternalReadOnly || isGenerating) {
      return;
    }
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      event.preventDefault();
      void handleAddFiles(files);
    }
  };

  const submitMessage = () => {
    if (isGenerating || isProcessingImages) {
      return;
    }
    const trimmed = draft.trim();
    if (!trimmed && pendingImages.length === 0) {
      setValidationNotice(
        'Escribe una instrucción o adjunta una imagen de referencia antes de enviar.',
      );
      return;
    }
    if (targetVersion === 'both' && !bothConfirmed) {
      setValidationNotice(
        'Confirma explícitamente antes de editar Diseño A y Diseño B a la vez.',
      );
      return;
    }

    const finalInstruction =
      trimmed ||
      'Usa las imágenes de referencia adjuntas para adaptar visualmente el diseño actual.';
    const attachmentsToSend = [...pendingImages];

    onSendMessage(
      finalInstruction,
      targetVersion,
      bothConfirmed,
      attachmentsToSend,
    );
    onChangeDraft('');
    setPendingImages([]);
    setBothConfirmed(false);
    setValidationNotice(null);
    setOfferDocumentPicker(false);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitMessage();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitMessage();
    }
  };

  const quotaBlocked = Boolean(aiStatus?.quota.blocked100Reached);
  const quotaWarning = Boolean(aiStatus?.quota.warning80Reached && !quotaBlocked);
  const primaryModel = aiStatus?.configuredModels?.[0] ?? 'gemini-4-hydrogen';
  const canAttachMore =
    !isExternalReadOnly &&
    !isGenerating &&
    !isProcessingImages &&
    pendingImages.length < MAX_REFERENCE_IMAGES;

  return (
    <section
      aria-label="Chat con agente de diseño IA"
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[#111113]"
    >
      {/* Cabecera compacta con selector A / B / Ambos */}
      <div
        className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#242428] ${
          compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2'
        }`}
      >
        <div className="min-w-0">
          <h2 className="truncate text-xs font-semibold text-[#F5F5F5] sm:text-sm">
            Chat IA
          </h2>
          {!compact && (
            <p className="truncate text-[11px] text-[#A1A1AA]">
              {isExternalReadOnly
                ? 'URL externa (solo lectura)'
                : aiStatus
                  ? aiStatus.keyConfigured
                    ? `Gemini · ${primaryModel} · Unified Diff`
                    : 'Servidor sin GEMINI_API_KEY'
                  : 'Agente Gemini · Unified Diff'}
            </p>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {onToggleWebSearch && (
            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearchEnabled}
              aria-label={
                webSearchEnabled
                  ? 'Búsqueda web activada (pulsa para desactivar)'
                  : 'Búsqueda web desactivada (pulsa para activar)'
              }
              title={
                webSearchEnabled
                  ? 'Búsqueda en Google Search activa'
                  : 'Activar búsqueda en la web'
              }
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors sm:min-h-[36px] ${
                webSearchEnabled
                  ? 'border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                  : 'border-[#242428] bg-[#141417] text-[#A1A1AA] hover:border-[#A1A1AA] hover:text-[#F5F5F5]'
              }`}
            >
              <GlobeIcon
                className={`h-3.5 w-3.5 ${
                  webSearchEnabled ? 'text-[#FF3B3B]' : 'text-[#A1A1AA]'
                }`}
              />
              <span>Web</span>
            </button>
          )}

          {onValidateModels && (
            <button
              type="button"
              disabled={isValidatingModels}
              onClick={onValidateModels}
              aria-label="Validar disponibilidad de modelos Gemini"
              className="inline-flex min-h-[34px] items-center rounded-lg border border-[#242428] bg-[#141417] px-2 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5] disabled:opacity-60 sm:min-h-[36px]"
            >
              {isValidatingModels ? 'Validando…' : 'Modelos'}
            </button>
          )}

          <div
            role="group"
            aria-label="Objetivo del agente: Diseño A, Diseño B o Ambos"
            className="inline-flex shrink-0 rounded-lg border border-[#242428] bg-[#08080A] p-0.5"
          >
            {TARGET_OPTIONS.map((option) => {
              const active = targetVersion === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    onChangeTargetVersion(option.value);
                    setBothConfirmed(false);
                    setValidationNotice(null);
                    setOfferDocumentPicker(false);
                  }}
                  aria-pressed={active}
                  className={`min-h-[34px] whitespace-nowrap rounded-md px-2 text-[11px] font-medium transition-colors sm:min-h-[36px] sm:px-2.5 sm:text-xs ${
                    active
                      ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                      : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                  }`}
                >
                  {compact && option.value !== 'both'
                    ? option.value
                    : option.label}
                </button>
              );
            })}
          </div>

          {onHideChat && (
            <button
              type="button"
              onClick={onHideChat}
              aria-label="Ocultar panel de chat"
              title="Ocultar chat"
              className="inline-flex min-h-[34px] items-center rounded-lg border border-[#242428] bg-[#1C1C20] px-2 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5] sm:min-h-[36px]"
            >
              Ocultar
            </button>
          )}
        </div>
      </div>

      {/* Alertas de cuota 80 % / 100 % o validación de modelos */}
      {(quotaBlocked || quotaWarning) && aiStatus && (
        <div
          role="status"
          aria-live="polite"
          className={`shrink-0 border-b px-3 py-1.5 text-[11px] ${
            quotaBlocked
              ? 'border-[#FF3B3B]/60 bg-[#1A1012] text-[#FECACA]'
              : 'border-[#F59E0B]/50 bg-[#1B1712] text-[#FDE68A]'
          }`}
        >
          {quotaBlocked
            ? `Cuota global diaria agotada (${aiStatus.quota.usagePercent}% de 500.000 tokens).`
            : `Aviso de cuota diaria: ${aiStatus.quota.usagePercent}% de 500.000 tokens utilizados.`}
        </div>
      )}

      {modelValidation && (
        <div
          role="status"
          aria-live="polite"
          className={`flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] ${
            modelValidation.allModelsAvailable
              ? 'border-[#242428] bg-[#121614] text-[#BBF7D0]'
              : 'border-[#F59E0B]/40 bg-[#17130E] text-[#FDE68A]'
          }`}
        >
          <p className="min-w-0 flex-1 font-medium">
            {modelValidation.allModelsAvailable
              ? `Modelos activos listos (${modelValidation.results.map((r) => r.model).join(', ')}).`
              : modelValidation.message}
          </p>
          {onDismissModelValidation && (
            <button
              type="button"
              onClick={onDismissModelValidation}
              className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-[#F5F5F5] hover:underline"
            >
              Cerrar
            </button>
          )}
        </div>
      )}

      {/* Confirmación obligatoria antes de editar ambas versiones */}
      {targetVersion === 'both' && (
        <div
          role="alert"
          className="shrink-0 border-b border-[#242428] bg-[#1B1712] px-3 py-1.5 text-xs text-[#F5F5F5]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                Confirmación obligatoria para A y B
              </p>
              <label className="mt-0.5 flex min-h-[32px] cursor-pointer items-center gap-2 text-[11px] text-[#D4D4D8] sm:text-xs">
                <input
                  type="checkbox"
                  checked={bothConfirmed}
                  onChange={(event) => {
                    setBothConfirmed(event.target.checked);
                    if (event.target.checked) {
                      setValidationNotice(null);
                    }
                  }}
                  className="h-4 w-4 shrink-0 accent-[#FF3B3B]"
                />
                <span className="truncate">
                  Confirmo modificar ambas variantes
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Acceso rápido a Unified Diff pendiente si se cerró temporalmente */}
      {hasPendingDiffReview && onReopenPendingDiff && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[#FF3B3B]/50 bg-[#1A1315] px-3 py-1.5 text-xs text-[#F5F5F5]"
        >
          <span className="truncate">
            Hay un Unified Diff pendiente de revisión antes de guardar.
          </span>
          <button
            type="button"
            onClick={onReopenPendingDiff}
            className="min-h-[34px] shrink-0 rounded-md border border-[#FF3B3B] bg-[#1C1C20] px-2.5 text-[11px] font-semibold text-[#F5F5F5] hover:bg-[#27272C]"
          >
            Revisar Diff
          </button>
        </div>
      )}

      {/* Historial de mensajes con overscroll-contain independiente */}
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Historial de conversación"
        className={`studio-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain ${
          compact ? 'space-y-2 p-2.5' : 'space-y-3 p-3.5'
        }`}
      >
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const targetLabel =
            msg.targetVersion === 'both'
              ? 'Ambos (A+B)'
              : `Diseño ${msg.targetVersion}`;
          const canReopenThis =
            hasPendingDiffReview &&
            pendingDiffId &&
            msg.pendingReviewId === pendingDiffId &&
            onReopenPendingDiff;

          return (
            <article
              key={msg.id}
              className={`rounded-xl border px-3 py-2 text-xs leading-relaxed sm:text-[13px] ${
                isUser
                  ? 'ml-3 border-[#323238] bg-[#1A1A1E] text-[#F5F5F5]'
                  : 'border-[#242428] bg-[#0B0B0D] text-[#E4E4E7]'
              }`}
            >
              <header className="mb-1 flex items-center justify-between gap-2 text-[11px] text-[#A1A1AA]">
                <span className="truncate font-medium text-[#F5F5F5]">
                  {isUser ? 'Tú' : 'Agente Studio'}
                  {!isUser && msg.modelUsed ? ` · ${msg.modelUsed}` : ''}
                </span>
                <span className="tabular-nums shrink-0">
                  {targetLabel} · {msg.timestamp}
                </span>
              </header>

              {msg.attachments && msg.attachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {msg.attachments.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() =>
                        setLightboxImage({ name: att.name, src: att.dataUrl })
                      }
                      aria-label={`Ampliar imagen de referencia ${att.name}`}
                      className="group relative overflow-hidden rounded-lg border border-[#323238] bg-[#0B0B0D] text-left transition-colors hover:border-[#FF3B3B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF3B3B]"
                    >
                      <img
                        src={att.dataUrl}
                        alt={`Referencia: ${att.name}`}
                        referrerPolicy="no-referrer"
                        className="h-16 w-24 object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              <p className="whitespace-pre-line break-words">{msg.content}</p>
              {msg.webSources && msg.webSources.length > 0 && (
                <div className="mt-2 border-t border-[#242428] pt-2">
                  <p className="mb-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-[#A1A1AA]">
                    <GlobeIcon className="h-3 w-3 text-[#FF3B3B]" />
                    <span>Fuentes web consultadas</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {msg.webSources
                      .filter((src) => /^https?:\/\//i.test(src.url))
                      .map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-full items-center gap-1 rounded border border-[#2A2A32] bg-[#141418] px-2 py-1 text-[11px] text-[#E4E4E7] transition-colors hover:border-[#FF3B3B] hover:text-[#F5F5F5]"
                        >
                          <span className="truncate max-w-[200px]">
                            {src.title}
                          </span>
                        </a>
                      ))}
                  </div>
                </div>
              )}
              {canReopenThis && (
                <button
                  type="button"
                  onClick={onReopenPendingDiff}
                  className="mt-2 inline-flex min-h-[36px] items-center rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-2.5 text-[11px] font-medium text-[#F5F5F5] hover:bg-[#27272C]"
                >
                  Abrir revisión Unified Diff
                </button>
              )}
            </article>
          );
        })}

        {isGenerating && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2.5 rounded-xl border border-[#FF3B3B] bg-[#181518] px-3 py-2 text-xs text-[#F5F5F5]"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[#FF3B3B]"
              aria-hidden="true"
            />
            <span>
              {webSearchEnabled
                ? 'Consultando Gemini (con búsqueda web) y preparando respuesta...'
                : 'Consultando Gemini en el servidor y preparando Unified Diff...'}
            </span>
          </div>
        )}
      </div>

      {/* Campo inferior siempre visible y anclado */}
      <form
        onSubmit={handleSubmit}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`shrink-0 border-t transition-colors ${
          isDragOver
            ? 'border-[#FF3B3B] bg-[#181315]'
            : 'border-[#242428] bg-[#111113]'
        } ${compact ? 'p-2' : 'p-3'}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          tabIndex={-1}
          onChange={handleFileInputChange}
          className="sr-only"
          aria-label="Seleccionar imágenes de referencia"
        />
        <input
          ref={documentFileInputRef}
          type="file"
          multiple
          tabIndex={-1}
          onChange={handleFileInputChange}
          className="sr-only"
          aria-label="Seleccionar imagen desde Archivos del dispositivo"
        />

        {!compact && (
          <div className="studio-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {QUICK_INSTRUCTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => {
                  onChangeDraft(suggestion);
                  setValidationNotice(null);
                }}
                className="shrink-0 whitespace-nowrap rounded-md border border-[#242428] bg-[#0B0B0D] px-2 py-1 text-[11px] text-[#A1A1AA] transition-colors hover:border-[#3A3A42] hover:text-[#F5F5F5]"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}

        {pendingImages.length > 0 && (
          <div
            aria-label="Imágenes de referencia adjuntas"
            className="studio-scrollbar mb-2 flex items-center gap-2 overflow-x-auto pb-1"
          >
            {pendingImages.map((img) => (
              <div
                key={img.id}
                className="relative flex shrink-0 items-center gap-2 rounded-lg border border-[#323238] bg-[#08080A] p-1 pr-1.5"
              >
                <img
                  src={img.previewDataUrl}
                  alt={img.name}
                  referrerPolicy="no-referrer"
                  className="h-11 w-14 rounded object-cover"
                />
                <div className="min-w-0 max-w-[110px]">
                  <p className="truncate text-[11px] font-medium text-[#F5F5F5]">
                    {img.name}
                  </p>
                  <p className="tabular-nums text-[10px] text-[#A1A1AA]">
                    {img.width}×{img.height}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPendingImages((prev) =>
                      prev.filter((item) => item.id !== img.id),
                    )
                  }
                  aria-label={`Quitar imagen ${img.name}`}
                  className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-[#A1A1AA] transition-colors hover:bg-[#1C1C20] hover:text-[#F5F5F5]"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {validationNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-1.5 rounded-md border border-[#F59E0B] bg-[#1B1712] px-2.5 py-1.5 text-[11px] text-[#F5F5F5]"
          >
            <p>{validationNotice}</p>
            {offerDocumentPicker && canAttachMore && (
              <button
                type="button"
                onClick={() => documentFileInputRef.current?.click()}
                className="mt-1.5 inline-flex min-h-[36px] items-center rounded-md border border-[#F59E0B] bg-[#262015] px-2.5 text-[11px] font-medium text-[#FDE68A] transition-colors hover:bg-[#332B1C]"
              >
                Elegir desde Archivos
              </button>
            )}
          </div>
        )}

        <div className="flex items-end gap-2">
          <button
            type="button"
            disabled={!canAttachMore}
            onClick={() => fileInputRef.current?.click()}
            aria-label={
              pendingImages.length >= MAX_REFERENCE_IMAGES
                ? `Máximo de ${MAX_REFERENCE_IMAGES} imágenes alcanzado`
                : 'Adjuntar imágenes de referencia'
            }
            title={
              isExternalReadOnly
                ? 'Las URLs externas están en modo solo lectura'
                : `Adjuntar imágenes de referencia (${pendingImages.length}/${MAX_REFERENCE_IMAGES})`
            }
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#242428] bg-[#141417] text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImagePlusIcon className="h-4 w-4" />
          </button>

          <label htmlFor="version-b-chat-input" className="sr-only">
            Escribe una instrucción para el agente de diseño
          </label>
          <textarea
            id="version-b-chat-input"
            rows={compact ? 1 : 2}
            value={draft}
            onChange={(event) => {
              onChangeDraft(event.target.value);
              if (validationNotice) {
                setValidationNotice(null);
                setOfferDocumentPicker(false);
              }
            }}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            placeholder={
              pendingImages.length > 0
                ? 'Describe qué aplicar de las imágenes...'
                : targetVersion === 'both'
                  ? webSearchEnabled
                    ? 'Pregunta, busca en la web o edita A y B...'
                    : 'Pregunta, instrucción o imagen para A y B...'
                  : webSearchEnabled
                    ? `Pregunta, busca en la web o edita Diseño ${targetVersion}...`
                    : `Pregunta, instrucción o imagen para Diseño ${targetVersion}...`
            }
            className="min-h-[44px] min-w-0 flex-1 resize-none rounded-lg border border-[#242428] bg-[#08080A] px-3 py-2 text-xs text-[#F5F5F5] placeholder:text-[#A1A1AA] sm:text-sm"
          />

          <button
            type="submit"
            disabled={isGenerating || isProcessingImages}
            aria-label="Enviar instrucción"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-3 text-xs font-medium text-[#F5F5F5] transition-colors hover:bg-[#27272C] disabled:opacity-60"
          >
            <SendIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Enviar</span>
          </button>
        </div>
      </form>

      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Vista ampliada de ${lightboxImage.name}`}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[90dvh] max-w-3xl flex-col overflow-hidden rounded-xl border border-[#2A2A30] bg-[#111113]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#242428] bg-[#0B0B0D] px-3.5 py-2">
              <span className="truncate text-xs font-medium text-[#F5F5F5]">
                {lightboxImage.name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Cerrar imagen ampliada"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#242428] bg-[#141417] text-[#A1A1AA] hover:text-[#F5F5F5]"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-auto p-3">
              <img
                src={lightboxImage.src}
                alt={lightboxImage.name}
                referrerPolicy="no-referrer"
                className="max-h-[75dvh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
