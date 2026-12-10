# Builds one self-contained, ready-to-paste instruction file per app: app notes + all launcher rules + the update format part it uses.
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
rules = (root / 'docs/LAUNCHER_RULES.md').read_text(encoding='utf-8')
rules = rules.split('\n', 3)[3]  # drop title and the "give this file" intro
fmt = (root / 'docs/UPDATE_FORMAT.md').read_text(encoding='utf-8')
def part(start, end):
    s = fmt.index(start); e = fmt.index(end, s) if end else len(fmt)
    return fmt[s:e].rstrip('-\n ') + '\n'
A = part('## A. Setup file', '## B. Update package')
B = part('## B. Update package', '## Publishing an update')
PUB = part('## Publishing an update', '## Checklist for a new version')
apps = {'Simbah-PC-Optimizer.md': A, 'Kebnekaise-Trader.md': A, 'DonutTrader.md': B, 'New-app-template.md': A}
for name, fmtpart in apps.items():
    body = (root / 'docs/apps' / name).read_text(encoding='utf-8')
    body = body.replace('Read LAUNCHER_RULES.md first. ', '').replace('Read LAUNCHER_RULES.md first.\n', '')
    body = re.sub(r'\(see UPDATE_FORMAT\.md\)', '(see "Update format" below)', body)
    text = ('> Paste this whole file into the instructions of this app\'s Claude project. It is complete: you need no other file.\n'
            '> Everything inside the app and the code is in English.\n\n' + body.rstrip() +
            '\n\n---\n\n# Rules for every app in Simbah Launcher\n\n' + rules.strip() +
            '\n\n---\n\n# Update format\n\n' + fmtpart + '\n' + PUB)
    text = text.replace('See UPDATE_FORMAT.md, part A.', 'See "Update format" below.').replace('See UPDATE_FORMAT.md, part B.', 'See "Update format" below.')
    text = text.replace('The full update format is in UPDATE_FORMAT.md.', '')
    (out / name).write_text(text, encoding='utf-8')
    print(name, len(text))
