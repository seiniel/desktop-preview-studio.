import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { AITargetVersion, ChatMessage } from '../types/studio';
import { AlertTriangleIcon, InfoIcon, SendIcon } from './Icons';

interface AIChatPanelProps {
  messages: ChatMessage[];
  targetVersion: AITargetVersion;
  onChangeTargetVersion: (target: AITargetVersion) => void;
  onSendMessage: (content: string, target: AITargetVersion) => void;
}

const TARGET_OPTIONS: ReadonlyArray<{
  value: AITargetVersion;
  label: string;
}> = [
  { value: 'A', label: 'Diseño A' },
  { value: 'B', label: 'Diseño B' },
  { value: 'both', label: 'Ambas (A + B)' },
];

function formatTargetLabel(target: AITargetVersion): string {
  if (target === 'both') {
    return 'Ambas (A + B)';
  }
  return `Diseño ${target}`;
}

export function AIChatPanel({
  messages,
  targetVersion,
  onChangeTargetVersion,
  onSendMessage,
}: AIChatPanelProps) {
  const [draft, setDraft] = useState<string>('');
  const [bothConfirmed, setBothConfirmed] = useState<boolean>(false);
  const [validationNotice, setValidationNotice] = useState<string | null>(null);

  const handleSelectTarget = (next: AITargetVersion) => {
    onChangeTargetVersion(next);
    setBothConfirmed(false);
    setValidationNotice(null);
  };

  const submitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setValidationNotice('Escribe una instrucción antes de enviar.');
      return;
    }

    if (targetVersion === 'both' && !bothConfirmed) {
      setValidationNotice(
        'Confirma explícitamente antes de enviar una instrucción para ambas variantes (A y B).',
      );
      return;
    }

    onSendMessage(trimmed, targetVersion);
    setDraft('');
    setBothConfirmed(false);
    setValidationNotice(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitDraft();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitDraft();
    }
  };

  return (
    <section
      aria-label="Chat conversacional con agente de diseño"
      className="flex min-h-0 flex-1 flex-col bg-[#151515]"
    >
      <div className="border-b border-[#2A2A2A] px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">
            Agente de diseño IA
          </h2>
          <span className="text-xs text-[#A1A1AA]">
            Gemini API sin conectar (Fase 5)
          </span>
        </div>

        <div
          className="mt-2 flex items-start gap-2 rounded-lg border border-[#2A2A2A] bg-[#080808] p-2.5 text-xs text-[#A1A1AA]"
          role="note"
        >
          <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#F5F5F5]" />
          <p>
            En esta Fase 1 la interfaz conversacional y la selección A/B están
            activas, pero no se ejecutan llamadas a Gemini ni ediciones Unified
            Diff todavía.
          </p>
        </div>

        <div className="mt-2.5">
          <div className="mb-1.5 text-xs font-medium text-[#A1A1AA]">
            Variante objetivo:
          </div>
          <div
            className="grid grid-cols-3 gap-1.5"
            role="group"
            aria-label="Variante objetivo del agente de diseño"
          >
            {TARGET_OPTIONS.map((option) => {
              const selected = targetVersion === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleSelectTarget(option.value)}
                  aria-pressed={selected}
                  className={`min-h-[44px] rounded-lg border px-2 text-xs font-medium transition-colors ${
                    selected
                      ? 'border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                      : 'border-[#2A2A2A] bg-[#080808] text-[#A1A1AA] hover:border-[#A1A1AA] hover:text-[#F5F5F5]'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {targetVersion === 'both' && (
          <div
            className="mt-2.5 rounded-lg border border-[#F59E0B] bg-[#202020] p-2.5 text-xs text-[#F5F5F5]"
            role="alert"
          >
            <div className="flex items-start gap-2">
              <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              <div>
                <p className="font-medium">
                  Confirmación obligatoria para editar A y B
                </p>
                <p className="mt-0.5 text-[#A1A1AA]">
                  Modificar ambas variantes a la vez requiere confirmación
                  explícita antes de enviar.
                </p>
              </div>
            </div>
            <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-[#2A2A2A] bg-[#151515] px-2.5">
              <input
                type="checkbox"
                checked={bothConfirmed}
                onChange={(event) => {
                  setBothConfirmed(event.target.checked);
                  if (event.target.checked) {
                    setValidationNotice(null);
                  }
                }}
                className="h-4 w-4 accent-[#FF3B3B]"
              />
              <span>Confirmo aplicar la instrucción sobre A y B</span>
            </label>
          </div>
        )}
      </div>

      <div
        role="log"
        aria-live="polite"
        aria-label="Historial de conversación con el agente"
        className="studio-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4"
      >
        {messages.map((message) => {
          const isUser = message.role === 'user';
          return (
            <article
              key={message.id}
              className={`rounded-xl border p-3 text-sm ${
                isUser
                  ? 'ml-4 border-[#FF3B3B] bg-[#202020] text-[#F5F5F5]'
                  : 'mr-4 border-[#2A2A2A] bg-[#080808] text-[#F5F5F5]'
              }`}
            >
              <header className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#A1A1AA]">
                <span className="font-medium text-[#F5F5F5]">
                  {isUser ? 'Tú' : 'Agente Studio'}
                </span>
                <span className="tabular-nums">
                  Objetivo: {formatTargetLabel(message.targetVersion)} ·{' '}
                  {message.timestamp}
                </span>
              </header>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#F5F5F5]">
                {message.content}
              </p>
            </article>
          );
        })}
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-[#2A2A2A] bg-[#151515] p-3 sm:p-4"
      >
        {validationNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2 rounded-lg border border-[#F59E0B] bg-[#202020] px-3 py-2 text-xs text-[#F5F5F5]"
          >
            {validationNotice}
          </div>
        )}

        <label
          htmlFor="studio-chat-input"
          className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
        >
          Instrucción para {formatTargetLabel(targetVersion)}
        </label>

        <div className="flex items-end gap-2">
          <textarea
            id="studio-chat-input"
            rows={2}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (validationNotice) {
                setValidationNotice(null);
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder="Describe el cambio visual o estructural que quieres preparar..."
            className="min-h-[48px] flex-1 resize-none rounded-lg border border-[#2A2A2A] bg-[#080808] px-3 py-2 text-sm text-[#F5F5F5] placeholder:text-[#A1A1AA]"
          />
          <button
            type="submit"
            aria-label={`Enviar instrucción para ${formatTargetLabel(targetVersion)}`}
            className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#FF3B3B] bg-[#202020] px-3.5 text-sm font-medium text-[#F5F5F5] transition-colors hover:bg-[#2A2A2A]"
          >
            <SendIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Enviar</span>
          </button>
        </div>
      </form>
    </section>
  );
}
