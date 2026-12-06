#!/usr/bin/env python3
"""Build the 3D sprite set for And Then We Fight!

Downloads each animated sprite once from pokestats.gg (gently: a few at a time, with retries),
shrinks it to fit SIZE x SIZE (they show at about 130-180 px), and writes:
    dist/<sprite id>/front.webp, back.webp, shiny.webp, back-shiny.webp
plus dist/_headers (long caching, any site may load them) and dist/index.json (what's there).
map.json: Showdown sprite id -> [game, PokeAPI id].
Already-built files in dist/ are kept, so a rerun only does what's missing.
"""
import io, json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
from PIL import Image, ImageSequence

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, 'dist')
SRC = 'https://assets.pokestats.gg/pokeapi/v1/anim/pokemon/versions/'
GAMES = {'sv': 'generation-ix/scarlet-violet', 'za': 'generation-ix/legends-za', 'la': 'generation-viii/legends-arceus',
         'swsh': 'generation-viii/sword-shield', 'bdsp': 'generation-viii/brilliant-diamond-shining-pearl'}
VIEWS = {'front': '', 'back': 'back/', 'shiny': 'shiny/', 'back-shiny': 'back/shiny/'}
SIZE = int(os.environ.get('SIZE', 160))
QUALITY = int(os.environ.get('QUALITY', 72))
DOWNLOADERS = 4      # at most this many downloads at once from pokestats.gg
PAUSE = 0.25         # seconds between downloads, per downloader
UA = 'AndThenWeFight-sprite-build/1.0 (one-time copy for a private group game; contact via GitHub Berto0481/then-we-fight)'


def fetch(url):
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            time.sleep(PAUSE)
            return data
        except Exception as e:  # noqa: BLE001
            if getattr(e, 'code', None) == 404:
                return None
            time.sleep(5 * (attempt + 1))
    return None


def shrink(data):
    im = Image.open(io.BytesIO(data))
    w, h = im.size
    scale = min(1.0, SIZE / max(w, h))
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    frames, durations = [], []
    for f in ImageSequence.Iterator(im):
        frames.append(f.convert('RGBA').resize(size, Image.LANCZOS))
        durations.append(f.info.get('duration', im.info.get('duration', 40)))
    out = io.BytesIO()
    frames[0].save(out, 'WEBP', save_all=True, append_images=frames[1:], duration=durations, loop=0,
                   quality=QUALITY, method=4, minimize_size=True)
    return out.getvalue()


def shrink_job(args):
    path, data = args
    try:
        small = shrink(data)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as fh:
            fh.write(small)
        return path, len(data), len(small), None
    except Exception as e:  # noqa: BLE001
        return path, len(data), 0, str(e)


def main():
    with open(os.path.join(HERE, 'map.json')) as fh:
        mapping = json.load(fh)
    jobs = []
    for s, (game, pid) in sorted(mapping.items()):
        for view, sub in VIEWS.items():
            path = os.path.join(DIST, s, view + '.webp')
            if not os.path.exists(path):
                jobs.append((path, f'{SRC}{GAMES[game]}/{sub}{pid}.webp'))
    print(f'{len(mapping)} Pokémon, {len(jobs)} files to build', flush=True)
    done = failed = before = after = 0
    CHUNK = 64  # download a batch, shrink it, then the next: keeps memory small
    with ProcessPoolExecutor() as cpu, ThreadPoolExecutor(DOWNLOADERS) as net:
        for start in range(0, len(jobs), CHUNK):
            batch = jobs[start:start + CHUNK]
            datas = list(net.map(lambda j: fetch(j[1]), batch))
            work = []
            for (path, url), data in zip(batch, datas):
                if data is None:
                    failed += 1
                    print('missing', url, flush=True)
                else:
                    work.append((path, data))
            for p, a, b, err in cpu.map(shrink_job, work):
                if err:
                    failed += 1
                    print('error', p, err, flush=True)
                else:
                    done += 1; before += a; after += b
            print(f'{done} built, {failed} failed ({before / 1e6:.0f} MB -> {after / 1e6:.0f} MB)', flush=True)
    print(f'DONE: {done} built, {failed} failed ({before / 1e6:.0f} MB -> {after / 1e6:.0f} MB)', flush=True)

    # what's available, for the site and for checking
    have = {s: [v for v in VIEWS if os.path.exists(os.path.join(DIST, s, v + '.webp'))] for s in mapping}
    with open(os.path.join(DIST, 'index.json'), 'w') as fh:
        json.dump({'size': SIZE, 'sprites': {s: v for s, v in have.items() if v}}, fh, separators=(',', ':'))
    with open(os.path.join(DIST, '_headers'), 'w') as fh:
        fh.write('/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=2592000\n')
    # a real 404 for files that aren't here (without it, Cloudflare answers every unknown path with the home page)
    with open(os.path.join(DIST, '404.html'), 'w') as fh:
        fh.write('<!doctype html><title>Not found</title><p>Not found.</p>')
    with open(os.path.join(DIST, 'index.html'), 'w') as fh:
        fh.write('<!doctype html><title>And Then We Fight! sprites</title><p>Sprites for a private game.</p>')
    complete = sum(1 for v in have.values() if len(v) == 4)
    print(f'{complete} of {len(mapping)} Pokémon have all four views', flush=True)
    return 0 if failed < 50 else 1


if __name__ == '__main__':
    sys.exit(main())
