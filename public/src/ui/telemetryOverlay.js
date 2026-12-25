/**
 * TelemetryOverlay — HUD discreto de QA ativado apenas com ?qa=1 na URL.
 */
export function initTelemetryOverlay(getState) {
  const params = new URLSearchParams(window.location.search);
  const hud = document.querySelector('[data-qa-hud]');
  if (!hud || params.get('qa') !== '1') return null;

  hud.hidden = false;
  const body = hud.querySelector('[data-qa-body]');

  const timer = window.setInterval(() => {
    const s = getState();
    if (!body) return;
    const mem = performance.memory
      ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MiB JS`
      : 'n/d';

    body.textContent = [
      `ENGINE: Nativo (GSAP nao instalado)`,
      `VIEWPORT: ${window.innerWidth}x${window.innerHeight} | SEQ: ${s.director.isSequenceEnabled ? 'ON' : 'FALLBACK'}`,
      `FPS: ${s.director.fps} | AVG: ${s.director.avgFrameMs}ms | DROP: ${s.director.droppedFrames}`,
      `CENA 01: f=${s.scene01.lastDrawnAbsIndex + 1}/${s.scene01.rangeEnd + 1} | LRU ${s.scene01.lruSize}/${s.scene01.maxDecoded} (${s.scene01.estimatedLruMiB} MiB) | LUMA ${s.scene01.centerLuma ?? '-'}`,
      `CENA 02: f=${s.scene02.lastDrawnAbsIndex + 1}/${s.scene02.rangeEnd + 1} | LRU ${s.scene02.lruSize}/${s.scene02.maxDecoded} (${s.scene02.estimatedLruMiB} MiB) | LUMA ${s.scene02.centerLuma ?? '-'}`,
      `ERROS: S1=${s.scene01.errorCount} S2=${s.scene02.errorCount} | HEAP: ${mem}`,
    ].join('\n');
  }, 250);

  return () => window.clearInterval(timer);
}
