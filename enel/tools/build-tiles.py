#!/usr/bin/env python3
"""
Converte a base ENEL CE (pasta com centenas de .kml por alimentador) em blocos
GeoJSON leves de 0,1 grau (~11 km) para o celular carregar só o que está perto.

Uso:  python build-tiles.py <pasta_com_kml> <pasta_saida>
Saída: <saida>/index.json  e  <saida>/tiles/<ix>_<iy>.json   (ix=floor(lon*10), iy=floor(lat*10))
Só usa a biblioteca padrão do Python 3.8+. Lê em streaming (não carrega o arquivo inteiro).
"""
import sys, os, re, json, math, glob, time
import xml.etree.ElementTree as ET

TILE = 0.1
DROP = re.compile(r'feito\s*p|data\s*da\s*info', re.I)   # nome de pessoa e data fixa não vão para o app

def local(tag): return tag.rsplit('}', 1)[-1].split(':')[-1]

def parse_coords(s):
    s = re.sub(r'\s*,\s*', ',', (s or '').strip())
    pts = []
    for tok in s.split():
        n = [float(x) for x in tok.split(',') if x != '']
        step = 3 if len(n) <= 3 or len(n) % 3 == 0 else (2 if len(n) % 2 == 0 else 3)
        for i in range(0, len(n) - 1, step):
            lon, lat = n[i], n[i + 1]
            if math.isfinite(lon) and math.isfinite(lat) and (lon or lat):
                pts.append([round(lon, 6), round(lat, 6)])
    return pts

def placemark(pm, feeder_from_file):
    props, geom, name = {}, None, ''
    for el in pm.iter():
        t = local(el.tag)
        if t == 'name' and not name: name = (el.text or '').strip()
        elif t == 'Data':
            k = el.get('name') or ''
            v = ''.join((c.text or '') for c in el if local(c.tag) == 'value').strip()
            if k and not DROP.search(k) and k not in props: props[k] = v   # campos repetidos: fica o 1º
        elif t == 'SimpleData':
            k = el.get('name') or ''
            if k and not DROP.search(k) and k not in props: props[k] = (el.text or '').strip()
        elif t in ('Point', 'LineString') and geom is None:
            c = next((x for x in el.iter() if local(x.tag) == 'coordinates'), None)
            pts = parse_coords(c.text if c is not None else '')
            if t == 'Point' and pts: geom = {'type': 'Point', 'coordinates': pts[0]}
            elif t == 'LineString' and len(pts) >= 2: geom = {'type': 'LineString', 'coordinates': pts}
    if geom is None: return None
    props = {'name': name, **props}
    props.setdefault('Alimentador', feeder_from_file)
    if not props.get('Alimentador'): props['Alimentador'] = feeder_from_file
    if not props.get('Tipo') and props.get('Capacidade'): props['Tipo'] = 'RT'
    return {'type': 'Feature', 'geometry': geom, 'properties': props}

def tiles_of(geom):
    cs = [geom['coordinates']] if geom['type'] == 'Point' else geom['coordinates']
    xs = [c[0] for c in cs]; ys = [c[1] for c in cs]
    x0, x1 = math.floor(min(xs) / TILE), math.floor(max(xs) / TILE)
    y0, y1 = math.floor(min(ys) / TILE), math.floor(max(ys) / TILE)
    if (x1 - x0 + 1) * (y1 - y0 + 1) > 25: return []          # segmento absurdo (>~50 km): ignora
    return [f'{x}_{y}' for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]

def main(src, out):
    os.makedirs(os.path.join(out, 'tiles'), exist_ok=True)
    files = sorted(glob.glob(os.path.join(src, '**', '*.kml'), recursive=True))
    tiles, feeders, stats = {}, set(), {'arquivos': 0, 'feicoes': 0, 'sem_geometria': 0, 'por_tipo': {}}
    t0 = time.time()
    for i, f in enumerate(files):
        base = os.path.splitext(os.path.basename(f))[0]
        if base.lower().startswith('conectividade'): continue
        feeder = re.sub(r'_CD$', '', base, flags=re.I)
        stats['arquivos'] += 1
        for ev, el in ET.iterparse(f, events=('end',)):
            if local(el.tag) != 'Placemark': continue
            ft = placemark(el, feeder); el.clear()
            if ft is None: stats['sem_geometria'] += 1; continue
            feeders.add(ft['properties']['Alimentador'])
            tp = ft['properties'].get('Tipo') or ft['geometry']['type']
            if base.upper().endswith('_CD') and tp in ('False', ''): tp = ft['properties']['Tipo'] = 'CD'
            stats['por_tipo'][tp] = stats['por_tipo'].get(tp, 0) + 1
            for k in tiles_of(ft['geometry']): tiles.setdefault(k, []).append(ft)
            stats['feicoes'] += 1
        if (i + 1) % 50 == 0: print(f'{i + 1}/{len(files)} arquivos, {stats["feicoes"]} feições, {time.time() - t0:.0f}s', flush=True)
    sizes = {}
    for k, fs in tiles.items():
        p = os.path.join(out, 'tiles', k + '.json')
        with open(p, 'w', encoding='utf-8') as fh:
            json.dump({'type': 'FeatureCollection', 'features': fs}, fh, ensure_ascii=False, separators=(',', ':'))
        sizes[k] = len(fs)
    idx = {'versao': 1, 'fonte': 'ENEL CE - Rede MT', 'gerado_em': time.strftime('%Y-%m-%d'), 'tile': TILE,
           'alimentadores': len(feeders), 'tiles': sizes, **stats}
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as fh: json.dump(idx, fh, ensure_ascii=False, indent=1)
    total = sum(os.path.getsize(os.path.join(out, 'tiles', k + '.json')) for k in sizes)
    print(json.dumps({k: v for k, v in idx.items() if k != 'tiles'}, ensure_ascii=False))
    print(f'{len(sizes)} blocos, {total / 1e6:.1f} MB, maior bloco {max((os.path.getsize(os.path.join(out, "tiles", k + ".json")) for k in sizes), default=0) / 1e6:.1f} MB, {time.time() - t0:.0f}s')

if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
