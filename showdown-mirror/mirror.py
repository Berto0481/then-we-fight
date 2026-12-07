#!/usr/bin/env python3
"""Our own copy of the Pokémon Showdown files And Then We Fight! uses, so the site keeps working (and looks the
same) even when Showdown is down. Same folder layout as play.pokemonshowdown.com, published to Cloudflare Pages.

What's copied:
  - everything in urls.txt (made by collect.mjs: the battle screen's scripts and data, every battle sprite
    front/back/shiny/female, cries, move effects, backgrounds, type and category icons)
  - the battle screen's styles and whatever they load (fonts, images)
  - music and other files the scripts mention (audio/..., sprites/..., fx/...)
  - our trainer list, and the main page's sprite for every Pokémon in our data (first that exists of
    ani, gen5ani, home, gen5, dex; same for shiny)
Downloads are gentle (a few at a time) and conditional: on a refresh, files that didn't change aren't downloaded again.
"""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DIST = os.path.join(HERE, 'dist')
STATE = os.path.join(HERE, 'state')          # what we downloaded before (ETags), kept between runs
SD = 'https://play.pokemonshowdown.com/'
MIRROR_HOST = 'atwf-showdown.pages.dev'
MIRROR = f'https://{MIRROR_HOST}/'
WORKERS = 6
PAUSE = 0.1
UA = 'AndThenWeFight-mirror/1.0 (private group game, monthly refresh; github.com/Berto0481/then-we-fight)'

os.makedirs(DIST, exist_ok=True)
os.makedirs(STATE, exist_ok=True)
MANIFEST = os.path.join(STATE, 'manifest.json')
manifest = json.load(open(MANIFEST)) if os.path.exists(MANIFEST) else {}
stats = {'new': 0, 'changed': 0, 'same': 0, 'missing': 0, 'failed': 0}
missing, failed = [], []


def get(rel, optional=False):
    """Download SD+rel into dist/rel (if changed). Returns the file's bytes, or None if it doesn't exist."""
    rel = rel.split('?')[0].split('#')[0]
    dest = os.path.join(DIST, *rel.split('/'))
    url = SD + urllib.parse.quote(rel, safe="/-_.~!*'()")
    headers = {'User-Agent': UA}
    old = manifest.get(rel)
    if old and os.path.exists(dest):
        if old.get('etag'): headers['If-None-Match'] = old['etag']
        if old.get('lm'): headers['If-Modified-Since'] = old['lm']
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r:
                data = r.read()
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, 'wb') as fh:
                    fh.write(data)
                stats['changed' if old else 'new'] += 1
                manifest[rel] = {'etag': r.headers.get('ETag'), 'lm': r.headers.get('Last-Modified')}
                time.sleep(PAUSE)
                return data
        except urllib.error.HTTPError as e:
            if e.code == 304:
                stats['same'] += 1
                return open(dest, 'rb').read()
            if e.code in (403, 404):
                if not optional:
                    stats['missing'] += 1; missing.append(rel)
                return None
            time.sleep(3 * (attempt + 1))
        except Exception:  # noqa: BLE001
            time.sleep(3 * (attempt + 1))
    stats['failed'] += 1; failed.append(rel)
    return None


def first(cands):
    """Download the first of these that exists."""
    for c in cands:
        if get(c, optional=True) is not None:
            return c
    return None


def many(rels, fn=get):
    rels = sorted(set(r for r in rels if r))
    with ThreadPoolExecutor(WORKERS) as ex:
        return list(ex.map(fn, rels))


