import { FrameSequencePlayer } from './engine/frameSequencePlayer.js';
import { ScrollDirector } from './engine/scrollDirector.js';
import { initTelemetryOverlay } from './ui/telemetryOverlay.js';

const header = document.querySelector('[data-header]');
const globalProgressBar = document.querySelector('[data-global-progress]');
const scenePill = document.querySelector('[data-scene-pill]');
const navLinks = Array.from(document.querySelectorAll('.nav-desktop .nav-link'));
const sections = Array.from(document.querySelectorAll('main > section[id]'));

// ============================================================================
// 1. DUAS SEQUÊNCIAS INDEPENDENTES (LRU 20 QUADROS CADA, CAMINHOS RELATIVOS)
// ============================================================================
const scene01Track = document.querySelector('[data-scene-track="scene01"]');
const scene01Canvas = document.querySelector('[data-scene-canvas="scene01"]');
const scene01Layer = document.querySelector('[data-scene-layer="scene01"]');
const scene01Fill = document.querySelector('[data-scene-fill="scene01"]');
const scene01Counter = document.querySelector('[data-scene-counter="scene01"]');
const scene01Phase = document.querySelector('[data-scene-phase="scene01"]');
const scene01Acts = Array.from(document.querySelectorAll('[data-scene01-act]'));

const scene02Track = document.querySelector('[data-scene-track="scene02"]');
const scene02Canvas = document.querySelector('[data-scene-canvas="scene02"]');
const scene02Layer = document.querySelector('[data-scene-layer="scene02"]');
const scene02Fill = document.querySelector('[data-scene-fill="scene02"]');
const scene02Counter = document.querySelector('[data-scene-counter="scene02"]');
const scene02Phase = document.querySelector('[data-scene-phase="scene02"]');
const scene02Acts = Array.from(document.querySelectorAll('[data-scene02-act]'));
const scene02ModeBtns = Array.from(document.querySelectorAll('[data-scene02-mode]'));

const scene01Player = new FrameSequencePlayer({
  id: 'scene01',
  canvas: scene01Canvas,
  mediaLayer: scene01Layer,
  baseUrl: './media/scene01-96f',
  manifestUrl: './media/scene01-96f/manifest.json',
  maxDecoded: 20,
  maxConcurrent: 4,
  startIndex: 0,
  endIndex: 95,
});

const scene02Player = new FrameSequencePlayer({
  id: 'scene02',
  canvas: scene02Canvas,
  mediaLayer: scene02Layer,
  baseUrl: './media/scene02-144f',
  manifestUrl: './media/scene02-144f/manifest.json',
  maxDecoded: 20,
  maxConcurrent: 4,
  startIndex: 95,
  endIndex: 143,
});

function setActiveAct(acts, activeIndex) {
  acts.forEach((el, idx) => {
    el.classList.toggle('is-active', idx === activeIndex);
  });
}

function updateScene01UI(progress, info) {
  if (scene01Fill) scene01Fill.style.transform = `scaleX(${progress.toFixed(4)})`;
  if (scene01Counter) {
    const cur = String(info.relIndex + 1).padStart(2, '0');
    const tot = String(info.count).padStart(2, '0');
    const sec = (info.absIndex / 12).toFixed(2);
    scene01Counter.textContent = `Q ${cur}/${tot} • ${sec}s`;
  }

  let actIdx = 0;
  let phaseLabel = 'ENTRADA NA CAVA';
  if (progress >= 0.72) {
    actIdx = 2;
    phaseLabel = 'CLÍMAX FRONTAL & TRANSIÇÃO';
  } else if (progress >= 0.32) {
    actIdx = 1;
    phaseLabel = 'APROXIMAÇÃO PROGRESSIVA';
  }
  setActiveAct(scene01Acts, actIdx);
  if (scene01Phase) scene01Phase.textContent = phaseLabel;
}

function updateScene02UI(progress, info) {
  if (scene02Fill) scene02Fill.style.transform = `scaleX(${progress.toFixed(4)})`;
  if (scene02Counter) {
    const cur = String(info.relIndex + 1).padStart(2, '0');
    const tot = String(info.count).padStart(2, '0');
    const sec = (info.absIndex / 12).toFixed(2);
    scene02Counter.textContent = `Q ${cur}/${tot} • ${sec}s`;
  }

  let actIdx = 0;
  let phaseLabel = 'REDUÇÃO E POSICIONAMENTO';
  if (progress >= 0.66) {
    actIdx = 2;
    phaseLabel = 'BASCULAMENTO E DESPEJO';
  } else if (progress >= 0.32) {
    actIdx = 1;
    phaseLabel = 'ELEVAÇÃO HIDRÁULICA';
  }
  setActiveAct(scene02Acts, actIdx);
  if (scene02Phase) scene02Phase.textContent = phaseLabel;
}

