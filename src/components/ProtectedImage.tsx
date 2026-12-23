import { useEffect, useState } from 'react';
import { fetchProtectedPhotoUrl } from '../lib/api';
import { ImageOff, Loader2, X } from 'lucide-react';

// Login token ke saath photo laata hai (seedha <img src> me login nahi chalta). Click karo to poori screen par bada khulta hai.
export function ProtectedImage({ path, alt, className = '', label }: { path: string; alt: string; className?: string; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    setUrl(null);
    setFailed(false);
    fetchProtectedPhotoUrl(path)
      .then((u) => {
        created = u;
        if (!cancelled) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [path]);

  return (
    <>
      <button
        type="button"
        disabled={!url}
        onClick={() => setOpen(true)}
        title="Bada dekhne ke liye dabao"
        className={`relative overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center ${className}`}
      >
        {url ? <img src={url} alt={alt} className="absolute inset-0 w-full h-full object-contain bg-slate-900" /> : failed ? <ImageOff className="w-4 h-4 text-slate-300" /> : <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />}
        {label && url && <span className="absolute bottom-0 inset-x-0 bg-black/55 text-white text-[9px] font-semibold py-0.5 text-center">{label}</span>}
      </button>
      {open && url && (
        <div className="fixed inset-0 z-[90] bg-black/85 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <button type="button" className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white" onClick={() => setOpen(false)}>
            <X className="w-5 h-5" />
          </button>
          <img src={url} alt={alt} className="max-w-full max-h-full object-contain rounded-lg" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </>
  );
}
