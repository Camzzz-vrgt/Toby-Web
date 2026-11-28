# Splits every file in files/ over 18MB into 16MB .partNNN chunks for the
# jsDelivr CDN path (limit 20MB). Originals stay on disk for R2 site serving.
# Existing 30MB .partNNN chunks (turg) are re-split: concatenated then re-chunked.
import os, re, json

ROOT = r'D:\Documents\GitHub\Toby-Web\files'
PART = 16 * 1024 * 1024
LIMIT = 18 * 1024 * 1024
partre = re.compile(r'\.part\d{2,3}$', re.I)

report = {'split': [], 'resplit': [], 'skip': []}

# 1. group existing parts by base name
parts_by_base = {}
all_entries = []
for root, dirs, fs in os.walk(ROOT):
    rel_depth = os.path.relpath(root, ROOT).count(os.sep) + (0 if os.path.relpath(root, ROOT) == '.' else 1)
    if rel_depth > 3: continue
    for f in fs:
        p = os.path.join(root, f)
        try: sz = os.path.getsize(p)
        except Exception: continue
        all_entries.append((p, sz))
        if partre.search(f):
            base = partre.sub('', f)
            parts_by_base.setdefault(os.path.join(root, base), []).append(p)

# 2. oversized unsplit files
for p, sz in all_entries:
    if sz <= LIMIT or partre.search(p): continue
    chunks = []
    with open(p, 'rb') as fh:
        idx = 1
        while True:
            data = fh.read(PART)
            if not data: break
            out = f'{p}.part{idx:03d}'
            with open(out, 'wb') as o: o.write(data)
            chunks.append(out)
            idx += 1
    report['split'].append((p, len(chunks)))
    print('split', p, len(chunks), 'parts', flush=True)

# 3. sub-split oversized parts in place: chapter2.unx.part001 (30MB) becomes
# chapter2.unx.part001.part001 + .part002 (<=16MB each). The shim's generic
# parts logic reassembles them transparently - no game loader changes needed.
# The oversized original stays on disk for R2; only sub-parts go to git.
for base, plist in parts_by_base.items():
    pass  # base archives are handled by rule 2 if unsplit; parts handled here
for p, sz in all_entries:
    if sz <= LIMIT or not partre.search(p): continue
    n = 0
    with open(p, 'rb') as fh:
        idx = 1
        while True:
            data = fh.read(PART)
            if not data: break
            out = f'{p}.part{idx:03d}'
            with open(out, 'wb') as o: o.write(data)
            n += 1
            idx += 1
    report['resplit'].append((p, n))
    print('subsplit', p, n, 'parts', flush=True)

json.dump(report, open(r'X:\toby-web-devin\_junk\split-report.json', 'w'))
print('DONE split:', len(report['split']), 'resplit:', len(report['resplit']))
