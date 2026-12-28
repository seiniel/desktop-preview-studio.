import { useEffect, useState } from 'react';
import type { AITargetVersion } from '../types';
import type { AiEditResponsePayload } from '../../features/ai/aiClient';
import type { PreparedProjectPatchBundle } from '../../features/diff/patchApplier';
import { formatBytes } from '../../utils/sha256';
import {
  AlertTriangleIcon,
  CheckIcon,
  ShieldAlertIcon,
  XIcon,
} from './VersionBIcons';

export interface PendingDiffReview {
  id: string;
  baseRevision: number;
  targetVersion: AITargetVersion;
  instruction: string;
  response: AiEditResponsePayload;
  bundle: PreparedProjectPatchBundle;
}

interface DiffReviewDialogProps {
  review: PendingDiffReview;
  isBusy: boolean;
  onDiscard: () => void;
  onCloseWithoutDiscard: () => void;
  onConfirmApply: (review: PendingDiffReview) => Promise<void>;
  onRegeneratePatch?: (review: PendingDiffReview) => void;
}

const ACTION_LABEL: Record<'create' | 'modify' | 'delete', string> = {
  create: 'Crear archivo',
  modify: 'Modificar archivo',
  delete: 'Eliminar archivo',
};

export function DiffReviewDialog({
  review,
  isBusy,
  onDiscard,
  onCloseWithoutDiscard,
  onConfirmApply,
  onRegeneratePatch,
}: DiffReviewDialogProps) {
  const [destructiveConfirmed, setDestructiveConfirmed] = useState(false);
  const [bothVariantsConfirmed, setBothVariantsConfirmed] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [isRevisionConflict, setIsRevisionConflict] = useState(false);

  const { bundle, response, targetVersion } = review;
  const requiresDestructiveConfirm = bundle.hasAnyDestructiveChanges;
  const requiresBothConfirm = targetVersion === 'both';

  useEffect(() => {
    setDestructiveConfirmed(false);
    setBothVariantsConfirmed(false);
    setApplyError(null);
    setIsRevisionConflict(false);
  }, [review.id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusy) {
        onCloseWithoutDiscard();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isBusy, onCloseWithoutDiscard]);

  const canApply =
    bundle.valid &&
    !isBusy &&
    !isRevisionConflict &&
    (!requiresDestructiveConfirm || destructiveConfirmed) &&
    (!requiresBothConfirm || bothVariantsConfirmed);

  const handleApply = async () => {
    if (!canApply) {
      return;
    }
    setApplyError(null);
    try {
      await onConfirmApply(review);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudieron guardar los cambios validados en IndexedDB.';
      if (
        /proyecto cambió desde que se generó|proyecto fue modificado en otra sesión/i.test(
          message,
        )
      ) {
        setIsRevisionConflict(true);
      }
      setApplyError(message);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="diff-review-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-2 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#2A2A30] bg-[#111113] text-[#F5F5F5] shadow-2xl">
        {/* Cabecera */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#242428] bg-[#0B0B0D] px-4 py-3">
          <div className="min-w-0">
            <h2
              id="diff-review-title"
              className="text-sm font-semibold text-[#F5F5F5] sm:text-base"
            >
              Revisar Unified Diff antes de aplicar
            </h2>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Objetivo:{' '}
              <strong className="font-medium text-[#F5F5F5]">
                {targetVersion === 'both'
                  ? 'Diseño A y Diseño B'
                  : `Diseño ${targetVersion}`}
              </strong>{' '}
              · Modelo:{' '}
              <strong className="font-medium text-[#F5F5F5]">
                {response.modelUsed}
              </strong>
              {response.failoverUsed && ' (con failover automático)'}
            </p>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={onCloseWithoutDiscard}
            aria-label="Cerrar revisión sin descartar"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#242428] bg-[#141417] text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5] disabled:opacity-60"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </header>

        {/* Cuerpo con desplazamiento */}
        <div className="studio-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 sm:px-4">
          {/* Transparencia: archivos enviados, consumo y tamaño proyectado */}
          <section
            aria-label="Resumen de transparencia y validación"
            className="rounded-lg border border-[#242428] bg-[#0B0B0D] p-3 text-xs"
          >
            <p className="font-medium text-[#F5F5F5]">{response.summary}</p>
            <div className="mt-2 grid grid-cols-1 gap-1.5 text-[11px] text-[#A1A1AA] sm:grid-cols-2">
              <p>
                Archivos enviados al backend:{' '}
                <span className="text-[#E4E4E7]">
                  {response.sentFiles.length > 0
                    ? response.sentFiles.join(', ')
                    : 'Proyecto en blanco (creación desde cero)'}
                </span>
              </p>
              <p className="tabular-nums">
                Tokens: {response.usage.inputTokens.toLocaleString('es-ES')} ent.
                / {response.usage.outputTokens.toLocaleString('es-ES')} sal. ·
                Proyecto: {formatBytes(bundle.projectedProjectBytes)} / 50 MB
              </p>
            </div>

            {response.quota.warning80Reached && (
              <div
                role="status"
                className="mt-2 flex items-start gap-2 rounded-md border border-[#F59E0B]/60 bg-[#1B1712] px-2.5 py-1.5 text-[11px] text-[#FDE68A]"
              >
                <AlertTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                <span>
                  Advertencia de cuota diaria: se ha utilizado el{' '}
                  {response.quota.usagePercent}% de 500.000 tokens diarios.
                </span>
              </div>
            )}

            {bundle.storageWarning40MB && !bundle.exceedsLimit50MB && (
              <div
                role="status"
                className="mt-2 flex items-start gap-2 rounded-md border border-[#F59E0B]/60 bg-[#1B1712] px-2.5 py-1.5 text-[11px] text-[#FDE68A]"
              >
                <AlertTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                <span>
                  Advertencia de almacenamiento: el proyecto alcanzará{' '}
                  {formatBytes(bundle.projectedProjectBytes)} (umbral de aviso
                  40 MB).
                </span>
              </div>
            )}
          </section>

          {/* Errores globales o validación sobre copia temporal */}
          {(!bundle.valid || bundle.globalErrors.length > 0) && (
            <section
              role="alert"
              className="rounded-lg border border-[#FF3B3B] bg-[#1A1012] p-3 text-xs text-[#FECACA]"
            >
              <div className="flex items-center gap-2 font-semibold text-[#F5F5F5]">
                <AlertTriangleIcon className="h-4 w-4 shrink-0 text-[#FF3B3B]" />
                <span>Validación fallida sobre copia temporal</span>
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {bundle.globalErrors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
                {bundle.variantPatches.flatMap((vp) =>
                  vp.validationErrors.map((err) => (
                    <li key={`${vp.versionId}-${err}`}>
                      Diseño {vp.versionId}: {err}
                    </li>
                  )),
                )}
              </ul>
              <p className="mt-2 text-[11px] text-[#E4E4E7]">
                Por seguridad, no se guardó nada porque el bloque propuesto por el modelo no coincidió exactamente con las líneas actuales del archivo. Puedes regenerar la propuesta para que vuelva a calcular el cambio exacto.
              </p>
              {onRegeneratePatch && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onRegeneratePatch(review)}
                  className="mt-2.5 inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#FF3B3B] bg-[#261619] px-3 text-xs font-medium text-[#F5F5F5] transition-colors hover:bg-[#341D21] disabled:opacity-60"
                >
                  Regenerar propuesta
                </button>
              )}
            </section>
          )}

          {/* Detector destructivo */}
          {requiresDestructiveConfirm && (
            <section
              role="alert"
              aria-label="Alerta de modificaciones destructivas"
              className="rounded-lg border border-[#FF3B3B] bg-[#191113] p-3 text-xs"
            >
              <div className="flex items-start gap-2">
                <ShieldAlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#FF3B3B]" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#F5F5F5]">
                    Se detectaron modificaciones destructivas o sensibles
                  </p>
                  <ul className="mt-1.5 space-y-1.5 text-[#E4E4E7]">
                    {bundle.variantPatches.flatMap((vp) =>
                      vp.destructive.findings.map((finding, idx) => (
                        <li
                          key={`${vp.versionId}-${finding.code}-${finding.filePath}-${idx}`}
                          className="rounded border border-[#3B2125] bg-[#110C0E] px-2.5 py-1.5"
                        >
                          <span className="font-medium text-[#F5F5F5]">
                            [Diseño {vp.versionId}] {finding.title}
                          </span>{' '}
                          <span className="text-[#A1A1AA]">
                            ({finding.filePath})
                          </span>
                          <p className="mt-0.5 text-[11px] text-[#D4D4D8]">
                            {finding.detail}
                          </p>
                        </li>
                      )),
                    )}
                  </ul>

                  <label className="mt-2.5 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-[#3B2125] bg-[#110C0E] px-3 py-2 text-xs text-[#F5F5F5]">
                    <input
                      type="checkbox"
                      checked={destructiveConfirmed}
                      onChange={(e) =>
                        setDestructiveConfirmed(e.target.checked)
                      }
                      className="h-4 w-4 shrink-0 accent-[#FF3B3B]"
                    />
                    <span>
                      Entiendo los riesgos detectados y confirmo aplicar estas
                      modificaciones destructivas.
                    </span>
                  </label>
                </div>
              </div>
            </section>
          )}

          {/* Confirmación explícita al modificar A y B juntos */}
          {requiresBothConfirm && (
            <section
              aria-label="Confirmación obligatoria para editar Diseño A y Diseño B"
              className="rounded-lg border border-[#F59E0B]/60 bg-[#1B1712] p-3 text-xs"
            >
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[#F5F5F5]">
                <input
                  type="checkbox"
                  checked={bothVariantsConfirmed}
                  onChange={(e) => setBothVariantsConfirmed(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[#FF3B3B]"
                />
                <span>
                  Confirmo aplicar parches independientes en{' '}
                  <strong>Diseño A y Diseño B</strong> y guardar un checkpoint en
                  cada variante.
                </span>
              </label>
            </section>
          )}

          {/* Visor Unified Diff por variante y archivo */}
          {bundle.variantPatches.map((vp) => (
            <section
              key={vp.versionId}
              aria-label={`Unified Diff para Diseño ${vp.versionId}`}
              className="space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#F5F5F5]">
                  Diseño {vp.versionId}
                </h3>
                {vp.validationErrors.length === 0 &&
                  vp.validationChecksPassed.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#86EFAC]">
                      <CheckIcon className="h-3.5 w-3.5" />
                      <span>
                        Validación previa superada (
                        {vp.validationChecksPassed.length} comprobaciones)
                      </span>
                    </span>
                  )}
              </div>

              {vp.patches.length === 0 ? (
                <div className="rounded-lg border border-[#242428] bg-[#0B0B0D] p-3 font-mono text-[11px] text-[#A1A1AA]">
                  <pre className="overflow-x-auto whitespace-pre-wrap">
                    {response.patches.find((p) => p.versionId === vp.versionId)
                      ?.unifiedDiff ?? '(sin diff disponible)'}
                  </pre>
                </div>
              ) : (
                vp.patches.map((filePatch) => (
                  <article
                    key={`${vp.versionId}-${filePatch.targetPath}`}
                    className="overflow-hidden rounded-lg border border-[#242428] bg-[#08080A]"
                  >
                    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242428] bg-[#141417] px-3 py-2 text-xs">
                      <span className="min-w-0 truncate font-mono font-medium text-[#F5F5F5]">
                        {filePatch.targetPath}
                      </span>
                      <span className="tabular-nums shrink-0 text-[11px] text-[#A1A1AA]">
                        {ACTION_LABEL[filePatch.action]} · +{filePatch.addedLines}{' '}
                        / -{filePatch.removedLines}
                      </span>
                    </header>

                    <div className="studio-scrollbar overflow-x-auto font-mono text-[11px] leading-5">
                      {filePatch.hunks.map((hunk, hunkIdx) => (
                        <div key={`${hunk.header}-${hunkIdx}`}>
                          <div className="border-y border-[#1E1E22] bg-[#121318] px-3 py-1 text-[#93C5FD]">
                            {hunk.header}
                          </div>
                          {hunk.lines.map((line, lineIdx) => {
                            const rowStyle =
                              line.kind === 'add'
                                ? 'bg-[#0F2417] text-[#BBF7D0]'
                                : line.kind === 'remove'
                                  ? 'bg-[#2A1215] text-[#FECACA]'
                                  : 'bg-[#08080A] text-[#D4D4D8]';
                            const symbol =
                              line.kind === 'add'
                                ? '+'
                                : line.kind === 'remove'
                                  ? '-'
                                  : ' ';
                            const markerLabel =
                              line.kind === 'add'
                                ? 'Añadida'
                                : line.kind === 'remove'
                                  ? 'Eliminada'
                                  : 'Contexto';

                            return (
                              <div
                                key={`${hunkIdx}-${lineIdx}`}
                                className={`flex min-w-max items-stretch px-2 ${rowStyle}`}
                              >
                                <span
                                  aria-label={markerLabel}
                                  className="inline-block w-5 shrink-0 select-none text-center font-bold"
                                >
                                  {symbol}
                                </span>
                                <span className="tabular-nums mr-2 inline-block w-9 shrink-0 select-none text-right text-[10px] text-[#A1A1AA]">
                                  {line.kind === 'add'
                                    ? line.newLineNumber ?? ''
                                    : line.oldLineNumber ?? ''}
                                </span>
                                <span className="whitespace-pre pr-4">
                                  {line.content}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </article>
                ))
              )}
            </section>
          ))}

          {applyError && (
            <div
              role="alert"
              className="rounded-lg border border-[#FF3B3B] bg-[#1A1012] px-3 py-2 text-xs text-[#FECACA]"
            >
              {applyError}
            </div>
          )}
        </div>

        {/* Acciones de cierre o aplicación */}
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#242428] bg-[#0B0B0D] px-4 py-3">
          <button
            type="button"
            disabled={isBusy}
            onClick={onDiscard}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#242428] bg-[#141417] px-3.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#A1A1AA] hover:text-[#F5F5F5] disabled:opacity-60"
          >
            Descartar propuesta
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCloseWithoutDiscard}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#242428] bg-[#141417] px-3.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-[#A1A1AA] disabled:opacity-60"
          >
            Revisar luego
          </button>
          <button
            type="button"
            disabled={!canApply}
            onClick={() => void handleApply()}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-4 text-xs font-semibold text-[#F5F5F5] transition-colors hover:bg-[#27272C] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckIcon className="h-4 w-4 text-[#FF3B3B]" />
            <span>
              {isBusy
                ? 'Guardando checkpoint...'
                : isRevisionConflict
                  ? 'Propuesta obsoleta'
                  : 'Aplicar y guardar checkpoint'}
            </span>
          </button>
        </footer>
      </div>
    </div>
  );
}
