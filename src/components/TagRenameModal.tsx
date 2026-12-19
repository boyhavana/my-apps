import { useMemo, useState } from 'react';
import { Tag, X } from 'lucide-react';
import type { WorkspaceFile } from '../types';
import { previewBulkRenameTemplate, RENAME_TEMPLATE_PRESETS } from '../utils/renameTemplates';

interface TagRenameModalProps {
  open: boolean;
  files: WorkspaceFile[];
  onClose: () => void;
  onApply: (renames: Array<{ fileId: string; newName: string }>) => Promise<void> | void;
}

const TOKEN_CHIPS = [
  '{artista}',
  '{titulo}',
  '{album}',
  '{anio}',
  '{camara}',
  '{fecha}',
  '{categoria}',
  '{nombre}',
  '{num}',
];

export function TagRenameModal({ open, files, onClose, onApply }: TagRenameModalProps) {
  const [template, setTemplate] = useState<string>('{artista} - {titulo}');
  const [applying, setApplying] = useState(false);

  const previews = useMemo(
    () => previewBulkRenameTemplate(files, template),
    [files, template]
  );

  const changedCount = useMemo(
    () => previews.filter((p) => p.currentName !== p.newName).length,
    [previews]
  );

  if (!open || files.length === 0) return null;

  const handleApply = async () => {
    setApplying(true);
    try {
      const updates = previews
        .filter((p) => p.currentName !== p.newName)
        .map(({ fileId, newName }) => ({ fileId, newName }));
      await onApply(updates);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-rename-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    >
      <div className="bg-surface border border-line rounded-lg w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-accent" />
            <h3 id="tag-rename-title" className="text-base font-display font-semibold text-ink">
              Renombrar con etiquetas ({files.length} {files.length === 1 ? 'archivo' : 'archivos'})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar renombrado con etiquetas"
            className="p-1.5 text-ink-subtle hover:text-ink rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {/* Preset selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {RENAME_TEMPLATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setTemplate(preset.template)}
                className={`text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                  template === preset.template
                    ? 'border-accent bg-accent-soft'
                    : 'border-line bg-surface hover:bg-surface-hover'
                }`}
              >
                <div className="text-xs font-semibold text-ink">{preset.label}</div>
                <div className="text-[11px] font-mono text-ink-subtle mt-0.5">{preset.template}</div>
              </button>
            ))}
          </div>

          {/* Custom template input */}
          <div>
            <label htmlFor="tag-template-input" className="block text-xs font-medium text-ink-muted mb-1.5">
              Plantilla personalizada (la extensión original se conserva automáticamente)
            </label>
            <input
              id="tag-template-input"
              type="text"
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              placeholder="{artista} - {titulo}"
              className="w-full h-10 px-3 bg-surface border border-line rounded-md text-sm font-mono text-ink outline-none focus:border-accent"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TOKEN_CHIPS.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => setTemplate((prev) => (prev ? `${prev}_${tok}` : tok))}
                  className="px-2 py-1 text-[11px] font-mono bg-surface-subtle hover:bg-surface-hover border border-line rounded text-ink-muted hover:text-ink cursor-pointer"
                >
                  {tok}
                </button>
              ))}
            </div>
          </div>

          {/* Live Preview */}
          <div className="border border-line rounded-md overflow-hidden">
            <div className="px-3.5 py-2 bg-surface-hover border-b border-line text-xs font-medium text-ink-muted flex items-center justify-between">
              <span>Vista previa en tiempo real</span>
              <span className="font-mono tabular-nums">
                {changedCount} {changedCount === 1 ? 'cambio' : 'cambios'}
              </span>
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-line-soft">
              {previews.map((p) => (
                <div key={p.fileId} className="px-3.5 py-2 text-xs grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-3">
                  <span className="text-ink-subtle truncate font-mono">{p.currentName}</span>
                  <span
                    className={`truncate font-mono font-medium ${
                      p.currentName !== p.newName ? 'text-accent' : 'text-ink-muted'
                    }`}
                  >
                    → {p.newName}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-line flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-ink-muted border border-line rounded-md hover:bg-surface-hover cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={changedCount === 0 || applying}
            onClick={() => void handleApply()}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-50 rounded-md cursor-pointer"
          >
            {applying ? 'Aplicando…' : `Aplicar ${changedCount} ${changedCount === 1 ? 'nombre' : 'nombres'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
