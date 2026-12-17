#!/usr/bin/env python3
"""
Converte um GPKG estadual do CAR (consulta.car.gov.br > Downloads) em "tiles" leves para o celular.
  pip install shapely
  python3 car-gpkg-para-tiles.py CE_RESERVA_LEGAL.gpkg RL  saida/car  [tolerancia_m=2] [tile_graus=0.1]
  python3 car-gpkg-para-tiles.py CE_APP.gpkg           APP saida/car
Gera saida/car/<TEMA>/<x>_<y>.json.gz (grade de 0,1 grau ~ 11 km) e atualiza saida/car/index.json.
Cada feição vai para todos os tiles que sua caixa envolvente toca (o módulo remove duplicatas pelo id).
Coordenadas: inteiros em 1e-5 grau (~1 m), com delta; cada anel = [x0,y0,dx1,dy1,...].
"""
import sqlite3, struct, sys, os, json, gzip, math, collections
from shapely import wkb
from shapely.geometry import Polygon, MultiPolygon, LineString, MultiLineString

gpkg, tema, saida = sys.argv[1], sys.argv[2].upper(), sys.argv[3]
tol_m = float(sys.argv[4]) if len(sys.argv) > 4 else 2.0
passo = float(sys.argv[5]) if len(sys.argv) > 5 else 0.1
tol_g = tol_m / 111195.0

con = sqlite3.connect(gpkg)
tabela, = con.execute("select table_name from gpkg_contents where data_type='features'").fetchone()
gcol, = con.execute("select column_name from gpkg_geometry_columns where table_name=?", (tabela,)).fetchone()
cols = [r[1] for r in con.execute(f'pragma table_info("{tabela}")') if r[1] not in (gcol,)]
cols_attr = [c for c in cols if c not in ('id', 'fid', 'cod_estado')]

def geom_gpkg(b):
    flags = b[3]; env = (flags >> 1) & 7
    off = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[env]
    return wkb.loads(bytes(b[off:]))

def enc(coords):
    out, px, py = [], 0, 0
    for x, y in coords:
        ix, iy = round(x * 1e5), round(y * 1e5)
        out += [ix - px, iy - py]; px, py = ix, iy
    # remove pontos repetidos gerados pelo arredondamento
    return out

def anel(r):
    c = list(r.coords)
    return enc(c) if len(c) >= 4 else None

dic = collections.defaultdict(dict)  # valores repetidos viram índice
def idx(col, v):
    d = dic[col]
    if v not in d: d[v] = len(d)
    return d[v]
CATEG = {'nom_tema', 'des_condic', 'ind_status', 'municipio'}

tiles = collections.defaultdict(list)
n = nv = 0
for row in con.execute(f'select id, "{gcol}", {", ".join(chr(34)+c+chr(34) for c in cols_attr)} from "{tabela}"'):
    fid, g = row[0], row[1]
    if g is None: continue
    geo = geom_gpkg(g)
    if geo.is_empty: continue
    geo = geo.simplify(tol_g, preserve_topology=True)
    if geo.is_empty: continue
    polys = []
    parts = geo.geoms if hasattr(geo, 'geoms') else [geo]
    tipo = 'P'
    for p in parts:
        if isinstance(p, Polygon):
            rs = [anel(p.exterior)] + [anel(i) for i in p.interiors]
            if rs[0]: polys.append([r for r in rs if r]); nv += sum(len(r) for r in rs if r) // 2
        elif isinstance(p, LineString):
            tipo = 'L'; polys.append([enc(list(p.coords))]); nv += len(p.coords)
    if not polys: continue
    attrs = []
    for c, v in zip(cols_attr, row[2:]):
        if isinstance(v, float): v = round(v, 4)
        attrs.append(idx(c, v) if c in CATEG else v)
    feat = [fid, attrs, polys] if tipo == 'P' else [fid, attrs, polys, 'L']
    minx, miny, maxx, maxy = geo.bounds
    for tx in range(math.floor(minx / passo), math.floor(maxx / passo) + 1):
        for ty in range(math.floor(miny / passo), math.floor(maxy / passo) + 1):
            tiles[(tx, ty)].append(feat)
    n += 1
    if n % 50000 == 0: print(n, 'feições...', file=sys.stderr)

dicionario = {c: [k for k, _ in sorted(d.items(), key=lambda kv: kv[1])] for c, d in dic.items()}
pasta = os.path.join(saida, tema); os.makedirs(pasta, exist_ok=True)
total = 0; lista = {}
for (tx, ty), feats in tiles.items():
    nome = f'{tx}_{ty}'
    data = gzip.compress(json.dumps({'v': 1, 'tema': tema, 'campos': cols_attr, 'dic': dicionario, 'f': feats}, separators=(',', ':'), ensure_ascii=False).encode(), 9)
    with open(os.path.join(pasta, nome + '.json.gz'), 'wb') as fh: fh.write(data)
    total += len(data); lista[nome] = len(data)
ip = os.path.join(saida, 'index.json')
idxj = json.load(open(ip)) if os.path.exists(ip) else {'v': 1, 'passo': passo, 'temas': {}}
idxj['passo'] = passo
idxj['temas'][tema] = {'fonte': os.path.basename(gpkg), 'feicoes': n, 'vertices': nv, 'tolerancia_m': tol_m, 'bytes': total, 'tiles': lista}
json.dump(idxj, open(ip, 'w'), ensure_ascii=False)
print(f'{tema}: {n} feições, {nv} vértices, {len(tiles)} tiles, {total/1e6:.1f} MB gz')
