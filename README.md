# AURUM MINING — Experiência Institucional Cinematográfica (MASTER V01)

Site institucional cinematográfico demonstrativo com scrollytelling sincronizado em duas sequências WebP independentes, renderização em `<canvas>` via `ImageBitmap`, gerenciamento de memória LRU (20 quadros por cena com `bitmap.close()`), carregamento progressivo em três ondas, fallback leve para mobile e suporte integral a `prefers-reduced-motion`.

> **Aviso institucional:** A **AURUM MINING** é uma marca demonstrativa fictícia desenvolvida pela Yuri StudioPro.ia. Nenhum dado corporativo, reserva mineral, volume produtivo ou certificação real é declarado. O formulário comercial opera em modo local de validação (cópia de resumo e rascunho `mailto:`), sem envio para backend externo.

---

## Requisitos

- **Node.js `>= 18`** (zero dependências externas de npm necessárias).

---

## Execução Local

```bash
# 1. Acessar a pasta do projeto
cd AURUM_MINING_MASTER

# 2. Gerar e validar o build de produção (cria dist/)
npm run build

# 3. Iniciar o preview do build de produção (http://127.0.0.1:4181/)
npm run preview
```

Modo de desenvolvimento direto sobre `public/` (`http://127.0.0.1:4180/`):

```bash
npm run dev
```

Telemetria opcional de QA em tela (FPS, frames perdidos, tamanho do cache LRU e luminância do canvas):

- Acesse `http://127.0.0.1:4181/?qa=1`

---

## Arquitetura de Arquivos

```text
AURUM_MINING_MASTER/
├── .gitignore
├── README.md
├── package.json
├── vercel.json
├── scripts/
│   ├── build.mjs                  # Gera dist/ e valida 100% dos assets, manifestos e caminhos
│   └── preview.mjs                # Servidor HTTP local (dev e preview)
└── public/
    ├── index.html                 # HTML5 semântico, SEO, Open Graph e 6 seções
    ├── favicon.svg
    ├── og-cover.jpg               # Capa social 1200x630
    ├── robots.txt
    ├── styles/
    │   ├── tokens.css             # Tokens de paleta, tipografia e escala
    │   └── master.css             # Layout editorial, sticky stages, fallback mobile e reduced-motion
    ├── src/
    │   ├── main.js                # Orquestração das 2 cenas, navegação e formulário local
    │   ├── engine/
    │   │   ├── frameSequencePlayer.js  # Canvas 2D + ImageBitmap + LRU 20 + bitmap.close() + 3 ondas
    │   │   └── scrollDirector.js       # Motor nativo reversível com inércia e matchMedia
    │   └── ui/
    │       └── telemetryOverlay.js     # HUD de QA (?qa=1)
    └── media/
        ├── scene01-96f/           # 96 quadros WebP 1280x720 + manifest.json (14,76 MiB)
        ├── scene02-144f/          # 144 quadros WebP 1280x720 + manifest.json (12,95 MiB)
        ├── scene01-posters/       # Pôsteres desktop/mobile da Cena 01
        └── scene02-posters/       # Pôsteres de continuidade e despejo da Cena 02
```

---

## Publicação no GitHub

O repositório é entregue limpo, sem `.git` inicializado, sem `node_modules` e sem arquivos temporários. Todos os arquivos individuais têm menos de `310 KiB` (sem necessidade de Git LFS).

```bash
cd AURUM_MINING_MASTER
git init
git branch -M main
git add .
git commit -m "feat: entrega comercial AURUM MINING MASTER V01"
git remote add origin https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git
git push -u origin main
```

---

## Deploy na Vercel

O arquivo `vercel.json` já está configurado:

- **Framework Preset:** `Other` (`framework: null`)
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Headers incluídos:** `Cache-Control: public, max-age=31536000, immutable` para quadros WebP/JPG em `/media/` e cabeçalhos de segurança (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`).

Passos no painel da Vercel:
1. Clique em **Add New → Project** e importe o repositório do GitHub.
2. Mantenha **Root Directory** na raiz do repositório (`./`).
3. Confirme que **Build Command** está como `npm run build` e **Output Directory** como `dist` (detectados automaticamente via `vercel.json`).
4. Clique em **Deploy**.

---

## Notas Técnicas

- **Motor de scroll:** utiliza motor nativo reversível (`ScrollDirector`), sem dependência de GSAP ou frameworks de terceiros, garantindo build instantâneo e bundle mínimo.
- **Memória GPU/RAM:** cada cena mantém no máximo `20` `ImageBitmap`s decodificados (`~70,3 MiB` RGBA) com liberação ativa via `bitmap.close()`, reduzindo automaticamente o cache da cena inativa para `4` quadros durante a transição.
- **Mobile e Acessibilidade:** em viewports `<= 768px` e em `prefers-reduced-motion: reduce`, as sequências em `<canvas>` são desativadas automaticamente em favor de pôsteres WebP leves (`< 160 KiB` por cena).
