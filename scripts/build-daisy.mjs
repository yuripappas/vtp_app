// Gera css/daisy.css: só os componentes do daisyUI que o app usa, com prefixo "d-".
//
// O prefixo evita colisão com as classes do style.css (.btn, .card, .badge, .modal…).
// A variável --border do daisyUI (espessura) vira --d-border, porque no tokens.css
// --border é a cor da borda.
//
// Uso (precisa de daisyui@5.7.50, postcss e postcss-selector-parser instalados):
//   NODE_PATH=<pasta>/node_modules node scripts/build-daisy.mjs <pasta>/node_modules/daisyui
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(process.env.NODE_PATH ? path.join(process.env.NODE_PATH, 'x.js') : import.meta.url);
const postcss = require('postcss');
const selectorParser = require('postcss-selector-parser');

const DAISY = process.argv[2];
if (!DAISY) { console.error('informe a pasta do daisyui'); process.exit(1); }
const PREFIX = 'd-';
const COMPONENTS = ['button', 'card', 'badge', 'stat', 'table', 'tab', 'modal', 'alert', 'input', 'select',
  'textarea', 'checkbox', 'toggle', 'radio', 'fieldset', 'label', 'progress', 'loading', 'tooltip', 'dropdown',
  'menu', 'divider', 'skeleton', 'collapse', 'list', 'avatar', 'filter', 'toast', 'indicator', 'steps', 'kbd', 'status'];
const BASE = ['properties'];
const UTILS = ['join'];

const files = [...BASE.map(b => `base/${b}.css`), ...COMPONENTS.map(c => `components/${c}.css`), ...UTILS.map(u => `utilities/${u}.css`)];
let css = files.map(f => fs.readFileSync(path.join(DAISY, f), 'utf8')).join('\n');

const prefixSel = selectorParser(root => { root.walkClasses(n => { if (!n.value.startsWith(PREFIX)) n.value = PREFIX + n.value; }); });

const plugin = {
  postcssPlugin: 'vtp-daisy',
  Rule(rule) {
    if (rule.parent?.type === 'atrule' && /keyframes/i.test(rule.parent.name)) return;
    // variantes responsivas/de estado (.sm\:btn, .hover\:btn…): o app não usa — fora
    if (/\.[\w-]*\\:/.test(rule.selector)) { const p = rule.parent; rule.remove(); if (p && p.type === 'atrule' && !p.nodes.length) p.remove(); return; }
    rule.selector = prefixSel.processSync(rule.selector);
  },
  OnceExit(root) {
    for (let i = 0; i < 6; i++) root.walkAtRules(a => { if (a.nodes && !a.nodes.length) a.remove(); });
  },
  Declaration(decl) {
    if (decl.prop === '--border') decl.prop = '--d-border';
    decl.value = decl.value.replace(/var\(--border([,)])/g, 'var(--d-border$1');
  },
};

const out = await postcss([plugin]).process(css, { from: undefined });
const banner = `/* daisyUI 5.7.50 (MIT) — subconjunto com prefixo "${PREFIX}", gerado por scripts/build-daisy.mjs. Não editar à mão. */\n`;
fs.writeFileSync('css/daisy.css', banner + out.css.replace(/\/\*![^*]*\*\//g, ''));
console.log('css/daisy.css', (out.css.length / 1024).toFixed(0), 'KB ·', COMPONENTS.length, 'componentes');
