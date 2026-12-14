import { useRef, useState } from 'react';
import { Camera, Loader2, RefreshCw } from 'lucide-react';
import { compressImage } from '../../lib/image';

export interface PickedPhoto {
  base64: string;
  mime: string;
  previewUrl: string;
}

// Camera se photo lo (ya gallery se). Chhoti karke bhejte hain. Bina photo ke submit nahi hoga.
export function PhotoPicker({ title, hint, photo, onPick }: { title: string; hint: string; photo: PickedPhoto | null; onPick: (p: PickedPhoto) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          setErr(null);
          try {
            onPick(await compressImage(f, 1400, 0.75));
          } catch (ex) {
            setErr(ex instanceof Error ? ex.message : 'Photo nahi ban paayi');
          } finally {
            setBusy(false);
          }
        }}
      />
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className={`relative w-full aspect-[16/9] rounded-xl border-2 border-dashed overflow-hidden flex flex-col items-center justify-center gap-1 ${photo ? 'border-emerald-300' : 'border-rose-200 bg-rose-50/40 text-rose-600'}`}
      >
        {photo ? (
          <>
            <img src={photo.previewUrl} alt={title} className="absolute inset-0 w-full h-full object-cover" />
            <span className="absolute bottom-1 right-1 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded-full flex items-center gap-1">
              <RefreshCw className="w-3 h-3" /> Dobara lo
            </span>
          </>
        ) : busy ? (
          <Loader2 className="w-5 h-5 animate-spin" />
        ) : (
          <>
            <Camera className="w-6 h-6" />
            <span className="text-[11px] font-semibold">{title} *</span>
            <span className="text-[9px] text-slate-500 px-2 text-center">{hint}</span>
          </>
        )}
      </button>
      {err && <div className="text-[10px] text-rose-600">{err}</div>}
    </div>
  );
}