scene02ModeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.getAttribute('data-scene02-mode');
    scene02ModeBtns.forEach((b) => {
      const active = b === btn;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    if (mode === 'full') {
      scene02Player.setRange(0, 143);
    } else {
      scene02Player.setRange(95, 143);
    }
    const p = director.tracks[1]?.smoothProgress || 0;
    const info = scene02Player.setProgress(p);
    updateScene02UI(p, info);
  });
});

// ============================================================================
// 2. DIRETOR DE SCROLL NATIVO REVERSÍVEL
// ============================================================================
const director = new ScrollDirector({
  tracks: [
    {
      element: scene01Track,
      onResize: () => scene01Player.resize(),
      onVisibilityChange: (visible) => {
        scene01Player.setActive(visible);
        if (visible && !scene02TrackInHeroZone()) {
          scene02Player.trimLRU(4);
        }
      },
      onUpdate: (progress, enabled) => {
        if (!enabled) return;
        const info = scene01Player.setProgress(progress);
        updateScene01UI(progress, info);
      },
    },
    {
      element: scene02Track,
      onResize: () => scene02Player.resize(),
      onVisibilityChange: (visible) => {
        scene02Player.setActive(visible);
        if (visible) {
          scene01Player.trimLRU(4);
        }
      },
      onUpdate: (progress, enabled) => {
        if (!enabled) return;
        const info = scene02Player.setProgress(progress);
        updateScene02UI(progress, info);
      },
    },
  ],
  onGlobalProgress: (globalProgress, scrollY) => {
    if (header) header.classList.toggle('is-solid', scrollY > 36);
    if (globalProgressBar) {
      globalProgressBar.style.transform = `scaleX(${globalProgress.toFixed(4)})`;
    }

    const probeY = scrollY + (window.innerHeight || 1) * 0.35;
    let currentId = 'hero';
    for (const sec of sections) {
      const top = sec.offsetTop;
      if (probeY >= top && probeY < top + sec.offsetHeight) {
        currentId = sec.id;
        break;
      }
    }

    navLinks.forEach((link) => {
      link.classList.toggle('is-active', link.getAttribute('href') === `#${currentId}`);
    });

    if (scenePill) {
      const labels = {
        hero: 'CENA 01 // APROXIMAÇÃO',
        operacao: 'CENA 02 // DESPEJO',
        engenharia: '03 // ENGENHARIA',
        geologia: '04 // GEOLOGIA',
        sustentabilidade: '05 // RESPONSABILIDADE',
        contato: '06 // CONTATO',
      };
      scenePill.textContent = labels[currentId] || 'AURUM MASTER';
    }
  },
});

function scene02TrackInHeroZone() {
  if (!scene02Track) return false;
  const r = scene02Track.getBoundingClientRect();
  return r.top < window.innerHeight;
}

(async function bootSequences() {
  if (!director.isSequenceEnabled) return;

  await scene01Player.init();
  scene01Player.setActive(true);
  scene01Player.warmWave1();
  const s1Info = scene01Player.setProgress(director.tracks[0].smoothProgress);
  updateScene01UI(director.tracks[0].smoothProgress, s1Info);

  await scene02Player.init();
  scene02Player.enqueue(95, true);
  scene02Player.enqueue(96, false);
  scene02Player.pumpQueue();
})();

// ============================================================================
// 3. REVEAL EDITORIAL, MENU MOBILE E FORMULÁRIO DEMONSTRATIVO LOCAL
// ============================================================================
const revealNodes = Array.from(document.querySelectorAll('[data-reveal]'));
if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
  revealNodes.forEach((el) => el.classList.add('is-visible'));
} else {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -30px 0px' },
  );
  revealNodes.forEach((el) => io.observe(el));
}

const menuToggle = document.querySelector('[data-menu-toggle]');
const drawer = document.querySelector('[data-drawer]');
const drawerClosers = Array.from(document.querySelectorAll('[data-drawer-close]'));

