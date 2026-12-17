import math, zipfile, sys
out=sys.argv[1]
def circle(lat,lon,rkm,n=48):
    pts=[]
    for i in range(n+1):
        a=2*math.pi*i/n
        pts.append((lon+rkm/111.32/math.cos(math.radians(lat))*math.cos(a), lat+rkm/110.57*math.sin(a)))
    return " ".join(f"{x:.6f},{y:.6f},0" for x,y in pts)
def rect(w,s,e,n): return f"{w},{s},0 {e},{s},0 {e},{n},0 {w},{n},0 {w},{s},0"
def pm(name,coords,data,desc="",holes=()):
    ed="".join(f'<Data name="{k}"><value>{v}</value></Data>' for k,v in data.items())
    h="".join(f"<innerBoundaryIs><LinearRing><coordinates>{c}</coordinates></LinearRing></innerBoundaryIs>" for c in holes)
    return f"<Placemark><name>{name}</name><description><![CDATA[{desc}]]></description><ExtendedData>{ed}</ExtendedData><Polygon><outerBoundaryIs><LinearRing><coordinates>{coords}</coordinates></LinearRing></outerBoundaryIs>{h}</Polygon></Placemark>"
def doc(name,folders):
    body="".join(f"<Folder><name>{fn}</name>{''.join(p)}</Folder>" for fn,p in folders)
    return f'<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>{name}</name>{body}</Document></kml>'
# Centro de teste: Fortaleza (-3.7600, -38.4900)
uc=doc("UCs EXEMPLO",[("APA",[pm("APA do Rio Cocó (EXEMPLO)",circle(-3.76,-38.49,2.0),{"esfera":"Estadual","orgao":"SEMACE","decreto":"FICTÍCIO 000/2026"})]),
 ("Parques",[pm("Parque Exemplo das Dunas",circle(-3.74,-38.45,0.8),{"esfera":"Municipal","orgao":"SEUMA"})])])
app=doc("APP EXEMPLO",[("APP_Rios",[pm("APP margem rio (EXEMPLO)",rect(-38.53,-3.80,-38.50,-3.795),{"largura_m":"30","curso":"Riacho Exemplo"},holes=[rect(-38.52,-3.799,-38.515,-3.796)])])])
rl=doc("CAR EXEMPLO",[("Reserva Legal",[pm("RL CE-2304400-XXXX",rect(-38.60,-3.70,-38.58,-3.68),{},
 desc="<table><tr><td>cod_imovel</td><td>CE-2304400-FICTICIO</td></tr><tr><td>des_condic</td><td>Aguardando análise</td></tr><tr><td>num_area</td><td>12.5</td></tr></table>")])])
open(f"{out}/ucs_exemplo.kml","w").write(uc)
open(f"{out}/app_exemplo.kml","w").write(app)
with zipfile.ZipFile(f"{out}/car_reserva_legal_exemplo.kmz","w",zipfile.ZIP_DEFLATED) as z: z.writestr("doc.kml",rl)
