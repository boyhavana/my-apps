import { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  Copy,
  Download,
  Eye,
  FolderClock,
  FolderOpen,
  Monitor,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  DuplicateGroup,
  NotificationPermissionState,
  NotificationPreferences,
  OrganizationPlanItem,
  SavedFolderHandleMeta,
  WorkspaceFile,
} from '../types';
import {
  exportPlanAsCsv,
  generatePowerShellPlanScript,
  generatePowerShellUndoScript,
  generateWindowsRegScript,
} from '../utils/fileEngine';
import { triggerDownload } from '../utils/browserFs';
import { PWAInstallButton } from './PWAInstallButton';

interface WindowsIntegrationViewProps {
  rootPath: string;
  onChangeRootPath: (val: string) => void;
  secondaryRootPath?: string | null;
  secondaryFileCount?: number;
  onConnectSecondaryFolder?: () => Promise<void> | void;
  onDisconnectSecondaryFolder?: () => void;
  planItems: OrganizationPlanItem[];
  duplicateGroups: DuplicateGroup[];
  files: WorkspaceFile[];
  hasDiskHandle?: boolean;
  savedFolders: SavedFolderHandleMeta[];
  onReconnectFolder: (id: string) => Promise<void> | void;
  onRemoveSavedFolder: (id: string) => Promise<void> | void;
  isWatchingFolder: boolean;
  onToggleWatchFolder: (val: boolean) => void;
  notificationPermission: NotificationPermissionState;
  notificationPrefs: NotificationPreferences;
  onChangeNotificationPrefs: (next: NotificationPreferences) => void;
  onRequestNotificationPermission: () => Promise<void> | void;
  onSendTestNotification: () => Promise<void> | void;
}

