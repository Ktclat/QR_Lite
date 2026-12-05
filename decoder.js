/* SPDX-License-Identifier: MIT */
'use strict';

// Work on the original pixels first. Retry with a uniform background around
// all sides and increased sampling for small codes missing their quiet zone.
function decodeQr(pixels, width, height, reader = jsQR) {
  const options = {inversionAttempts: 'attemptBoth'};
  const first = reader(pixels, width, height, options);
  if (first) return first.data;

  // Bound retry memory and work for large images.
  const ratio = Math.min(width < 480 && height < 480 ? 2 : 1,
    1050 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * ratio));
  const h = Math.max(1, Math.round(height * ratio));
  const border = Math.min(32, Math.max(8, Math.round(Math.min(w, h) / 15)));
  const pw = w + border * 2, ph = h + border * 2;
  const rgba = new Uint8ClampedArray(pw * ph * 4).fill(255);

  // Stretch luminance only when the image has low contrast. A histogram
  // based on percentiles isn't thrown off by a handful of bright pixels.
  const hist = new Uint32Array(256);
  const grey = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(width - 1, Math.floor((x + 0.5) * width / w));
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * height / h));
    const i = (sy * width + sx) * 4;
    const value = (pixels[i] * 54 + pixels[i+1] * 183 + pixels[i+2] * 19) >> 8;
    grey[y * w + x] = value;
    hist[value]++;
  }
  const tail = Math.max(1, Math.floor(grey.length * 0.015));
  let low = 0, high = 255, count = 0;
  while (low < 255 && (count += hist[low]) < tail) low++;
  count = 0;
  while (high > 0 && (count += hist[high]) < tail) high--;
  if (high - low < 4) return null;
  const stretch = high - low < 160;
  const transform = v => stretch ? Math.min(255, Math.max(0, (v - low) * 255 / (high - low))) : v;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y + border) * pw + x + border) * 4;
    rgba[i] = rgba[i+1] = rgba[i+2] = transform(grey[y * w + x]);
  }
  const padded = reader(rgba, pw, ph, options);
  if (padded) return padded.data;

  // A negative print needs a dark quiet zone, not a white one.
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    if (y >= border && y < ph - border && x >= border && x < pw - border) continue;
    const i = (y * pw + x) * 4;
    rgba[i] = rgba[i+1] = rgba[i+2] = 0;
  }
  return reader(rgba, pw, ph, options)?.data ?? null;
}

if (typeof module === 'object' && module.exports) module.exports = decodeQr;