function setDrawer(open) {
  if (!drawer || !menuToggle) return;
  drawer.hidden = !open;
  menuToggle.setAttribute('aria-expanded', String(open));
  document.body.style.overflow = open ? 'hidden' : '';
  if (open) {
    drawer.querySelector('.icon-close')?.focus();
  } else {
    menuToggle.focus();
  }
}

menuToggle?.addEventListener('click', () => setDrawer(drawer.hidden));
drawerClosers.forEach((el) => el.addEventListener('click', () => setDrawer(false)));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drawer && !drawer.hidden) setDrawer(false);
});

const form = document.querySelector('[data-contact-form]');
const resultBox = document.querySelector('[data-form-result]');
const resultPre = document.querySelector('[data-form-summary]');
const copyBtn = document.querySelector('[data-copy-btn]');
const mailtoBtn = document.querySelector('[data-mailto-btn]');
const resetBtn = document.querySelector('[data-reset-btn]');
let preparedText = '';

function setErr(input, msg) {
  const errEl = document.getElementById(input.getAttribute('aria-describedby'));
  if (msg) {
    input.setAttribute('aria-invalid', 'true');
    if (errEl) errEl.textContent = msg;
  } else {
    input.removeAttribute('aria-invalid');
    if (errEl) errEl.textContent = '';
  }
}

form?.addEventListener('submit', (e) => {
  e.preventDefault();
  const nome = form.elements.namedItem('nome');
  const org = form.elements.namedItem('organizacao');
  const email = form.elements.namedItem('email');
  const frente = form.elements.namedItem('frente');
  const msg = form.elements.namedItem('mensagem');

  const checks = [
    [nome, nome.value.trim().length >= 2 ? '' : 'Informe seu nome completo.'],
    [org, org.value.trim().length >= 2 ? '' : 'Informe empresa ou organização.'],
    [email, /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim()) ? '' : 'Informe um e-mail válido.'],
    [frente, frente.value ? '' : 'Selecione uma frente de interesse.'],
    [msg, msg.value.trim().length >= 12 ? '' : 'Escreva pelo menos 12 caracteres.'],
  ];

  let firstBad = null;
  for (const [el, err] of checks) {
    setErr(el, err);
    if (err && !firstBad) firstBad = el;
  }
  if (firstBad) {
    firstBad.focus();
    if (resultBox) resultBox.hidden = true;
    return;
  }

  preparedText = [
    'AURUM MINING — Solicitação Demonstrativa Local',
    `Nome: ${nome.value.trim()}`,
    `Organização: ${org.value.trim()}`,
    `E-mail: ${email.value.trim()}`,
    `Frente: ${frente.value}`,
    `Mensagem: ${msg.value.trim()}`,
  ].join('\n');

  if (resultPre) resultPre.textContent = preparedText;
  if (mailtoBtn) {
    mailtoBtn.href = `mailto:institucional@aurum-mining.example?subject=${encodeURIComponent(
      `[AURUM MINING Demo] ${frente.value} — ${org.value.trim()}`,
    )}&body=${encodeURIComponent(preparedText)}`;
  }
  if (resultBox) resultBox.hidden = false;
});

form?.addEventListener('input', (e) => {
  if (e.target?.getAttribute?.('aria-invalid') === 'true') setErr(e.target, '');
});

copyBtn?.addEventListener('click', async () => {
  if (!preparedText) return;
  try {
    await navigator.clipboard.writeText(preparedText);
    copyBtn.textContent = 'Resumo copiado';
    window.setTimeout(() => {
      copyBtn.textContent = 'Copiar resumo';
    }, 2000);
  } catch {
    copyBtn.textContent = 'Cópia manual';
  }
});

resetBtn?.addEventListener('click', () => {
  form?.reset();
  if (resultBox) resultBox.hidden = true;
  preparedText = '';
});

function getQASnapshot() {
  return {
    director: director.getStats(),
    scene01: scene01Player.getSnapshot(),
    scene02: scene02Player.getSnapshot(),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scroll: {
      y: Math.round(window.scrollY),
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
    },
  };
}

window.__AURUM_QA__ = {
  getSnapshot: getQASnapshot,
  setScene02Mode(mode) {
    document.querySelector(`[data-scene02-mode="${mode}"]`)?.click();
  },
};

initTelemetryOverlay(getQASnapshot);

window.addEventListener('pagehide', () => {
  scene01Player.destroy();
  scene02Player.destroy();
  director.destroy();
});
