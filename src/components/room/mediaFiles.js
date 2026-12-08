// Proof media file pipeline: decode/validate/compress picked files
// into submit-ready data URLs (moved out of the room page verbatim,
// 2026-12-08).
/** Max photos in one multi-image proof (server enforces the same cap). */
const PROOF_PHOTO_MAX_ITEMS = 4;
/** Server per-photo data-URL cap in chars (PROOF_LIMITS.photo in game.js). */
const PROOF_PHOTO_CHAR_LIMIT = 2_200_000;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("unsupported"));
    img.src = src;
  });
}

/**
 * Turn a picked gallery image into a submit-ready JPEG data URL.
 *
 * The old pipeline drew the image on a bare canvas and encoded JPEG —
 * JPEG has no alpha channel, so every transparent pixel of a PNG/WebP
 * (screenshots, downloaded or edited gallery photos) came out PURE BLACK
 * and a mostly-transparent photo rendered as a solid black box. Here the
 * image is flattened onto a WHITE background (how gallery apps show
 * transparency), the decode is validated (HEIC and other formats the
 * browser cannot decode are rejected with an "unsupported" error instead
 * of a black/broken preview), and the encode retries smaller until it
 * fits the server's per-photo cap.
 */
async function processImageFile(file) {
  const raw = await readAsDataUrl(file);
  const img = await loadImage(raw);
  if (!img.naturalWidth || !img.naturalHeight) throw new Error("unsupported");
  for (const [max, quality] of [[1200, 0.82], [900, 0.68], [720, 0.55]]) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL("image/jpeg", quality);
    if (out.length <= PROOF_PHOTO_CHAR_LIMIT) return out;
  }
  throw new Error("toobig");
}

/**
 * Reject videos the browser cannot actually play (e.g. HEVC .mov files)
 * BEFORE they are accepted — an unplayable video would otherwise show
 * the dealer a black video box. Resolves when metadata loads.
 */
function validateVideoFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (ok) => { URL.revokeObjectURL(url); ok ? resolve() : reject(new Error("unsupported")); };
    video.onloadedmetadata = () => done(video.videoWidth > 0);
    video.onerror = () => done(false);
    video.preload = "metadata";
    video.src = url;
  });
}

const MEDIA_MAX = { photo: 8 * 1024 * 1024, video: 20 * 1024 * 1024, voice: 8 * 1024 * 1024 };

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export { PROOF_PHOTO_MAX_ITEMS, PROOF_PHOTO_CHAR_LIMIT, MEDIA_MAX, loadImage, processImageFile, validateVideoFile, readAsDataUrl };