export function WindowsIntegrationView({
  rootPath,
  onChangeRootPath,
  secondaryRootPath = null,
  secondaryFileCount = 0,
  onConnectSecondaryFolder,
  onDisconnectSecondaryFolder,
  planItems,
  duplicateGroups,
  hasDiskHandle = false,
  savedFolders,
  onReconnectFolder,
  onRemoveSavedFolder,
  isWatchingFolder,
  onToggleWatchFolder,
  notificationPermission,
  notificationPrefs,
  onChangeNotificationPrefs,
  onRequestNotificationPermission,
  onSendTestNotification,
}: WindowsIntegrationViewProps) {
  const [dryRun, setDryRun] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const duplicateFilesToTrash = useMemo(() => {
    const out: WorkspaceFile[] = [];
    for (const g of duplicateGroups) {
      for (const f of g.files) {
        if (f.id !== g.keeperId) out.push(f);
      }
    }
    return out;
  }, [duplicateGroups]);

  const appUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const regScript = useMemo(() => generateWindowsRegScript(appUrl), [appUrl]);
  const psScript = useMemo(
    () =>
      generatePowerShellPlanScript({
        rootPath,
        planItems,
        duplicateFilesToTrash,
        dryRun,
      }),
    [rootPath, planItems, duplicateFilesToTrash, dryRun]
  );
  const undoScript = useMemo(() => generatePowerShellUndoScript(rootPath), [rootPath]);

  const duplicateIdSet = useMemo(
    () => new Set(duplicateFilesToTrash.map((f) => f.id)),
    [duplicateFilesToTrash]
  );

  const moveCount = useMemo(
    () =>
      planItems.filter(
        (p) => p.selected && !p.isJunkCandidate && !duplicateIdSet.has(p.fileId)
      ).length,
    [planItems, duplicateIdSet]
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Intro & Windows Root Path */}
      <section className="bg-surface border border-line rounded-lg p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold text-ink">
              Integración nativa con el Explorador de Windows
            </h2>
            <p className="text-xs text-ink-muted mt-1">
              {hasDiskHandle
                ? 'Tienes una carpeta real conectada con permisos de lectura/escritura. Los cambios se aplican directamente en disco con cuarentena reversible.'
                : 'Conecta una carpeta real para aplicar cambios directos en disco, o descarga scripts seguros para el menú contextual y PowerShell.'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-ok font-medium whitespace-nowrap">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Cuarentena antes de borrar</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
          <div>
            <label htmlFor="win-root-path" className="block text-xs font-medium text-ink-muted mb-1.5">
              Ruta de la carpeta en tu PC Windows
            </label>
            <input
              id="win-root-path"
              type="text"
              value={rootPath}
              onChange={(e) => onChangeRootPath(e.target.value)}
              placeholder="C:\Users\TuUsuario\Descargas"
              className="w-full h-10 px-3 bg-surface border border-line rounded-md text-sm font-mono text-ink outline-none focus:border-accent"
            />
          </div>
          <button
            type="button"
            onClick={() =>
              triggerDownload('ordenaia_plan.csv', exportPlanAsCsv(planItems), 'text/csv;charset=utf-8')
            }
            disabled={planItems.length === 0}
            className="h-10 px-4 bg-surface hover:bg-surface-hover disabled:opacity-50 border border-line text-ink text-xs font-medium rounded-md flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Exportar plan CSV
          </button>
        </div>

        <div className="pt-2 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={isWatchingFolder}
              disabled={!hasDiskHandle}
              onChange={(e) => onToggleWatchFolder(e.target.checked)}
              className="w-4 h-4 accent-[#0067C0]"
            />
            <Eye className="w-4 h-4 text-accent shrink-0" />
            <span className={hasDiskHandle ? 'text-ink' : 'text-ink-subtle'}>
              Vigilar carpeta automáticamente (detecta archivos nuevos cada 12 s)
            </span>
          </label>

          <PWAInstallButton />
        </div>
      </section>

      {/* Dual Windows Folder Unification */}
      <section className="bg-surface border border-line rounded-lg p-5 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Unificación dual de carpetas (Carpeta A + Carpeta B)
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Conecta una segunda carpeta de Windows (por ejemplo otro disco o respaldo) para detectar duplicados cruzados y consolidarlos en la carpeta principal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onConnectSecondaryFolder && (
              <button
                type="button"
                onClick={() => void onConnectSecondaryFolder()}
                className="h-9 px-3.5 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {secondaryRootPath ? 'Cambiar 2ª carpeta' : 'Conectar 2ª carpeta de Windows'}
              </button>
            )}
            {secondaryRootPath && onDisconnectSecondaryFolder && (
              <button
                type="button"
                onClick={onDisconnectSecondaryFolder}
                className="h-9 px-3 bg-surface hover:bg-surface-hover border border-line text-ink-muted text-xs font-medium rounded-md whitespace-nowrap cursor-pointer"
              >
                Quitar 2ª carpeta
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line text-xs">
          <div className="bg-surface-subtle border border-line rounded-md px-3 py-2.5">
            <div className="text-[11px] font-medium text-ink-subtle">Carpeta A (Principal)</div>
            <div className="font-mono text-ink truncate mt-0.5" title={rootPath}>
              {rootPath}
            </div>
          </div>
          <div className="bg-surface-subtle border border-line rounded-md px-3 py-2.5">
            <div className="text-[11px] font-medium text-ink-subtle">
              Carpeta B (Secundaria){secondaryRootPath ? ` · ${secondaryFileCount} archivos` : ''}
            </div>
            <div className="font-mono text-ink truncate mt-0.5" title={secondaryRootPath || undefined}>
              {secondaryRootPath || 'Ninguna conectada todavía'}
            </div>
          </div>
        </div>
      </section>

      {/* Native Windows Toast Notifications */}
      <section className="bg-surface border border-line rounded-lg p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            {notificationPermission === 'granted' ? (
              <BellRing className="w-4 h-4 text-ok shrink-0 mt-0.5" />
            ) : notificationPermission === 'denied' || notificationPermission === 'unsupported' ? (
              <BellOff className="w-4 h-4 text-danger shrink-0 mt-0.5" />
            ) : (
              <Bell className="w-4 h-4 text-accent shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Notificaciones nativas de Windows (Toast)
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                {notificationPermission === 'granted' &&
                  'Permitidas. Aparecerán en el Centro de notificaciones de Windows 10/11 cuando OrdenaIA mueva archivos a cuarentena o complete una consolidación automática.'}
                {notificationPermission === 'default' &&
                  'Activa el permiso para recibir avisos nativos en Windows aunque la ventana esté minimizada o en segundo plano.'}
                {notificationPermission === 'denied' &&
                  'Bloqueadas por el navegador. Habilita las notificaciones para este sitio en la configuración de Edge/Chrome y en Sistema → Notificaciones de Windows.'}
                {notificationPermission === 'unsupported' &&
                  'Este navegador no admite notificaciones nativas de escritorio. Instala OrdenaIA desde Microsoft Edge o Google Chrome en Windows.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {notificationPermission === 'default' && (
              <button
                type="button"
                onClick={() => void onRequestNotificationPermission()}
                className="h-9 px-3.5 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                Activar notificaciones
              </button>
            )}
            {notificationPermission === 'granted' && (
              <button
                type="button"
                onClick={() => void onSendTestNotification()}
                className="h-9 px-3.5 bg-surface hover:bg-surface-hover border border-line text-ink text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5 text-accent" />
                Probar notificación
              </button>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={notificationPrefs.enabled}
              onChange={(e) =>
                onChangeNotificationPrefs({ ...notificationPrefs, enabled: e.target.checked })
              }
              className="w-4 h-4 accent-[#0067C0]"
            />
            <span>Activar avisos automáticos de Windows</span>
          </label>

          <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={notificationPrefs.onlyWhenBackground}
              disabled={!notificationPrefs.enabled}
              onChange={(e) =>
                onChangeNotificationPrefs({
                  ...notificationPrefs,
                  onlyWhenBackground: e.target.checked,
                })
              }
              className="w-4 h-4 accent-[#0067C0]"
            />
            <span className={notificationPrefs.enabled ? 'text-ink' : 'text-ink-subtle'}>
              Solo cuando OrdenaIA esté en segundo plano
            </span>
          </label>

          <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={notificationPrefs.onQuarantine}
              disabled={!notificationPrefs.enabled}
              onChange={(e) =>
                onChangeNotificationPrefs({
                  ...notificationPrefs,
                  onQuarantine: e.target.checked,
                })
              }
              className="w-4 h-4 accent-[#0067C0]"
            />
            <span className={notificationPrefs.enabled ? 'text-ink' : 'text-ink-subtle'}>
              Avisar al mover archivos a cuarentena
            </span>
          </label>

          <label className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={notificationPrefs.onAutoConsolidate}
              disabled={!notificationPrefs.enabled}
              onChange={(e) =>
                onChangeNotificationPrefs({
                  ...notificationPrefs,
                  onAutoConsolidate: e.target.checked,
                })
              }
              className="w-4 h-4 accent-[#0067C0]"
            />
            <span className={notificationPrefs.enabled ? 'text-ink' : 'text-ink-subtle'}>
              Avisar al completar una consolidación automática
            </span>
          </label>
        </div>
      </section>

      {/* Remembered Windows Folders (IndexedDB) */}
      <section className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="px-4 py-3.5 border-b border-line flex items-center gap-2">
          <FolderClock className="w-4 h-4 text-accent" />
          <h3 className="text-sm font-semibold text-ink">Carpetas recordadas</h3>
        </div>
        {savedFolders.length === 0 ? (
          <p className="px-4 py-5 text-xs text-ink-subtle">
            Cuando conectes una carpeta real de Windows con <strong className="text-ink">Conectar carpeta</strong>, aparecerá aquí para reanudar en 1 clic sin volver a elegirla.
          </p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {savedFolders.map((folder) => (
              <li
                key={folder.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FolderOpen className="w-4 h-4 text-accent shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-ink truncate">{folder.name}</div>
                    <div className="text-[11px] font-mono text-ink-subtle truncate">
                      {folder.rootPath} · Último acceso: {new Date(folder.lastUsed).toLocaleDateString('es-ES')}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onReconnectFolder(folder.id)}
                    className="h-8 px-3 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md cursor-pointer"
                  >
                    Reanudar
                  </button>
                  <button
                    type="button"
                    onClick={() => void onRemoveSavedFolder(folder.id)}
                    aria-label={`Olvidar carpeta ${folder.name}`}
                    className="p-1.5 text-ink-subtle hover:text-danger rounded cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Stacked full-width script cards */}
      <div className="grid grid-cols-1 gap-5">
        {/* PowerShell Safe Execution Script */}
        <section className="bg-surface border border-line rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-accent" />
              <h3 className="text-sm font-semibold text-ink">Script PowerShell (.ps1)</h3>
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                className="accent-[#0067C0]"
              />
              <span>Modo simulación</span>
            </label>
          </div>
          <p className="px-4 pt-3 text-xs text-ink-muted">
            Incluye {duplicateFilesToTrash.length} duplicados hacia la Papelera de reciclaje y{' '}
            {moveCount} movimientos/renombrados (sin conflictos ni sobrescrituras).
          </p>
          <pre className="m-4 p-4 bg-[#0F172A] text-[#E2E8F0] border border-line text-[12px] font-mono rounded-md overflow-x-auto max-h-72 leading-5">
            {psScript}
          </pre>
          <div className="px-4 pb-4 mt-auto flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => triggerDownload('organizar_ordenaia.ps1', psScript)}
              className="px-3.5 py-2 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar .ps1
            </button>
            <button
              type="button"
              onClick={() => triggerDownload('deshacer_ordenaia.ps1', undoScript)}
              className="px-3.5 py-2 bg-surface hover:bg-surface-hover border border-line text-ink text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar deshacer.ps1
            </button>
            <button
              type="button"
              onClick={() => handleCopy('ps', psScript)}
              className="px-3.5 py-2 bg-surface hover:bg-surface-hover border border-line text-ink-muted text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              {copiedKey === 'ps' ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'ps' ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        </section>

        {/* Windows Explorer Context Menu (.reg) */}
        <section className="bg-surface border border-line rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-line flex items-center gap-2">
            <Monitor className="w-4 h-4 text-accent" />
            <h3 className="text-sm font-semibold text-ink">Menú contextual del Explorador (.reg)</h3>
          </div>
          <p className="px-4 pt-3 text-xs text-ink-muted">
            Agrega <strong className="text-ink">Organizar con OrdenaIA</strong> al hacer clic derecho sobre cualquier carpeta o fondo del Explorador en Windows 10 y 11.
          </p>
          <pre className="m-4 p-4 bg-[#0F172A] text-[#E2E8F0] border border-line text-[12px] font-mono rounded-md overflow-x-auto max-h-72 leading-5">
            {regScript}
          </pre>
          <div className="px-4 pb-4 mt-auto flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => triggerDownload('ordenaia_menu_contextual.reg', regScript)}
              className="px-3.5 py-2 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar .reg
            </button>
            <button
              type="button"
              onClick={() => handleCopy('reg', regScript)}
              className="px-3.5 py-2 bg-surface hover:bg-surface-hover border border-line text-ink-muted text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              {copiedKey === 'reg' ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'reg' ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        </section>
      </div>

      {/* Desktop Install Steps */}
      <section className="bg-surface border border-line rounded-lg p-5">
        <h3 className="text-sm font-semibold text-ink">Cómo usar como app de escritorio en Windows</h3>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs text-ink-muted leading-relaxed">
          <div>
            <div className="font-semibold text-ink mb-1">1. Instalar en la barra de tareas</div>
            Abre esta dirección en Microsoft Edge o Google Chrome en Windows y elige <strong className="text-ink">Aplicaciones → Instalar OrdenaIA</strong>.
          </div>
          <div>
            <div className="font-semibold text-ink mb-1">2. Acceso directo a carpetas reales</div>
            Pulsa <strong className="text-ink">Conectar carpeta</strong> en la barra superior para leer y modificar archivos reales con carpeta de cuarentena segura <code>_Cuarentena_OrdenaIA</code>.
          </div>
          <div>
            <div className="font-semibold text-ink mb-1">3. Scripts con respaldo</div>
            Si prefieres revisar antes, descarga <code>organizar_ordenaia.ps1</code> en modo simulación y revertir con <code>deshacer_ordenaia.ps1</code>.
          </div>
        </div>
      </section>
    </div>
  );
}
