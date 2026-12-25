/**
 * FrameSequencePlayer — Motor de sequência WebP em Canvas 2D com ImageBitmap,
 * Cache LRU estrito (máx. 20 quadros por sequência), liberação via bitmap.close(),
 * carregamento progressivo em 3 ondas e recuperação de erro.
 */
export class FrameSequencePlayer {
  constructor({
    id,
    canvas,
    mediaLayer,
    baseUrl,
    manifestUrl,
    maxDecoded = 20,
    maxConcurrent = 4,
    startIndex = 0,
    endIndex = null,
    onFrameDrawn = null,
  }) {
    this.id = id;
    this.canvas = canvas;
    this.mediaLayer = mediaLayer;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.manifestUrl = manifestUrl;
    this.maxDecoded = maxDecoded;
    this.maxConcurrent = maxConcurrent;
    this.onFrameDrawn = onFrameDrawn;

    this.manifest = null;
    this.totalFrames = 0;
    this.rangeStart = startIndex;
    this.rangeEnd = endIndex;

    // Cache LRU de ImageBitmap decodificados (teto <= 20 quadros = <= 70.3 MiB RGBA)
    this.bitmapLRU = new Map();
    // Blobs comprimidos apenas dos quadros do intervalo ativo (~3.8 a 14.8 MiB máx)
    this.blobCache = new Map();
    this.queue = [];
    this.queuedSet = new Set();
    this.inFlight = new Set();
    this.failedSet = new Set();
    this.abortCtrl = new AbortController();

    this.targetAbsIndex = startIndex;
    this.lastDrawnAbsIndex = -1;
    this.isActive = false;
    this.isReady = false;
    this.canvasRevealed = false;
    this.idleHandle = null;

    this.metrics = {
      manifestLoadMs: 0,
      firstFrameMs: 0,
      fetchedCount: 0,
      decodedCount: 0,
      evictedCount: 0,
      errorCount: 0,
      bytesFetched: 0,
    };

    this._initStart = performance.now();
  }