def main():
    with open(os.path.join(HERE, 'urls.txt')) as fh:
        listed = [l.strip() for l in fh if l.strip()]
    print(f'{len(listed)} files listed by the viewer', flush=True)
    many(listed)

    # the battle screen's styles, and whatever they load
    view = open(os.path.join(ROOT, 'app/public/battle-view.html')).read()
    css = re.findall(r'<link rel="stylesheet" href="(?:https://[^/"]+/|\{\{SD\}\})(style/[^"?]+)"', view)
    todo = list(css)
    seen = set()
    while todo:
        rel = todo.pop()
        if rel in seen: continue
        seen.add(rel)
        data = get(rel)
        if data is None or not rel.endswith('.css'): continue
        base = rel.rsplit('/', 1)[0]
        for u in re.findall(r'url\(\s*[\'"]?([^\'")]+)', data.decode('utf8', 'replace')):
            if u.startswith('data:') or u.startswith('http') and not u.startswith(SD): continue
            u = u[len(SD):] if u.startswith(SD) else (u.lstrip('/') if u.startswith('/') else os.path.normpath(os.path.join(base, u)).replace('\\', '/'))
            todo.append(u.split('?')[0].split('#')[0])

    # files the scripts mention by name (music, icon sheets, sound effects...)
    mentioned = set()
    for rel in listed:
        if rel.endswith('.js'):
            p = os.path.join(DIST, *rel.split('/'))
            if os.path.exists(p):
                text = open(p, encoding='utf8', errors='replace').read()
                for m in re.findall(r"(?:audio|sprites|fx)/[A-Za-z0-9_\-./]+?\.(?:mp3|wav|ogg|png|jpg|gif)", text):
                    mentioned.add(m)
    mentioned.add('sprites/itemicons-sheet.png')
    print(f'{len(mentioned)} more files mentioned in the scripts', flush=True)
    many(mentioned, lambda r: get(r, optional=True))

    # our trainer pictures
    battles = open(os.path.join(ROOT, 'app/public/battles.js')).read()
    trainers = re.search(r"const TRAINERS = '([^']+)'", battles).group(1).split(',')
    many([f'sprites/trainers/{t}.png' for t in trainers])

    # the main page's sprites, for every Pokémon in our data (first that exists, like the page tries them)
    mons = set()
    for m in json.load(open(os.path.join(ROOT, 'app/public/data/pokemon.json'))):
        mons.add(m['s'])
        for x in m.get('e', []) + m.get('v', []): mons.add(x['s'])
    chains = []
    for s in sorted(mons):
        chains.append([f'sprites/{d}/{s}.{"gif" if "ani" in d else "png"}' for d in ('ani', 'gen5ani', 'home', 'gen5', 'dex')])
        chains.append([f'sprites/{d}/{s}.{"gif" if "ani" in d else "png"}' for d in ('ani-shiny', 'gen5ani-shiny', 'home-shiny', 'gen5-shiny')])
    with ThreadPoolExecutor(WORKERS) as ex:
        none = [c[0] for c, got in zip(chains, ex.map(first, chains)) if not got]
    print(f'main page: {len(chains) - len(none)} of {len(chains)} sprites found', flush=True)

    # downloaded replay files: Showdown's replay player, pointed at our copy (scripts load in order, then the
    # copy's address is set before the battle data reads it)
    embed = get('js/replay-embed.js')
    if embed:
        text = embed.decode('utf8')
        assert 'scriptEl.src=url;' in text and "config/config.js" in text, 'replay-embed.js changed shape: check the patch'
        text = text.replace(SD, MIRROR).replace('scriptEl.src=url;', 'scriptEl.src=url;scriptEl.async=false;')
        text = re.sub(r"(requireScript\('[^']*config/config\.js[^']*'\);)",
                      r"\1\nrequireScript('data:text/javascript,Config.routes.client%3D%22" + MIRROR_HOST + r"%22%3B');", text, count=1)
        with open(os.path.join(DIST, 'js', 'replay-embed-atwf.js'), 'w') as fh:
            fh.write('/* Pokémon Showdown replay player (MIT, Guangcong Luo), loading from our copy of the files. */\n' + text)

    # serving: anyone may load these (the battle screen runs on another site); short cache for code and data
    with open(os.path.join(DIST, '_headers'), 'w') as fh:
        fh.write('/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=604800\n'
                 '/js/*\n  Cache-Control: public, max-age=86400\n/data/*\n  Cache-Control: public, max-age=86400\n'
                 '/config/*\n  Cache-Control: public, max-age=86400\n/style/*\n  Cache-Control: public, max-age=86400\n')
    # a real 404 for files that aren't here (without it, Cloudflare answers every unknown path with the home page)
    with open(os.path.join(DIST, '404.html'), 'w') as fh:
        fh.write('<!doctype html><title>Not found</title><p>Not found.</p>')
    with open(os.path.join(DIST, 'index.html'), 'w') as fh:
        fh.write('<!doctype html><title>And Then We Fight! files</title><p>A copy of the Pokémon Showdown files a private game uses. '
                 'Pokémon Showdown © Guangcong Luo and contributors; Pokémon © Nintendo / Game Freak.</p>')
    json.dump(manifest, open(MANIFEST, 'w'))
    files = sum(len(f) for _, _, f in os.walk(DIST))
    size = sum(os.path.getsize(os.path.join(d, x)) for d, _, f in os.walk(DIST) for x in f)
    print(f'DONE: {files} files, {size / 1e6:.0f} MB. new {stats["new"]}, changed {stats["changed"]}, unchanged {stats["same"]}, '
          f'missing {stats["missing"]}, failed {stats["failed"]}', flush=True)
    if missing: print('missing (listed but not on Showdown):', ', '.join(missing[:40]), '...' if len(missing) > 40 else '')
    if failed: print('failed:', ', '.join(failed[:40]))
    if files > 19500:
        print('TOO MANY FILES for Cloudflare Pages (20,000 max)'); return 1
    return 0 if stats['failed'] < 100 else 1


if __name__ == '__main__':
    sys.exit(main())
