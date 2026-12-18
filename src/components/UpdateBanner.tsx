import { useEffect, useState } from 'react';

declare const __APP_VERSION__: string;

export function UpdateBanner() {
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    async function check() {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data.version && data.version !== __APP_VERSION__) {
          setUpdateAvailable(true);
        }
      } catch {}
    }

    check();
    const timer = setInterval(check, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!updateAvailable) return null;

  return (
    <div className="fixed top-0 inset-x-0 z-[200] bg-blue-600 text-white text-xs px-4 py-3 flex items-center justify-between gap-3 shadow-xl">
      <span className="font-bold">Naya update aaya hai</span>
      <button
        onClick={() => window.location.reload()}
        className="px-3.5 py-1.5 bg-white text-blue-700 font-extrabold rounded-lg shadow"
      >
        Update now
      </button>
    </div>
  );
}