import { useState } from 'react';
import { Check, Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showHint, setShowHint] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <div className="flex items-center gap-2 text-xs font-medium text-ok">
        <Check className="w-4 h-4 shrink-0" />
        <span>Instalada como app de escritorio</span>
      </div>
    );
  }

  const handleClick = async () => {
    if (isInstallable) {
      await promptInstall();
      return;
    }
    setShowHint(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'w-full h-8 px-2.5 bg-surface-hover hover:bg-accent-soft border border-line text-ink hover:text-accent text-[11px] font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer'
            : 'h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'Instalar en Windows' : 'Instalar OrdenaIA en Windows'}</span>
      </button>

      {showHint && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cómo instalar OrdenaIA"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-line rounded-lg max-w-sm w-full p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-display font-semibold text-ink">
                Instalar OrdenaIA como app
              </h3>
              <button
                type="button"
                onClick={() => setShowHint(false)}
                aria-label="Cerrar instrucciones"
                className="p-1 text-ink-subtle hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <p className="text-xs text-ink-muted leading-relaxed">
                Toca el icono <Share className="inline w-3.5 h-3.5 mx-0.5 text-accent" /> <strong className="text-ink">Compartir</strong> en Safari y selecciona <strong className="text-ink">Añadir a la pantalla de inicio</strong>.
              </p>
            ) : (
              <p className="text-xs text-ink-muted leading-relaxed">
                En Microsoft Edge o Google Chrome en Windows, abre el menú del navegador (<strong className="text-ink">⋮</strong> o <strong className="text-ink">⋯</strong>) y selecciona <strong className="text-ink">Aplicaciones → Instalar OrdenaIA</strong> para anclarla a la barra de tareas.
              </p>
            )}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowHint(false)}
                className="h-8 px-3.5 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
