// Mobile se aayi photo (base64) ko check karke Buffer banao. JPG / PNG / WEBP, max 2 MB.
const PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO = 2 * 1024 * 1024;

function readPhoto(b64, mime) {
  if (!PHOTO_MIME.includes(mime)) return null;
  const buf = Buffer.from(String(b64 || '').replace(/^data:[^;]+;base64,/, ''), 'base64');
  return buf.length > 0 && buf.length <= MAX_PHOTO ? buf : null;
}

// Photo wapas bhejna (sirf image, browser guess na kare)
function sendPhoto(res, data, mime) {
  res.set({
    'Content-Type': mime || 'image/jpeg',
    'Content-Length': data.length,
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(data);
}

module.exports = { readPhoto, sendPhoto, PHOTO_MIME, MAX_PHOTO };
