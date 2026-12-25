/**
 * ScrollDirector — Motor nativo reversível de sincronização de scroll
 * (substituto temporário documentado enquanto GSAP ScrollTrigger não está instalado).
 *
 * Mantém progresso suavizado com inércia (lerp), 100% reversível ida/volta,
 * desativação limpa em mobile (<= 768px) e prefers-reduced-motion,
 * além de telemetria real de FPS e frames perdidos para QA.
 */
export class ScrollDirector {
  constructor({ tracks = [], onGlobalProgress = null, onTelemetry = null }) {
    this.tracks = tracks.map((t) => ({
      ...t,
      targetProgress: 0,
      smoothProgress: 0,
      isInView: false,
    }));
    this.onGlobalProgress = onGlobalProgress;
    this.onTelemetry = onTelemetry;

    this.mobileMQ = window.matchMedia('(max-width: 768px)');
    this.reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.isSequenceEnabled = !this.mobileMQ.matches && !this.reducedMQ.matches;

    this.rafId = null;
    this.lastTickTs = 0;
    this.fpsWindow = [];
    this.stats = {
      fps: 0,
      avgFrameMs: 0,
      maxFrameMs: 0,
      droppedFrames: 0,
      totalTicks: 0,
    };

    this._onScroll = this._onScroll.bind(this);
    this._onResize = this._onResize.bind(this);
    this._onModeChange = this._onModeChange.bind(this);
    this._tick = this._tick.bind(this);

    window.addEventListener('scroll', this._onScroll, { passive: true });
    window.addEventListener('resize', this._onResize, { passive: true });
    this.mobileMQ.addEventListener('change', this._onModeChange);
    this.reducedMQ.addEventListener('change', this._onModeChange);

    this._computeTargets();
    this.tracks.forEach((t) => {
      t.smoothProgress = t.targetProgress;
    });
    this._kick();
  }

  _onModeChange() {
    this.isSequenceEnabled = !this.mobileMQ.matches && !this.reducedMQ.matches;
    this._onResize();
  }

  _onScroll() {
    this._computeTargets();
    this._kick();
  }

  _onResize() {
    this.tracks.forEach((t) => t.onResize?.());
    this._computeTargets();
    this._kick();
  }

  _computeTargets() {
    const vh = window.innerHeight || 1;
    const maxScroll = Math.max(document.documentElement.scrollHeight - vh, 1);
    const globalProgress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    this.onGlobalProgress?.(globalProgress, window.scrollY);

    for (const track of this.tracks) {
      const rect = track.element.getBoundingClientRect();
      const scrollable = Math.max(rect.height - vh, 1);
      const raw = (-rect.top) / scrollable;
      track.targetProgress = Math.max(0, Math.min(1, raw));

      // Margem de pré-ativação de 0.6 viewport antes de entrar na tela
      const nearView = rect.bottom > -vh * 0.45 && rect.top < vh * 1.45;
      if (nearView !== track.isInView) {
        track.isInView = nearView;
        track.onVisibilityChange?.(nearView && this.isSequenceEnabled);
      }
    }
  }

  _kick() {
    if (this.rafId !== null) return;
    this.lastTickTs = performance.now();
    this.rafId = window.requestAnimationFrame(this._tick);
  }

  _tick(now) {
    this.rafId = null;
    const dt = Math.max(1, now - this.lastTickTs);
    this.lastTickTs = now;

    // Medição real de FPS e frames perdidos (> 24ms indica queda perceptível abaixo de ~42 FPS)
    if (dt < 250) {
      this.fpsWindow.push(dt);
      if (this.fpsWindow.length > 45) this.fpsWindow.shift();
      this.stats.totalTicks += 1;
      if (dt > 25) this.stats.droppedFrames += 1;
      if (dt > this.stats.maxFrameMs) this.stats.maxFrameMs = Number(dt.toFixed(1));
      const avg = this.fpsWindow.reduce((a, b) => a + b, 0) / this.fpsWindow.length;
      this.stats.avgFrameMs = Number(avg.toFixed(1));
      this.stats.fps = Math.round(1000 / Math.max(avg, 1));
    }

    let needsMore = false;
    const lerpFactor = 1 - Math.exp(-dt * 0.014);

    for (const track of this.tracks) {
      if (!this.isSequenceEnabled) {
        track.smoothProgress = track.targetProgress;
        track.onUpdate?.(track.smoothProgress, false);
        continue;
      }

      const diff = track.targetProgress - track.smoothProgress;
      if (Math.abs(diff) > 0.0005) {
        track.smoothProgress += diff * lerpFactor;
        needsMore = true;
      } else {
        track.smoothProgress = track.targetProgress;
      }

      track.onUpdate?.(track.smoothProgress, true);
    }

    this.onTelemetry?.(this.stats);

    if (needsMore && !document.hidden) {
      this.rafId = window.requestAnimationFrame(this._tick);
    }
  }

  getStats() {
    return {
      isSequenceEnabled: this.isSequenceEnabled,
      ...this.stats,
    };
  }

  destroy() {
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('scroll', this._onScroll);
    window.removeEventListener('resize', this._onResize);
    this.mobileMQ.removeEventListener('change', this._onModeChange);
    this.reducedMQ.removeEventListener('change', this._onModeChange);
  }
}
