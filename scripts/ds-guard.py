"""Guarda da padronização visual: garante que só a aparência mudou.

Compara cada arquivo JS/HTML alterado com a versão de referência no git, depois de
neutralizar tudo o que é apresentação:
  - conteúdo de atributos style="..." e class="..." (inclusive com ${...} dentro);
  - atribuições .style.x = ..., .style.cssText = ..., .className = ...;
  - nomes de token var(--x) (renomear token não muda comportamento);
  - cores literais ('#abc') e cor('--token', '#abc') de gráfico;
  - trechos entre // ds:visual e // ds:/visual (configuração só visual, revisada à mão).
Se sobrar qualquer diferença, ela é listada e o script sai com código 1.

Uso: python3 scripts/ds-guard.py [ref=HEAD] [arquivos...]
"""
import re, subprocess, sys, difflib

ref = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].endswith(('.js', '.html')) else 'HEAD'
files = [a for a in sys.argv[1:] if a.endswith(('.js', '.html'))]
if not files:
    out = subprocess.run(['git', 'diff', '--name-only', ref, '--', 'js', 'index.html'], capture_output=True, text=True).stdout
    files = [f for f in out.split() if f.endswith(('.js', '.html'))]

ALLOW = set(a.strip() for a in open('scripts/ds-guard.allow', encoding='utf-8').read().split('\n')
            if a.strip() and not a.startswith('#')) if __import__('os').path.exists('scripts/ds-guard.allow') else set()


def strip_attr(src, name):
    # remove o atributo inteiro (com o espaço antes), para que acrescentar class/style
    # num elemento que não tinha também conte como mudança só visual
    out, i = [], 0
    pat = re.compile(r'\s*\b' + name + r'\s*=\s*"')
    while True:
        m = pat.search(src, i)
        if not m:
            out.append(src[i:]); break
        out.append(src[i:m.start()])
        j, depth = m.end(), 0
        while j < len(src):
            c = src[j]
            if src.startswith('${', j):
                depth += 1; j += 2; continue
            if c == '}' and depth:
                depth -= 1
            elif c == '"' and not depth:
                break
            j += 1
        i = j + 1
    return ''.join(out)


def norm(src):
    # trechos marcados como só visuais (ex.: cores e fonte de gráfico) ficam de fora
    src = re.sub(r'//\s*ds:visual\b.*?//\s*ds:/visual[^\n]*', '', src, flags=re.S)
    src = strip_attr(src, 'style')
    src = strip_attr(src, 'class')
    src = re.sub(r'\.style\.cssText\s*=\s*([\'"`]).*?\1', '.style=§', src, flags=re.S)
    src = re.sub(r'\.style\.(cssText|[a-zA-Z]+)\s*=\s*[^;\n]+', '.style=§', src)
    src = re.sub(r'\.className\s*=\s*[^;\n]+', '.className=§', src)
    src = re.sub(r'var\(--[\w-]+(\s*,\s*[^)]*)?\)', 'var(§)', src)
    src = re.sub(r"(['\"])#[0-9a-fA-F]{3,8}\1", "'§'", src)            # cor literal
    src = re.sub(r"\bcor\(\s*'--[\w-]+'\s*,\s*'§'\s*\)", "'§'", src)       # cor('--token', '#fallback')
    src = re.sub(r"_?lc\(\s*'([\w-]+)'\s*,\s*\d+\s*,", r"lc('\1',§,", src)  # tamanho de ícone
    return [l.rstrip() for l in src.split('\n') if l.strip()]


bad = 0
for f in files:
    try:
        old = subprocess.run(['git', 'show', f'{ref}:{f}'], capture_output=True, text=True, check=True).stdout
    except subprocess.CalledProcessError:
        continue
    new = open(f, encoding='utf-8').read()
    d = [l for l in difflib.unified_diff(norm(old), norm(new), lineterm='', n=0)
         if l[:1] in '+-' and not l.startswith(('+++', '---'))]
    # difflib às vezes realinha uma linha intacta como -/+; cancela os pares idênticos
    from collections import Counter
    plus = Counter(l[1:].strip() for l in d if l[0] == '+'); minus = Counter(l[1:].strip() for l in d if l[0] == '-')
    both = plus & minus
    d = [l for l in d if l[1:].strip() not in both and l[1:].strip() not in ALLOW]
    if d:
        bad += 1
        print(f'✗ {f}: {len(d)} linha(s) com mudança além do visual')
        for l in d[:12]:
            print('   ', l[:200])
    else:
        print(f'✓ {f}')
sys.exit(1 if bad else 0)
