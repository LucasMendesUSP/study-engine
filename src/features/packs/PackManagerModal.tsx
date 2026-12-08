import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  deleteCustomPack,
  importCustomPackJson,
  listAvailablePacks,
  type EmbeddedPackDescriptor,
  type PackListingItem,
} from '../../core/db';

export interface PackManagerModalProps {
  isOpen: boolean;
  activePackId: string;
  embeddedPacks: EmbeddedPackDescriptor[];
  onClose: () => void;
  onSelectPack: (packId: string) => Promise<void> | void;
}

function parseErrorMessages(error: unknown): string[] {
  const raw = error instanceof Error ? error.message : 'Erro desconhecido ao importar pacote.';
  const lines = raw
    .split('\n')
    .map((line) => line.replace(/^\s*-\s*/, '').trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? lines : [raw];
}

export function PackManagerModal({
  isOpen,
  activePackId,
  embeddedPacks,
  onClose,
  onSelectPack,
}: PackManagerModalProps) {
  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [packs, setPacks] = useState<PackListingItem[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [busyPackId, setBusyPackId] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshPacks = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const items = await listAvailablePacks(embeddedPacks);
      setPacks(items);
    } catch (err) {
      setValidationErrors(parseErrorMessages(err));
    } finally {
      setIsLoadingList(false);
    }
  }, [embeddedPacks]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setValidationErrors([]);
    setStatusMessage(null);
    void refreshPacks();
  }, [isOpen, refreshPacks]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleActivatePack = async (packId: string) => {
    setBusyPackId(packId);
    setValidationErrors([]);
    setStatusMessage(null);
    try {
      await onSelectPack(packId);
      onClose();
    } catch (err) {
      setValidationErrors(parseErrorMessages(err));
    } finally {
      setBusyPackId(null);
    }
  };

  const handleDeleteCustomPack = async (packId: string) => {
    setBusyPackId(packId);
    setValidationErrors([]);
    setStatusMessage(null);
    try {
      await deleteCustomPack(packId);
      const updatedList = await listAvailablePacks(embeddedPacks);
      setPacks(updatedList);

      if (packId === activePackId) {
        const fallback = updatedList[0]?.packId;
        if (fallback) {
          await onSelectPack(fallback);
        }
      }
      setStatusMessage('Pacote customizado removido.');
    } catch (err) {
      setValidationErrors(parseErrorMessages(err));
    } finally {
      setBusyPackId(null);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    setIsImporting(true);
    setValidationErrors([]);
    setStatusMessage(null);

    try {
      const text = await file.text();
      const imported = await importCustomPackJson(text);
      await refreshPacks();
      await onSelectPack(imported.config.packId);
      onClose();
    } catch (err) {
      setValidationErrors(parseErrorMessages(err));
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:rounded-3xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-slate-900">
              Pacotes de Estudo
            </h2>
            <p className="text-xs text-slate-600">
              Alterne entre domínios ou importe um arquivo .json
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar gerenciador de pacotes"
            className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 active:scale-[0.98]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              className="h-5 w-5"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe">
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                void handleFileChange(event);
              }}
              className="sr-only"
              aria-label="Importar pacote de domínio em JSON"
            />
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-900 bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 active:scale-[0.99] disabled:opacity-60"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                className="h-5 w-5"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"
                />
              </svg>
              <span>{isImporting ? 'Validando pacote...' : 'Importar pacote (.json)'}</span>
            </button>
          </div>

          {validationErrors.length > 0 ? (
            <div
              role="alert"
              className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-900"
            >
              <p className="font-semibold">Falha na validação do pacote:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed">
                {validationErrors.map((errMsg, index) => (
                  <li key={`${index}-${errMsg}`}>{errMsg}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {statusMessage ? (
            <div
              role="status"
              className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900"
            >
              {statusMessage}
            </div>
          ) : null}

          <section aria-label="Lista de pacotes disponíveis" className="space-y-2.5">
            {isLoadingList ? (
              <p className="py-6 text-center text-sm text-slate-600">Carregando pacotes...</p>
            ) : packs.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-600">
                Nenhum pacote disponível.
              </p>
            ) : (
              packs.map((pack) => {
                const isActive = pack.packId === activePackId;
                const isBusy = busyPackId === pack.packId;
                const canDelete = pack.source === 'custom' && (packs.length > 1 || !isActive);

                return (
                  <div
                    key={pack.packId}
                    className={`rounded-2xl border p-3.5 transition ${
                      isActive
                        ? 'border-slate-900 bg-slate-50 shadow-sm'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-sm font-bold text-slate-900">
                            {pack.title}
                          </h3>
                          {isActive ? (
                            <span className="inline-flex items-center rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                              Ativo
                            </span>
                          ) : null}
                          <span className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {pack.source === 'custom' ? 'Local' : 'Embutido'}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-slate-600">
                          {pack.packId} · v{pack.version}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isActive || isBusy}
                        onClick={() => {
                          void handleActivatePack(pack.packId);
                        }}
                        className={`flex min-h-[48px] flex-1 items-center justify-center rounded-2xl px-4 text-sm font-semibold transition ${
                          isActive
                            ? 'cursor-default border border-slate-200 bg-slate-100 text-slate-500'
                            : 'border border-slate-900 bg-slate-900 text-white hover:bg-slate-800 active:scale-[0.99] disabled:opacity-60'
                        }`}
                      >
                        {isActive ? 'Selecionado' : isBusy ? 'Carregando...' : 'Ativar'}
                      </button>

                      {pack.source === 'custom' ? (
                        <button
                          type="button"
                          disabled={!canDelete || isBusy}
                          onClick={() => {
                            void handleDeleteCustomPack(pack.packId);
                          }}
                          aria-label={`Excluir pacote ${pack.title}`}
                          className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-2xl border border-red-200 bg-red-50 px-3 text-red-700 transition hover:bg-red-100 active:scale-[0.98] disabled:opacity-40"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            className="h-5 w-5"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6h12Z"
                            />
                          </svg>
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
