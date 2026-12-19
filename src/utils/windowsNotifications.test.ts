import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConsolidationNotificationPayload,
  buildQuarantineNotificationPayload,
  DEFAULT_NOTIFICATION_PREFS,
  normalizeNotificationPrefs,
  shouldSendNotification,
} from './windowsNotifications';

test('normalizeNotificationPrefs falls back to defaults for missing or invalid values', () => {
  assert.deepEqual(normalizeNotificationPrefs(null), DEFAULT_NOTIFICATION_PREFS);
  assert.deepEqual(normalizeNotificationPrefs('invalid'), DEFAULT_NOTIFICATION_PREFS);
  assert.deepEqual(normalizeNotificationPrefs({ enabled: false, onQuarantine: 'yes' }), {
    enabled: false,
    onQuarantine: true,
    onAutoConsolidate: true,
    onlyWhenBackground: false,
  });
});

test('shouldSendNotification enforces permission, master toggle, event toggles, and background rule', () => {
  assert.equal(
    shouldSendNotification({
      prefs: DEFAULT_NOTIFICATION_PREFS,
      permission: 'default',
      eventType: 'quarantine',
      isDocumentHidden: true,
    }),
    false
  );
  assert.equal(
    shouldSendNotification({
      prefs: DEFAULT_NOTIFICATION_PREFS,
      permission: 'denied',
      eventType: 'consolidation',
      isDocumentHidden: true,
    }),
    false
  );
  assert.equal(
    shouldSendNotification({
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, enabled: false },
      permission: 'granted',
      eventType: 'quarantine',
      isDocumentHidden: true,
    }),
    false
  );
  // Test button works whenever granted so users can verify notifications even while testing preferences
  assert.equal(
    shouldSendNotification({
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, enabled: false },
      permission: 'granted',
      eventType: 'test',
      isDocumentHidden: false,
    }),
    true
  );
  assert.equal(
    shouldSendNotification({
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, onQuarantine: false },
      permission: 'granted',
      eventType: 'quarantine',
      isDocumentHidden: true,
    }),
    false
  );
  assert.equal(
    shouldSendNotification({
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, onAutoConsolidate: false },
      permission: 'granted',
      eventType: 'consolidation',
      isDocumentHidden: true,
    }),
    false
  );
  assert.equal(
    shouldSendNotification({
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, onlyWhenBackground: true },
      permission: 'granted',
      eventType: 'consolidation',
      isDocumentHidden: false,
    }),
    false
  );
  assert.equal(
    shouldSendNotification({
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, onlyWhenBackground: true },
      permission: 'granted',
      eventType: 'consolidation',
      isDocumentHidden: true,
    }),
    true
  );
});

test('buildQuarantineNotificationPayload uses singular and plural Spanish phrasing', () => {
  const single = buildQuarantineNotificationPayload({
    count: 1,
    bytesText: '42 MB',
    reason: 'Duplicado exacto',
  });
  assert.equal(single.title, 'OrdenaIA movió 1 archivo a cuarentena');
  assert.match(single.body, /Duplicado exacto/);
  assert.match(single.body, /42 MB/);
  assert.equal(single.tab, 'duplicates');
  assert.equal(single.tag, 'ordenaia-quarantine');

  const multi = buildQuarantineNotificationPayload({
    count: 4,
    bytesText: '1,2 GB',
  });
  assert.equal(multi.title, 'OrdenaIA movió 4 archivos a cuarentena');
  assert.match(multi.body, /4 archivos en cuarentena reversible/);
});

test('buildConsolidationNotificationPayload formats unified items, subtitles, quarantine, and empty folders', () => {
  const payload = buildConsolidationNotificationPayload({
    unifiedCount: 3,
    sidecarsCount: 1,
    quarantinedCount: 2,
    emptyFoldersCount: 1,
    folderName: 'Novelas Turcas',
  });
  assert.equal(payload.title, 'Consolidación completada en Novelas Turcas');
  assert.equal(
    payload.body,
    '3 archivos organizados · 1 subtítulo conservado · 2 versiones inferiores en cuarentena · 1 carpeta vacía detectada.'
  );
  assert.equal(payload.tab, 'organizer');
  assert.equal(payload.tag, 'ordenaia-consolidation');

  const minimal = buildConsolidationNotificationPayload({
    unifiedCount: 1,
  });
  assert.equal(minimal.title, 'Consolidación automática completada');
  assert.equal(minimal.body, '1 archivo organizado.');
});
