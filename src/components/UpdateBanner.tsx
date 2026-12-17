import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RefreshCw, Sparkles } from 'lucide-react';
import { getBaseUrl } from '../lib/api';
import { checkOtaUpdatePopup, applyOtaUpdateNow } from '../lib/otaUpdater';

declare const __APP_VERSION__: string;

export function UpdateBanner() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [newVersion, setNewVersion] = useState('');
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    async function check() {
      if (Capacitor.isNativePlatform()) {
        await checkOtaUpdatePopup((ver) => {
          setNewVersion(ver);
          setUpdateAvailable(true);
        });
        return;
      }
      try {
        const res = await fetch(`${getBaseUrl()}/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data.version && data.version !== __APP_VERSION__) {
          setUpdateAvailable(true);
        }
      } catch {}
    }

    check();
    const timer = setInterval(check, 20000);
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

  const handleUpdateClick = async () => {
    setApplying(true);
    try {
      await applyOtaUpdateNow();
    } catch {
      window.location.reload();
    }
  };

  return (
    <div className="fixed inset-0 z-[200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-5">
      <div className="w-full max-w-xs bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          <Sparkles className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-extrabold text-slate-900">Naya Update Aaya Hai!</h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            App me naye features aur sudhar jode gaye hain{newVersion ? ` (v${newVersion})` : ''}. Bina naya APK download kiye abhi update karein.
          </p>
        </div>
        <button
          onClick={handleUpdateClick}
          disabled={applying}
          className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${applying ? 'animate-spin' : ''}`} />
          <span>{applying ? 'Update ho raha hai...' : 'Update Now'}</span>
        </button>
      </div>
    </div>
  );
}