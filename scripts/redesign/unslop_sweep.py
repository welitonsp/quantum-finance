"""Varredura por token (sem parsear strings): só troca classes Tailwind específicas."""
import glob
import re
import sys

ROOT = sys.argv[1]
V = r'((?:[a-z0-9-]+:|\[[^\]\s]+\]:)*)'      # variantes
B = r'(?<![\w\-\[/.:])'                       # início de token
E = r'(?![\w\-/])'                            # fim de token (sem /alpha)
ALPHA = r'(/\d{1,3}|/\[[^\]\s]+\])?'

COLOR = re.compile(
    B + V + r'(text|bg|border-[trblxy]|border|ring-offset|ring|from|via|to|shadow|fill|stroke|outline|decoration|divide|placeholder|accent|caret)-'
    r'(cyan|purple|violet|indigo|fuchsia)-(\d{2,3})' + ALPHA + r'(?![\w\-])'
)


def color(m):
    var, prop, fam, level, alpha = m.group(1), m.group(2), m.group(3), int(m.group(4)), m.group(5) or ''
    accent = fam == 'cyan'
    if prop in ('text', 'fill', 'stroke', 'placeholder', 'caret', 'decoration', 'accent'):
        return f'{var}{prop}-quantum-accent' if accent else f'{var}{prop}-quantum-fgMuted'
    if prop.startswith('border') or prop in ('ring', 'divide', 'outline', 'ring-offset'):
        return f'{var}{prop}-quantum-accent{alpha or "/30"}' if accent else f'{var}{prop}-quantum-border'
    if prop == 'bg':
        if alpha:
            return f'{var}bg-quantum-accent{alpha}' if accent else f'{var}bg-quantum-bgSecondary'
        if 400 <= level <= 700:
            return f'{var}bg-quantum-accent'
        if level < 400:
            return f'{var}bg-quantum-accent/10' if accent else f'{var}bg-quantum-bgSecondary'
        return f'{var}bg-quantum-bgSecondary'
    return '\x00'          # shadow/from/via/to coloridos: remover


SUBS = [
    (re.compile(B + V + r'font-(?:black|extrabold|bold)' + E), r'\1font-semibold'),
    (re.compile(B + V + r'text-\[(?:8|9|10)px\]' + E), r'\1text-[11px]'),
    (re.compile(B + V + r'transition-all' + E), r'\1transition-colors'),
]
REMOVE = [
    re.compile(B + V + r'uppercase' + E),
    re.compile(B + V + r'tracking-(?:wide|wider|widest|\[0\.[0-9]+em\]|\[[0-9.]+px\])' + E),
    re.compile(B + V + r'shadow-\[0_0_[^\]\s]+\]' + E),
    re.compile(B + V + r'drop-shadow-\[[^\]\s]+\]' + E),
    re.compile(B + V + r'(?:group-)?hover:scale-1[0-9]{2}' + E),
    re.compile(B + r'animate-(?:float|shimmer)' + E),
    re.compile(B + r'shimmer-text' + E),
]


def drop(text, rx):
    # remove o token junto com UM espaço vizinho, sem mexer no resto da linha
    text = re.sub(r'[ \t]' + rx.pattern, '', text)
    return rx.sub('', text)


changed = 0
for path in glob.glob(f'{ROOT}/**/*.tsx', recursive=True):
    if '.test.' in path or '__tests__' in path:
        continue
    src = open(path, encoding='utf-8').read()
    out = COLOR.sub(color, src)
    out = re.sub(r'[ \t]\x00|\x00[ \t]?', '', out)
    for rx, rep in SUBS:
        out = rx.sub(rep, out)
    for rx in REMOVE:
        out = drop(out, rx)
    lines = out.split('\n')
    for i, ln in enumerate(lines):
        # bolhas decorativas desfocadas: esconder
        if re.search(r'blur-(?:2xl|3xl)', ln) and 'rounded-full' in ln and re.search(r'(?<![\w-])(absolute|fixed)(?![\w-])', ln) \
                and 'hidden' not in ln:
            lines[i] = re.sub(r'className=("|\{`)', lambda m: f'className={m.group(1)}hidden ', ln, count=1)
        # botão sólido no acento: texto com contraste do tema
        if re.search(r'(?<![\w:/-])bg-quantum-accent(?![\w/-])', lines[i]) and re.search(r'(?<![\w:-])text-white(?![\w/-])', lines[i]):
            lines[i] = re.sub(r'(?<![\w:-])text-white(?![\w/-])', 'text-[var(--q-on-accent)]', lines[i])
    out = '\n'.join(lines)
    if out != src:
        open(path, 'w', encoding='utf-8').write(out)
        changed += 1
print('arquivos alterados:', changed)
