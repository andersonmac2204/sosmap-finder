import math, random, zipfile, sys
random.seed(7)
lat0, lon0 = -3.7319, -38.5267  # Fortaleza centro
def off(lat, lon, dn, de):  # metros
    return lat + dn/111320, lon + de/(111320*math.cos(math.radians(lat)))
pm = []
subs = [("SE Aldeota", 1500, 2500), ("SE Messejana", -9000, 6000), ("SE Pici", -3000, -5000)]
n = 0
for sname, dn, de in subs:
    slat, slon = off(lat0, lon0, dn, de)
    folder = [f'<Folder><name>{sname}</name>']
    ring = [off(slat, slon, a, b) for a, b in [(-60,-60),(-60,60),(60,60),(60,-60),(-60,-60)]]
    folder.append(f'''<Placemark><name>{sname} (área)</name>
<ExtendedData><Data name="TIPO"><value>SUBESTACAO</value></Data><Data name="TENSAO_KV"><value>69/13.8</value></Data></ExtendedData>
<Polygon><outerBoundaryIs><LinearRing><coordinates>{" ".join(f"{lo:.6f},{la:.6f},0" for la,lo in ring)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>''')
    for k in range(4):
        n += 1
        code = f"{sname.split()[1][:3].upper()}01{k+1}{'IJKL'[k]}"
        ang = k*math.pi/2 + random.uniform(-.3,.3)
        pts = [(slat, slon)]
        la, lo = slat, slon
        for s in range(25):
            ang += random.uniform(-.4,.4)
            la, lo = off(la, lo, 250*math.cos(ang), 250*math.sin(ang))
            pts.append((la, lo))
        coords = " ".join(f"{lo:.6f},{la:.6f},0" for la,lo in pts)
        folder.append(f'''<Placemark><name>Alimentador {code}</name>
<description>Circuito de média tensão {code}</description>
<ExtendedData><SchemaData schemaUrl="#rede"><SimpleData name="ALIMENTADOR">{code}</SimpleData><SimpleData name="SUBESTACAO">{sname}</SimpleData><SimpleData name="TENSAO_KV">13.8</SimpleData><SimpleData name="FASES">ABC</SimpleData><SimpleData name="CONDUTOR">336.4 CA</SimpleData></SchemaData></ExtendedData>
<LineString><coordinates>{coords}</coordinates></LineString></Placemark>''')
        for j in (8, 16, 24):
            la, lo = pts[j]
            folder.append(f'''<Placemark><name>Chave {code}-{j}</name>
<description><![CDATA[<table><tr><td>EQUIPAMENTO</td><td>Chave fusível</td></tr><tr><td>ALIMENTADOR</td><td>{code}</td></tr><tr><td>NUM_OPERACIONAL</td><td>CF-{n}{j:02d}</td></tr></table>]]></description>
<Point><coordinates>{lo:.6f},{la:.6f},0</coordinates></Point></Placemark>''')
    folder.append('</Folder>')
    pm.append("\n".join(folder))
kml = f'''<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>ENEL CE - amostra SINTÉTICA</name>
{chr(10).join(pm)}
</Document></kml>'''
out = sys.argv[1]
open(out + "/enel-amostra.kml", "w", encoding="utf-8").write(kml)
with zipfile.ZipFile(out + "/enel-amostra.kmz", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("doc.kml", kml)
print("ok")
