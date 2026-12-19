import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [offline, setOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="bg-surface-hover border-b border-line px-4 sm:px-6 py-2 flex items-center gap-2 text-xs text-warn"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        Sin conexión a internet. El motor local instantáneo, duplicados y la gestión de carpetas siguen funcionando.
      </span>
    </div>
  );
}
