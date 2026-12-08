// Camera barcode scanning. Uses the browser's BarcodeDetector when it exists,
// otherwise lazily loads the bundled ZXing-C++ (zxing-wasm) reader from /vendor.
// The library is only downloaded when the scanner opens, and only if needed.

export const FORMATS_NATIVE = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
export const FORMATS_ZXING = ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E'];

let zxingPromise = null;
export function loadZXing() {
  if (!zxingPromise) {
    zxingPromise = import('../vendor/zxing-wasm/zxing-reader.js').then(async Z => {
      // Point the wasm loader at our own copy (it would otherwise use the jsDelivr CDN).
      const wasmUrl = new URL('../vendor/zxing-wasm/zxing_reader.wasm', import.meta.url);
      const overrides = wasmUrl.protocol === 'file:'
        ? { wasmBinary: await (await import('node:fs/promises')).readFile(wasmUrl) } // Node tests only
        : { locateFile: (path) => (path.endsWith('.wasm') ? wasmUrl.href : path) };
      await Z.prepareZXingModule({ overrides, fireImmediately: true });
      return Z;
    }).catch(e => { zxingPromise = null; throw e; });
  }
  return zxingPromise;
}

async function nativeSupported() {
  if (!('BarcodeDetector' in globalThis)) return false;
  try {
    const f = (await globalThis.BarcodeDetector.getSupportedFormats?.()) || [];
    return !f.length || FORMATS_NATIVE.some(x => f.includes(x));
  } catch { return false; }
}

/** Normalize a decoded retail barcode to digits; expand UPC-E (8 digits) to UPC-A when possible. */
export function normalizeBarcode(text, format = '') {
  const d = String(text || '').replace(/\D/g, '');
  const fmt = String(format).toLowerCase().replace(/[-_]/g, '');
  if (fmt === 'upce' && d.length === 8) return expandUpcE(d) || d;
  return d;
}
export function expandUpcE(code) {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const ns = code[0], d = code.slice(1, 7), chk = code[7];
  let body;
  switch (d[5]) {
    case '0': case '1': case '2': body = d.slice(0, 2) + d[5] + '0000' + d.slice(2, 5); break;
    case '3': body = d.slice(0, 3) + '00000' + d.slice(3, 5); break;
    case '4': body = d.slice(0, 4) + '00000' + d[4]; break;
    default: body = d.slice(0, 5) + '0000' + d[5];
  }
  return ns + body + chk; // 12-digit UPC-A
}

/** Decode a still image (ImageData / Blob). Returns [{text, format}] */
export async function decodeImage(source) {
  const Z = await loadZXing();
  const opts = { formats: FORMATS_ZXING, tryHarder: true, tryRotate: true };
  const res = (typeof ImageData !== 'undefined' && source instanceof ImageData) ? await Z.readBarcodesFromImageData(source, opts) : await Z.readBarcodes(source, opts);
  return res.filter(r => r.isValid !== false && r.text).map(r => ({ text: r.text, format: r.format }));
}

export class Scanner {
  constructor({ video, onDetect, onStatus }) {
    this.video = video;
    this.onDetect = onDetect;
    this.onStatus = onStatus || (() => {});
    this.stream = null;
    this.timer = null;
    this.running = false;
    this.busy = false;
    this.engine = null;
    this.canvas = document.createElement('canvas');
    this.seen = null;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onStatus(!window.isSecureContext ? 'The camera needs a secure (https) connection. Type the barcode instead.' : 'This browser can\'t open the camera. Type the barcode instead.', 'error');
      return false;
    }
    this.onStatus('Starting camera…');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (e) {
      const name = e && e.name;
      const msg = name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError'
        ? 'Camera access was blocked. Allow the camera for this site in Settings → Safari (or the address-bar "aA" menu → Website Settings), or type the barcode below.'
        : name === 'NotFoundError' || name === 'OverconstrainedError'
          ? 'No camera found. Type the barcode below.'
          : name === 'NotReadableError'
            ? 'The camera is busy in another app. Close it and try again, or type the barcode below.'
            : 'Couldn\'t start the camera. Type the barcode below.';
      this.onStatus(msg, 'error');
      return false;
    }
    const v = this.video;
    v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.muted = true;
    v.srcObject = this.stream;
    try { await v.play(); } catch (_) {}

    // Pick an engine: native first, ZXing fallback.
    if (await nativeSupported()) {
      try {
        const f = (await globalThis.BarcodeDetector.getSupportedFormats?.()) || [];
        this.detector = new globalThis.BarcodeDetector({ formats: f.length ? FORMATS_NATIVE.filter(x => f.includes(x)) : FORMATS_NATIVE });
        this.engine = 'native';
      } catch { this.detector = null; }
    }
    if (!this.detector) {
      this.onStatus('Loading scanner…');
      try { this.zxing = await loadZXing(); this.engine = 'zxing'; }
      catch {
        this.stop();
        this.onStatus('Couldn\'t load the scanner. Type the barcode below.', 'error');
        return false;
      }
    }
    this.running = true;
    this.onStatus('Point the camera at the barcode.', 'ready');
    this.timer = setTimeout(() => this.tick(), 150);
    return true;
  }

  async tick() {
    if (!this.running) return;
    const v = this.video;
    if (!this.busy && v.readyState >= 2 && v.videoWidth) {
      this.busy = true;
      try {
        let hits = [];
        if (this.engine === 'native') {
          hits = (await this.detector.detect(v)).map(c => ({ text: c.rawValue, format: c.format }));
        } else {
          const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
          const c = this.canvas;
          c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(v, 0, 0, c.width, c.height);
          const img = ctx.getImageData(0, 0, c.width, c.height);
          hits = (await this.zxing.readBarcodesFromImageData(img, { formats: FORMATS_ZXING, tryHarder: false, tryRotate: true }))
            .filter(r => r.isValid !== false && r.text).map(r => ({ text: r.text, format: r.format }));
        }
        const hit = hits.map(h => ({ ...h, code: normalizeBarcode(h.text, h.format) })).find(h => h.code.length >= 8);
        if (hit && this.running) {
          // Require the same code on two consecutive frames to avoid misreads.
          if (this.seen === hit.code) { this.stop(); this.onDetect(hit.code, hit.format, this.engine); return; }
          this.seen = hit.code;
        } else this.seen = null;
      } catch (_) { /* keep trying */ }
      this.busy = false;
    }
    if (this.running) this.timer = setTimeout(() => this.tick(), 180);
  }

  torchSupported() {
    const t = this.stream?.getVideoTracks?.()[0];
    try { return !!t?.getCapabilities?.().torch; } catch { return false; }
  }
  async setTorch(on) {
    const t = this.stream?.getVideoTracks?.()[0];
    if (!t) return false;
    try { await t.applyConstraints({ advanced: [{ torch: !!on }] }); this.torchOn = !!on; return true; }
    catch { return false; }
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer); this.timer = null;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.video) { try { this.video.pause(); } catch (_) {} this.video.srcObject = null; }
  }
}
