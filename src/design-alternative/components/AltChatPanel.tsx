import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { AITargetVersion, AltChatMessage } from '../types';
import { QUICK_PROMPT_SUGGESTIONS } from '../data/sampleStudioData';
import { AlertTriangleIcon, SendIcon } from './AltIcons';

interface AltChatPanelProps {
  messages: AltChatMessage[];
  targetVersion: AITargetVersion;
  compact?: boolean;
  onChangeTargetVersion: (next: AITargetVersion) => void;
  onSendMessage: (content: string, target: AITargetVersion) => void;
}

const TARGET_OPTIONS: ReadonlyArray<{
  value: AITargetVersion;
  label: string;
}> = [
  { value: 'A', label: 'A' },
  { value: 'B', label: 'B' },
  { value: 'both', label: 'Ambas' },
];

export function AltChatPanel({
  messages,
  targetVersion,
  compact = false,
  onChangeTargetVersion,
  onSendMessage,
}: AltChatPanelProps) {
  const [draft, setDraft] = useState<string>('');
  const [confirmBoth, setConfirmBoth] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);

  const submitPrompt = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setNotice('Escribe una instrucción de diseño antes de enviar.');
      return;
    }
    if (targetVersion === 'both' && !confirmBoth) {
      setNotice(
        'Confirma primero que deseas aplicar la instrucción en ambas variantes (A y B).',
      );
      return;
    }

    onSendMessage(trimmed, targetVersion);
    setDraft('');
    setConfirmBoth(false);
    setNotice(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitPrompt();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitPrompt();
    }
  };

  return (
    <section
      aria-label="Panel conversacional del agente de diseño"
      className="flex min-h-0 flex-1 flex-col bg-[#121214]"
    >
      {/* Cabecera limpia de conversación */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-[#242428] ${
          compact ? 'px-3 py-2' : 'px-4 py-3'
        }`}
      >
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-[#F5F5F5]">
            Agente de diseño
          </h2>
          {!compact && (
            <p className="text-xs text-[#A1A1AA]">
              Simulación visual · Sin Gemini activo
            </p>
          )}
        </div>

        <div
          className="inline-flex rounded-lg border border-[#242428] bg-[#09090B] p-0.5"
          role="group"
          aria-label="Seleccionar variante objetivo del agente"
        >
          {TARGET_OPTIONS.map((opt) => {
            const active = targetVersion === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChangeTargetVersion(opt.value);
                  setConfirmBoth(false);
                  setNotice(null);
                }}
                aria-pressed={active}
                className={`min-h-[36px] min-w-[44px] whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border border-[#FF3B3B] bg-[#1C1C20] text-[#F5F5F5]'
                    : 'border border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Confirmación explícita cuando se selecciona Ambas */}
      {targetVersion === 'both' && (
        <div
          role="alert"
          className="border-b border-[#242428] bg-[#1A1712] px-4 py-2.5 text-xs text-[#F5F5F5]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <div className="flex-1">
              <p className="font-medium">Edición simultánea en Diseño A y B</p>
              <label className="mt-1.5 flex min-h-[36px] cursor-pointer items-center gap-2 text-[#D4D4D8]">
                <input
                  type="checkbox"
                  checked={confirmBoth}
                  onChange={(event) => {
                    setConfirmBoth(event.target.checked);
                    if (event.target.checked) {
                      setNotice(null);
                    }
                  }}
                  className="h-4 w-4 accent-[#FF3B3B]"
                />
                <span>Confirmo modificar ambas variantes</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Historial de mensajes */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Historial de mensajes con el agente"
        className={`studio-scrollbar min-h-0 flex-1 overflow-y-auto ${
          compact ? 'space-y-2.5 p-3' : 'space-y-4 p-4'
        }`}
      >
        {messages.map((message) => {
          const isUser = message.role === 'user';
          const targetText =
            message.targetVersion === 'both'
              ? 'A + B'
              : `Diseño ${message.targetVersion}`;

          return (
            <article
              key={message.id}
              className={`rounded-xl border p-3 text-sm ${
                isUser
                  ? 'ml-4 border-[#323238] bg-[#1C1C20] text-[#F5F5F5]'
                  : 'border-[#242428] bg-[#0B0B0D] text-[#F5F5F5]'
              }`}
            >
              <header className="mb-1.5 flex items-center justify-between gap-2 text-xs text-[#A1A1AA]">
                <span className="font-medium text-[#F5F5F5]">
                  {isUser ? 'Tú' : 'Agente Studio'}
                </span>
                <span className="tabular-nums">
                  {targetText} · {message.timestamp}
                </span>
              </header>

              <p className="text-[13px] leading-relaxed text-[#E4E4E7]">
                {message.content}
              </p>

              {message.diffPreview && !compact && (
                <div className="mt-2.5 overflow-hidden rounded-lg border border-[#242428] bg-[#080808] text-xs">
                  <div className="flex items-center justify-between border-b border-[#242428] px-2.5 py-1.5 text-[#A1A1AA]">
                    <span className="font-medium text-[#F5F5F5]">
                      {message.diffPreview.file}
                    </span>
                    <span className="tabular-nums">
                      {message.diffPreview.summary}
                    </span>
                  </div>
                  <pre className="overflow-x-auto px-2.5 py-2 font-mono text-[11px] leading-5">
                    {message.diffPreview.lines.map((line, index) => (
                      <div
                        key={index}
                        className={
                          line.kind === 'add'
                            ? 'text-[#22C55E]'
                            : line.kind === 'del'
                              ? 'text-[#EF4444]'
                              : 'text-[#A1A1AA]'
                        }
                      >
                        {line.text}
                      </div>
                    ))}
                  </pre>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Sugerencias rápidas y compositor inferior */}
      <form
        onSubmit={handleSubmit}
        className={`border-t border-[#242428] bg-[#121214] ${
          compact ? 'p-2.5' : 'p-3.5'
        }`}
      >
        {!compact && (
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {QUICK_PROMPT_SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => {
                  setDraft(suggestion);
                  setNotice(null);
                }}
                className="truncate rounded-md border border-[#242428] bg-[#0B0B0D] px-2.5 py-1.5 text-left text-xs text-[#A1A1AA] transition-colors hover:border-[#3A3A40] hover:text-[#F5F5F5]"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2 rounded-lg border border-[#F59E0B] bg-[#1C1C20] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
          >
            {notice}
          </div>
        )}

        <div className="flex items-end gap-2">
          <label htmlFor="alt-chat-composer" className="sr-only">
            Instrucción para el agente de diseño
          </label>
          <textarea
            id="alt-chat-composer"
            rows={compact ? 1 : 2}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (notice) {
                setNotice(null);
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              targetVersion === 'both'
                ? 'Instrucción para A y B...'
                : `Instrucción para Diseño ${targetVersion}...`
            }
            className="min-h-[44px] flex-1 resize-none rounded-lg border border-[#242428] bg-[#080808] px-3 py-2 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
          />
          <button
            type="submit"
            aria-label="Enviar instrucción en el prototipo"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#FF3B3B] bg-[#1C1C20] px-3 text-xs font-medium text-[#F5F5F5] transition-colors hover:bg-[#27272C]"
          >
            <SendIcon className="h-4 w-4" />
            {!compact && <span>Enviar</span>}
          </button>
        </div>
      </form>
    </section>
  );
}
