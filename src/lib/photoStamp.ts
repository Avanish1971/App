import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

// Photo par "location mark" (geo-tag stamp): date + time, jagah ka address, lat/lng, accuracy aur label.
// Stamp photo ke pixels me hi chhap jata hai, isliye admin ko wahi photo stamp ke saath dikhti hai.

export interface StampFix {
  lat: number;
  lng: number;
  accuracy: number;
}
export interface StampOptions {
  /** Photo kis cheez ki hai: "Client Site Selfie", "Recovery Receipt" ... */
  label: string;
  /** Employee ka naam / ID (optional) */
  employeeName?: string;
  employeeCode?: string;
  companyName?: string;
  /** Agar abhi fresh location na mile to ye use hogi (jaise visit screen ki live location) */
  fallback?: StampFix | null;
  maxSide?: number;
  quality?: number;
}
export interface StampedPhoto {
  base64: string;
  mime: string;
  previewUrl: string;
}

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });

async function getFix(fallback?: StampFix | null): Promise<StampFix | null> {
  try {
    if (Capacitor.isNativePlatform()) {
      const perm = await Geolocation.checkPermissions();
      if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') throw new Error('no-permission');
    }
    const pos = await withTimeout(
      Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 7000, maximumAge: 15000 }),
      9000
    );
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy || 0 };
  } catch {
    return fallback || null;
  }
}

// Address (reverse geocoding). Net na ho to sirf coordinates chhapte hain.
let lastAddr: { lat: number; lng: number; at: number; text: string } | null = null;
const metersBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

async function getAddress(fix: StampFix): Promise<string> {
  if (lastAddr && Date.now() - lastAddr.at < 10 * 60 * 1000 && metersBetween(lastAddr, fix) < 40) return lastAddr.text;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=0&accept-language=en&lat=${fix.lat}&lon=${fix.lng}`,
      { signal: ctrl.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(t);
    if (!res.ok) throw new Error('geocode');
    const j = (await res.json()) as { display_name?: string };
    const text = (j.display_name || '').trim();
    if (text) {
      lastAddr = { lat: fix.lat, lng: fix.lng, at: Date.now(), text };
      return text;
    }
  } catch {
    // net nahi / slow: coordinates hi kaafi
  }
  return '';
}

const fmtStampTime = (d: Date) => {
  const date = d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
  const day = d.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' });
  const time = d.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${date} (${day})  ${time}`;
};

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) cur = test;
    else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

/**
 * Camera ki photo lo -> chhoti karo -> neeche location/time ka stamp chhapo -> JPEG do.
 * Photo kheenchne ke turant baad chalao (time aur location wahi ki wahi stamp hoti hai).
 */
export async function stampPhoto(file: File, opts: StampOptions): Promise<StampedPhoto> {
  const maxSide = opts.maxSide ?? 1400;
  const quality = opts.quality ?? 0.8;

  // Location + photo load saath me (taaki intezaar kam ho)
  const url = URL.createObjectURL(file);
  try {
    const imgPromise = new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Photo khul nahi paayi'));
      el.src = url;
    });
    const fixPromise = getFix(opts.fallback);
    const [img, fix] = await Promise.all([imgPromise, fixPromise]);
    const addrPromise = fix ? getAddress(fix) : Promise.resolve('');
    const address = await addrPromise;
    const takenAt = new Date();

    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const W = Math.round(img.width * scale);
    const H = Math.round(img.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Photo process nahi ho paayi');
    ctx.drawImage(img, 0, 0, W, H);

    // ---- Stamp ----
    const base = Math.max(13, Math.round(Math.min(W, H) / 32));
    const pad = Math.round(base * 0.8);
    const fam = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const maxTextW = W - pad * 2;

    ctx.font = `500 ${base}px ${fam}`;
    const addrLines = address
      ? wrapText(ctx, `📍 ${address}`, maxTextW, 3)
      : [fix ? '📍 Address nahi mila (internet band hai)' : '📍 Location nahi mili'];

    const coordLine = fix
      ? `Lat ${fix.lat.toFixed(6)}°   Lng ${fix.lng.toFixed(6)}°${fix.accuracy ? `   ±${Math.round(fix.accuracy)} m` : ''}`
      : 'Lat/Lng: available nahi';

    const who = [opts.employeeName ? `${opts.employeeName}${opts.employeeCode ? ` (${opts.employeeCode})` : ''}` : '', opts.companyName || '']
      .filter(Boolean)
      .join(' • ');

    const lh = Math.round(base * 1.3);
    const rows = 1 /*time*/ + addrLines.length + 1 /*coords*/ + 1; /*label/who*/
    const panelH = pad * 2 + rows * lh;
    const top = H - panelH;

    const g = ctx.createLinearGradient(0, top - base * 1.5, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.28, 'rgba(8,12,30,0.72)');
    g.addColorStop(1, 'rgba(8,12,30,0.88)');
    ctx.fillStyle = g;
    ctx.fillRect(0, top - base * 1.5, W, panelH + base * 1.5);

    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 3;
    let y = top + pad;

    ctx.fillStyle = '#ffd166';
    ctx.font = `700 ${Math.round(base * 1.15)}px ${fam}`;
    ctx.fillText(`🕒 ${fmtStampTime(takenAt)}`, pad, y);
    y += lh;

    ctx.fillStyle = '#ffffff';
    ctx.font = `500 ${base}px ${fam}`;
    for (const l of addrLines) {
      ctx.fillText(l, pad, y);
      y += lh;
    }

    ctx.fillStyle = fix ? '#9be7ff' : '#ffb4b4';
    ctx.font = `600 ${base}px ${fam}`;
    ctx.fillText(coordLine, pad, y);
    y += lh;

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `600 ${Math.round(base * 0.9)}px ${fam}`;
    const tail = [opts.label, who].filter(Boolean).join('  |  ');
    ctx.fillText(wrapText(ctx, tail, maxTextW, 1)[0] || tail, pad, y);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return { base64: dataUrl.split(',')[1] || '', mime: 'image/jpeg', previewUrl: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}
