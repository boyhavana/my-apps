import { History, RotateCcw, Trash2 } from 'lucide-react';
import type { OperationHistoryEntry } from '../types';
import { formatBytes } from '../utils/fileEngine';

interface HistoryViewProps {
  entries: OperationHistoryEntry[];
  onUndo: (entryId: string) => void;
  onClearHistory: () => void;
}

const TYPE_LABEL: Record<OperationHistoryEntry['type'], string> = {
  delete_duplicates: 'Duplicados a cuarentena',
  delete_junk: 'Temporales a cuarentena',
  delete_file: 'Enviado a cuarentena',
  organize: 'Organización aplicada',
  rename: 'Renombrado',
  restore: 'Restauración',
  purge_quarantine: 'Eliminación definitiva',
  rule: 'Regla automática',
  auto_consolidate: 'Consolidación automática',
};

export function HistoryView({ entries, onUndo, onClearHistory }: HistoryViewProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-semibold text-ink">
            Historial y recuperación
          </h2>
          <p className="text-xs text-ink-subtle">
            Todas las operaciones de cuarentena y movimiento son reversibles desde este registro.
          </p>
        </div>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="px-3 py-1.5 text-xs font-medium text-ink-subtle hover:text-danger border border-line rounded-md bg-surface flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Vaciar registro
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="bg-surface border border-line rounded-lg px-6 py-16 text-center">
          <History className="w-9 h-9 text-ink-subtle mx-auto mb-3 opacity-60" strokeWidth={1.5} />
          <p className="text-sm font-semibold text-ink">Sin operaciones todavía</p>
          <p className="text-xs text-ink-subtle mt-1">
            Cuando envíes duplicados a cuarentena, organices carpetas o renombres archivos, podrás revertirlo aquí.
          </p>
        </div>
      ) : (
        <div className="bg-surface border border-line rounded-lg overflow-hidden divide-y divide-line-soft">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink">
                  {entry.description}
                </div>
                <div className="mt-0.5 text-xs text-ink-subtle tabular-nums">
                  {TYPE_LABEL[entry.type] ?? entry.type}
                  {' · '}
                  {new Date(entry.timestamp).toLocaleString('es-ES', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {' · '}
                  {entry.affectedCount} {entry.affectedCount === 1 ? 'archivo' : 'archivos'}
                  {entry.bytesFreed > 0 ? ` · ${formatBytes(entry.bytesFreed)}` : ''}
                  {entry.appliedToDisk ? ' · Aplicado en disco' : ' · Vista previa'}
                  {entry.undone ? ' · Revertido' : ''}
                </div>
              </div>
              {entry.undoPayload && !entry.undone && (
                <button
                  type="button"
                  onClick={() => onUndo(entry.id)}
                  className="px-3 py-1.5 text-xs font-medium text-accent bg-accent-soft hover:opacity-90 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Deshacer
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
