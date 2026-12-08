"""Auditoria do design system VTP: gera tokens.json p/ o validador e varre JS/HTML.

Uso (na raiz do app): python3 scripts/ds-audit.py [raiz] [pasta_saida]
Saída padrão: docs/design-system/{tokens.json,scan.json}
"""
import re, json, sys, os, glob
from collections import Counter, defaultdict

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."
OUT = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else "docs/design-system")
os.chdir(ROOT)

tok_css = open('css/tokens.css', encoding='utf-8').read()
defs = dict(re.findall(r'(--[\w-]+)\s*:\s*([^;]+);', tok_css))

def resolve(v, depth=0):
    v = v.strip()
    m = re.fullmatch(r'var\((--[\w-]+)\)', v)
    if m and depth < 10 and m.group(1) in defs:
        return resolve(defs[m.group(1)], depth + 1)
    return v

res = {k: resolve(v) for k, v in defs.items()}
hexes = {v.lower() for v in res.values() if re.fullmatch(r'#[0-9a-fA-F]{3,8}', v)}
tokens = {
    'colors': sorted(hexes | {'#fff', '#000'}),
    'spacing': [res[k] for k in res if k.startswith('--space-')] + ['2px', '1px'],
    'font_sizes': [res[k] for k in res if k.startswith('--text-') and res[k].endswith('px')],
    'font_weights': [res[k] for k in res if k.startswith('--weight-')],
    'line_heights': [res[k] for k in res if k.startswith('--leading-')],
    'border_radii': [res[k] for k in res if k.startswith('--radius-')] + ['50%'],
    'transitions': [res[k] for k in res if k.startswith('--dur-')],
}
json.dump(tokens, open(f'{OUT}/tokens.json', 'w'), indent=1)

# todas as variáveis definidas em qualquer CSS/JS/HTML
all_defined = set()
files_css = glob.glob('css/*.css')
files_js = sorted(glob.glob('js/*.js'))
files_html = ['index.html']
for f in files_css + files_js + files_html:
    all_defined |= set(re.findall(r'(--[\w-]+)\s*:', open(f, encoding='utf-8').read()))

LEGACY = ['--purple', '--purple2', '--purple-light', '--purple-xlight', '--orange', '--orange-light',
          '--orange-dark', '--lilac', '--lilac-light', '--green', '--green-light', '--red', '--red-light',
          '--yellow', '--yellow-light', '--text', '--text2', '--muted', '--surface', '--surface2',
          '--border2', '--r6', '--r8', '--r10', '--r12', '--r16']
font_scale = set(tokens['font_sizes'])
space_scale = set(tokens['spacing']) | {'0'}
radius_scale = set(tokens['border_radii'])

report = {'files': {}, 'totals': Counter(), 'off_colors': Counter(), 'off_font': Counter(),
          'off_space': Counter(), 'off_radius': Counter(), 'legacy': Counter(), 'undefined': Counter(),
          'new_tokens': Counter(), 'js_style_blocks': {}}

for f in files_js + files_html:
    src = open(f, encoding='utf-8').read()
    inline = re.findall(r'style\s*=\s*(["\'`])(.*?)\1', src, re.S)
    inline_txt = ' ; '.join(s for _, s in inline)
    cssText = re.findall(r'\.style\.(?:cssText\s*=|\w+\s*=)', src)
    style_blocks = re.findall(r'<style[^>]*>(.*?)</style>', src, re.S)
    hex_all = [h.lower() for h in re.findall(r'#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])', src)]
    hex_off = [h for h in hex_all if h not in hexes]
    fs = re.findall(r'font-size\s*:\s*([\d.]+px)', src)
    sp = re.findall(r'(?:padding|margin|gap)(?:-\w+)?\s*:\s*([^;"\'`]+)', src)
    sp_vals = [v for s in sp for v in re.findall(r'\d+(?:\.\d+)?px', s)]
    rad = re.findall(r'border-radius\s*:\s*([\d.]+(?:px|%))', src)
    used_vars = re.findall(r'var\((--[\w-]+)', src)
    legacy = [v for v in used_vars if v in LEGACY]
    undefined = [v for v in used_vars if v not in all_defined]
    r = {
        'inline_style': len(inline),
        'js_style_assign': len(cssText),
        'style_blocks': len(style_blocks),
        'hex_total': len(hex_all), 'hex_off': len(hex_off),
        'font_px': len(fs), 'font_off': sum(1 for v in fs if v not in font_scale),
        'space_px': len(sp_vals), 'space_off': sum(1 for v in sp_vals if v not in space_scale),
        'radius': len(rad), 'radius_off': sum(1 for v in rad if v not in radius_scale),
        'var_uses': len(used_vars), 'legacy_uses': len(legacy), 'undefined_uses': len(undefined),
    }
    report['files'][f] = r
    for k, v in r.items():
        report['totals'][k] += v
    report['off_colors'].update(hex_off)
    report['off_font'].update(v for v in fs if v not in font_scale)
    report['off_space'].update(v for v in sp_vals if v not in space_scale)
    report['off_radius'].update(v for v in rad if v not in radius_scale)
    report['legacy'].update(legacy)
    report['undefined'].update(undefined)
    report['new_tokens'].update(v for v in used_vars if v not in LEGACY)

# famílias de componentes: classes definidas nos CSS e nos <style> dos JS
fam = defaultdict(set)
FAMS = {'botao': r'btn|button|bt-', 'card': r'card', 'badge/chip/tag/pill': r'badge|chip|tag|pill|status',
        'modal/drawer/sheet': r'modal|drawer|sheet|dialog|overlay', 'tabela': r'table|tbl|grid-row|\blist-row',
        'input/campo': r'input|field|form-|select|search', 'tabs/segmentado': r'tab|seg|toggle',
        'kpi/stat': r'kpi|stat|metric', 'empty/vazio': r'empty|vazio|placeholder', 'toast/alerta': r'toast|alert|banner|notice'}
class_src = ''
for f in files_css:
    class_src += open(f, encoding='utf-8').read()
for f in files_js + files_html:
    for b in re.findall(r'<style[^>]*>(.*?)</style>', open(f, encoding='utf-8').read(), re.S):
        class_src += b
classes = set(re.findall(r'\.([a-zA-Z][\w-]*)\s*[{,:.\s>]', class_src))
for c in classes:
    for name, pat in FAMS.items():
        if re.search(pat, c, re.I):
            fam[name].add(c)
report['families'] = {k: sorted(v) for k, v in fam.items()}
report['class_count'] = len(classes)

# classes usadas no JS mas não definidas em lugar nenhum
used_cls = Counter()
for f in files_js + files_html:
    for grp in re.findall(r'class(?:Name)?\s*=\s*["\'`]([^"\'`$]+)', open(f, encoding='utf-8').read()):
        used_cls.update(grp.split())
report['classes_used_undefined'] = sorted(c for c in used_cls if c not in classes and re.fullmatch(r'[a-z][\w-]+', c))[:200]
report['classes_defined_unused'] = sorted(c for c in classes if c not in used_cls and not re.search(r'^(is-|has-)', c))

def ser(o):
    if isinstance(o, Counter):
        return o.most_common(40)
    return o
json.dump({k: ser(v) for k, v in report.items()}, open(f'{OUT}/scan.json', 'w'), indent=1, ensure_ascii=False)
t = report["totals"]
print(f"style inline: {t['inline_style']} · hex fora da paleta: {t['hex_off']} · espaçamento fora da escala: {t['space_off']}/{t['space_px']} · tokens legados: {t['legacy_uses']}/{t['var_uses']} · tokens inexistentes: {t['undefined_uses']}")
