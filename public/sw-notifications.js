self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const tab = notification?.data?.tab || 'explorer';
  notification.close();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'ORDENAIA_OPEN_TAB', tab });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(`/?tab=${encodeURIComponent(tab)}`);
      }
      return undefined;
    })
  );
});