  async init() {
    const t0 = performance.now();
    try {
      const res = await fetch(this.manifestUrl, { signal: this.abortCtrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} ao ler manifesto ${this.manifestUrl}`);
      this.manifest = await res.json();
      this.totalFrames = Number(this.manifest.frame_count) || 0;
      if (this.rangeEnd === null || this.rangeEnd >= this.totalFrames) {
        this.rangeEnd = Math.max(0, this.totalFrames - 1);
      }
      this.rangeStart = Math.max(0, Math.min(this.rangeStart, this.rangeEnd));
      this.targetAbsIndex = this.rangeStart;
      this.metrics.manifestLoadMs = Math.round(performance.now() - t0);
      this.isReady = true;
      this.resize();
      return this.manifest;
    } catch (err) {
      this.metrics.errorCount += 1;
      console.warn(`[AURUM:${this.id}] Falha ao carregar manifesto:`, err);
      return null;
    }
  }

  setRange(startIdx, endIdx) {
    if (!this.isReady) return;
    this.rangeStart = Math.max(0, Math.min(startIdx, this.totalFrames - 1));
    this.rangeEnd = Math.max(this.rangeStart, Math.min(endIdx, this.totalFrames - 1));
    this.lastDrawnAbsIndex = -1;
    this.warmWave1();
  }

  getActiveFrameCount() {
    return Math.max(1, this.rangeEnd - this.rangeStart + 1);
  }

  frameUrl(absIdx) {
    const num = String(absIdx + 1).padStart(4, '0');
    return `${this.baseUrl}/frame-${num}.webp`;
  }

  resize() {
    if (!this.canvas || !this.manifest) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const maxW = this.manifest.width || 1280;
    const maxH = this.manifest.height || 720;
    const targetW = Math.min(Math.round(rect.width * dpr), maxW);
    const targetH = Math.min(Math.round(rect.height * dpr), maxH);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = Math.max(1, targetW);
      this.canvas.height = Math.max(1, targetH);
      this.lastDrawnAbsIndex = -1;
      this.renderCurrent();
    }
  }

  /**
   * Onda 1: quadro inicial + 6 vizinhos + 8 âncoras distribuídas no intervalo ativo.
   */
  warmWave1() {
    if (!this.isReady) return;
    const count = this.getActiveFrameCount();
    const priorityIndices = [];

    for (let i = 0; i < Math.min(6, count); i += 1) {
      priorityIndices.push(this.rangeStart + i);
    }

    const anchors = 8;
    for (let a = 1; a <= anchors; a += 1) {
      const idx = this.rangeStart + Math.round((a / anchors) * (count - 1));
      if (!priorityIndices.includes(idx)) priorityIndices.push(idx);
    }

    priorityIndices.forEach((idx) => this.enqueue(idx, true));
    this.pumpQueue();
  }

  /**
   * Onda 2: pré-carregamento da vizinhança imediata do scroll (±8 quadros).
   */
  warmNeighborhood(centerAbsIdx) {
    if (!this.isReady) return;
    const offsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 6, -6, 8, -8];
    for (const off of offsets) {
      const idx = centerAbsIdx + off;
      if (idx >= this.rangeStart && idx <= this.rangeEnd) {
        if (!this.bitmapLRU.has(idx)) {
          this.enqueue(idx, Math.abs(off) <= 2);
        }
      }
    }
    this.pumpQueue();
  }

  /**
   * Onda 3: aquecimento ocioso dos quadros restantes do intervalo ativo.
   */
  scheduleIdleWarm() {
    if (!this.isReady || !this.isActive || this.idleHandle !== null) return;
    const schedule = window.requestIdleCallback || ((cb) => window.setTimeout(cb, 120));
    this.idleHandle = schedule(() => {
      this.idleHandle = null;
      if (!this.isActive || document.hidden) return;
      let added = 0;
      for (let idx = this.rangeStart; idx <= this.rangeEnd && added < 6; idx += 1) {
        if (!this.blobCache.has(idx) && !this.inFlight.has(idx) && !this.failedSet.has(idx)) {
          this.enqueue(idx, false);
          added += 1;
        }
      }
      this.pumpQueue();
      if (added > 0) this.scheduleIdleWarm();
    });
  }

  setActive(active) {
    this.isActive = active;
    if (active) {
      this.warmNeighborhood(this.targetAbsIndex);
      this.scheduleIdleWarm();
    } else {
      // Libera VRAM excedente quando esta cena sai da viewport ativa
      this.trimLRU(4);
    }
  }

  setProgress(progress) {
    if (!this.isReady) return { absIndex: this.rangeStart, relIndex: 0, count: 1 };
    const clamped = Math.max(0, Math.min(1, progress));
    const count = this.getActiveFrameCount();
    const relIndex = Math.round(clamped * (count - 1));
    const absIndex = this.rangeStart + relIndex;

    if (absIndex !== this.targetAbsIndex) {
      this.targetAbsIndex = absIndex;
      if (this.isActive) {
        this.warmNeighborhood(absIndex);
      }
    }
    this.renderCurrent();
    return { absIndex, relIndex, count };
  }

  enqueue(absIdx, highPriority = false) {
    if (
      absIdx < 0 ||
      absIdx >= this.totalFrames ||
      this.bitmapLRU.has(absIdx) ||
      this.inFlight.has(absIdx) ||
      this.queuedSet.has(absIdx) ||
      this.failedSet.has(absIdx)
    ) {
      return;
    }
    this.queuedSet.add(absIdx);
    if (highPriority) {
      this.queue.unshift(absIdx);
    } else {
      this.queue.push(absIdx);
    }
  }

  pumpQueue() {
    while (this.inFlight.size < this.maxConcurrent && this.queue.length > 0) {
      const nextIdx = this.queue.shift();
      this.queuedSet.delete(nextIdx);
      if (this.bitmapLRU.has(nextIdx) || this.inFlight.has(nextIdx)) continue;
      this.loadAndDecode(nextIdx);
    }
  }

  async loadAndDecode(absIdx) {
    this.inFlight.add(absIdx);
    try {
      let blob = this.blobCache.get(absIdx);
      if (!blob) {
        const res = await fetch(this.frameUrl(absIdx), { signal: this.abortCtrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        blob = await res.blob();
        this.blobCache.set(absIdx, blob);
        this.metrics.fetchedCount += 1;
        this.metrics.bytesFetched += blob.size;
      }

      const bitmap = await createImageBitmap(blob);
      this.putLRU(absIdx, bitmap);
      this.metrics.decodedCount += 1;

      if (this.metrics.firstFrameMs === 0) {
        this.metrics.firstFrameMs = Math.round(performance.now() - this._initStart);
      }

      if (absIdx === this.targetAbsIndex || this.lastDrawnAbsIndex === -1) {
        this.renderCurrent();
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        this.metrics.errorCount += 1;
        this.failedSet.add(absIdx);
      }
    } finally {
      this.inFlight.delete(absIdx);
      this.pumpQueue();
    }
  }

  putLRU(absIdx, bitmap) {
    if (this.bitmapLRU.has(absIdx)) {
      const prev = this.bitmapLRU.get(absIdx);
      this.bitmapLRU.delete(absIdx);
      if (prev && prev !== bitmap) prev.close?.();
    }
    this.bitmapLRU.set(absIdx, bitmap);
    this.trimLRU(this.isActive ? this.maxDecoded : 4);
  }

  touchLRU(absIdx, bitmap) {
    this.bitmapLRU.delete(absIdx);
    this.bitmapLRU.set(absIdx, bitmap);
  }

  trimLRU(limit) {
    while (this.bitmapLRU.size > limit) {
      const iter = this.bitmapLRU.keys();
      let candidate = iter.next().value;
      if (candidate === this.lastDrawnAbsIndex) {
        const second = iter.next().value;
        if (second === undefined) break;
        candidate = second;
      }
      const bmp = this.bitmapLRU.get(candidate);
      this.bitmapLRU.delete(candidate);
      bmp?.close?.();
      this.metrics.evictedCount += 1;
    }
  }

  findNearestLoaded(targetIdx) {
    if (this.bitmapLRU.has(targetIdx)) return targetIdx;
    const span = this.getActiveFrameCount();
    for (let d = 1; d < span; d += 1) {
      const prev = targetIdx - d;
      if (prev >= this.rangeStart && this.bitmapLRU.has(prev)) return prev;
      const next = targetIdx + d;
      if (next <= this.rangeEnd && this.bitmapLRU.has(next)) return next;
    }
    return -1;
  }

  renderCurrent() {
    if (!this.ctx || !this.canvas.width || !this.canvas.height) return;
    const drawIdx = this.findNearestLoaded(this.targetAbsIndex);
    if (drawIdx === -1) return;
    if (drawIdx === this.lastDrawnAbsIndex) return;

    const bmp = this.bitmapLRU.get(drawIdx);
    if (!bmp) return;
    this.touchLRU(drawIdx, bmp);

    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const imgRatio = bmp.width / bmp.height;
    const canvasRatio = cw / ch;

    let sx = 0;
    let sy = 0;
    let sw = bmp.width;
    let sh = bmp.height;

    if (canvasRatio > imgRatio) {
      sh = bmp.width / canvasRatio;
      sy = (bmp.height - sh) * 0.5;
    } else {
      sw = bmp.height * canvasRatio;
      sx = (bmp.width - sw) * 0.5;
    }

    this.ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, cw, ch);
    this.lastDrawnAbsIndex = drawIdx;

    if (!this.canvasRevealed && this.mediaLayer) {
      this.canvasRevealed = true;
      this.mediaLayer.classList.add('is-canvas-ready');
    }

    this.onFrameDrawn?.(drawIdx);
  }

  /**
   * Amostragem de QA para comprovar ausência de quadros pretos no canvas.
   */
  sampleBrightness() {
    if (!this.ctx || !this.canvas.width || !this.canvas.height || !this.canvasRevealed) {
      return null;
    }
    try {
      const x = Math.floor(this.canvas.width * 0.5);
      const y = Math.floor(this.canvas.height * 0.5);
      const data = this.ctx.getImageData(Math.max(0, x - 4), Math.max(0, y - 4), 8, 8).data;
      let sum = 0;
      const pixels = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      }
      return Math.round(sum / pixels);
    } catch {
      return null;
    }
  }

  getSnapshot() {
    return {
      id: this.id,
      isReady: this.isReady,
      isActive: this.isActive,
      canvasRevealed: this.canvasRevealed,
      rangeStart: this.rangeStart,
      rangeEnd: this.rangeEnd,
      activeFrameCount: this.getActiveFrameCount(),
      targetAbsIndex: this.targetAbsIndex,
      lastDrawnAbsIndex: this.lastDrawnAbsIndex,
      lruSize: this.bitmapLRU.size,
      maxDecoded: this.maxDecoded,
      blobCachedCount: this.blobCache.size,
      estimatedLruMiB: Number((this.bitmapLRU.size * 3.52).toFixed(1)),
      centerLuma: this.sampleBrightness(),
      ...this.metrics,
    };
  }

  destroy() {
    this.abortCtrl.abort();
    if (this.idleHandle !== null && window.cancelIdleCallback) {
      window.cancelIdleCallback(this.idleHandle);
    }
    for (const bmp of this.bitmapLRU.values()) {
      bmp?.close?.();
    }
    this.bitmapLRU.clear();
    this.blobCache.clear();
    this.queue.length = 0;
    this.queuedSet.clear();
  }
}
