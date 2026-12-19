import type { AppTab, NotificationPermissionState, NotificationPreferences } from '../types';

export type WindowsToastEventType = 'quarantine' | 'consolidation' | 'test';

export interface WindowsToastPayload {
  title: string;
  body: string;
  tag: string;
  icon: string;
  badge: string;
  lang: string;
  tab: AppTab;
}

export interface WindowsToastDispatchResult {
  sent: boolean;
  channel: 'service-worker' | 'window' | 'none';
}

export const NOTIFICATION_ICON_URL = '/pwa-192x192.png';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  enabled: true,
  onQuarantine: true,
  onAutoConsolidate: true,
  onlyWhenBackground: false,
};

export function normalizeNotificationPrefs(raw: unknown): NotificationPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_NOTIFICATION_PREFS.enabled,
    onQuarantine:
      typeof obj.onQuarantine === 'boolean'
        ? obj.onQuarantine
        : DEFAULT_NOTIFICATION_PREFS.onQuarantine,
    onAutoConsolidate:
      typeof obj.onAutoConsolidate === 'boolean'
        ? obj.onAutoConsolidate
        : DEFAULT_NOTIFICATION_PREFS.onAutoConsolidate,
    onlyWhenBackground:
      typeof obj.onlyWhenBackground === 'boolean'
        ? obj.onlyWhenBackground
        : DEFAULT_NOTIFICATION_PREFS.onlyWhenBackground,
  };
}

export function shouldSendNotification(params: {
  prefs: NotificationPreferences;
  permission: NotificationPermissionState;
  eventType: WindowsToastEventType;
  isDocumentHidden: boolean;
}): boolean {
  const { prefs, permission, eventType, isDocumentHidden } = params;
  if (permission !== 'granted') return false;
  if (eventType === 'test') return true;
  if (!prefs.enabled) return false;
  if (eventType === 'quarantine' && !prefs.onQuarantine) return false;
  if (eventType === 'consolidation' && !prefs.onAutoConsolidate) return false;
  if (prefs.onlyWhenBackground && !isDocumentHidden) return false;
  return true;
}

export function buildQuarantineNotificationPayload(params: {
  count: number;
  bytesText: string;
  reason?: string;
}): WindowsToastPayload {
  const count = Math.max(0, Math.floor(params.count));
  const title =
    count === 1
      ? 'OrdenaIA movió 1 archivo a cuarentena'
      : `OrdenaIA movió ${count} archivos a cuarentena`;

  const cleanReason = params.reason?.trim();
  const baseBody =
    count === 1
      ? `Espacio protegido y recuperable: ${params.bytesText}.`
      : `${count} archivos en cuarentena reversible (${params.bytesText}).`;
  const body = cleanReason ? `${cleanReason} — ${baseBody}` : baseBody;

  return {
    title,
    body,
    tag: 'ordenaia-quarantine',
    icon: NOTIFICATION_ICON_URL,
    badge: NOTIFICATION_ICON_URL,
    lang: 'es',
    tab: 'duplicates',
  };
}

export function buildConsolidationNotificationPayload(params: {
  unifiedCount: number;
  sidecarsCount?: number;
  quarantinedCount?: number;
  emptyFoldersCount?: number;
  folderName?: string;
}): WindowsToastPayload {
  const unifiedCount = Math.max(0, Math.floor(params.unifiedCount));
  const sidecarsCount = Math.max(0, Math.floor(params.sidecarsCount ?? 0));
  const quarantinedCount = Math.max(0, Math.floor(params.quarantinedCount ?? 0));
  const emptyFoldersCount = Math.max(0, Math.floor(params.emptyFoldersCount ?? 0));

  const title = params.folderName
    ? `Consolidación completada en ${params.folderName}`
    : 'Consolidación automática completada';

  const parts: string[] = [];
  parts.push(
    unifiedCount === 1
      ? '1 archivo organizado'
      : `${unifiedCount} archivos organizados`
  );
  if (sidecarsCount > 0) {
    parts.push(
      sidecarsCount === 1 ? '1 subtítulo conservado' : `${sidecarsCount} subtítulos conservados`
    );
  }
  if (quarantinedCount > 0) {
    parts.push(
      quarantinedCount === 1
        ? '1 versión inferior en cuarentena'
        : `${quarantinedCount} versiones inferiores en cuarentena`
    );
  }
  if (emptyFoldersCount > 0) {
    parts.push(
      emptyFoldersCount === 1
        ? '1 carpeta vacía detectada'
        : `${emptyFoldersCount} carpetas vacías detectadas`
    );
  }

  return {
    title,
    body: `${parts.join(' · ')}.`,
    tag: 'ordenaia-consolidation',
    icon: NOTIFICATION_ICON_URL,
    badge: NOTIFICATION_ICON_URL,
    lang: 'es',
    tab: 'organizer',
  };
}

export function buildTestNotificationPayload(): WindowsToastPayload {
  return {
    title: 'OrdenaIA conectado con Windows',
    body: 'Las notificaciones Toast funcionarán al mover archivos a cuarentena o completar consolidaciones.',
    tag: 'ordenaia-test',
    icon: NOTIFICATION_ICON_URL,
    badge: NOTIFICATION_ICON_URL,
    lang: 'es',
    tab: 'windows',
  };
}

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'default';
}

export async function requestWindowsNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted' || result === 'denied' || result === 'default') {
      return result;
    }
    return 'default';
  } catch {
    return getNotificationPermissionState();
  }
}

export async function dispatchWindowsToast(
  payload: WindowsToastPayload,
  onSelectTab?: (tab: AppTab) => void
): Promise<WindowsToastDispatchResult> {
  if (getNotificationPermissionState() !== 'granted') {
    return { sent: false, channel: 'none' };
  }

  const options: NotificationOptions & { renotify?: boolean } = {
    body: payload.body,
    tag: payload.tag,
    icon: payload.icon,
    badge: payload.badge,
    lang: payload.lang,
    renotify: true,
    data: { tab: payload.tab },
  };

  // Prefer active Service Worker registration so Windows 10/11 & installed PWAs
  // deliver notifications through the native Windows Toast Action Center even in background.
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registration =
        (await navigator.serviceWorker.getRegistration()) ||
        (await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1200)),
        ]));

      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(payload.title, options);
        return { sent: true, channel: 'service-worker' };
      }
    } catch {
      // Fall back to window Notification API below
    }
  }

  try {
    const notif = new Notification(payload.title, options);
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus restriction
      }
      if (onSelectTab) {
        onSelectTab(payload.tab);
      }
      notif.close();
    };
    return { sent: true, channel: 'window' };
  } catch {
    return { sent: false, channel: 'none' };
  }
}
