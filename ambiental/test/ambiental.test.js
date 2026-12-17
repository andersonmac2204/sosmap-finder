const {DOMParser}=require('@xmldom/xmldom'); const fs=require('fs'); const assert=require('assert');
const A=require('../ambiental.js');
const D=__dirname+'/../exemplos/';
(async()=>{
 const amb=A.create({domParser:new DOMParser()});
 for(const f of fs.readdirSync(D)) console.log(f, await amb.loadBuffer(fs.readFileSync(D+f), f));
 let r=amb.scan(-3.76,-38.49,1); console.log(r.resumo); assert(r.restrito && r.dentro[0].categoria==='APA');
 r=amb.scan(-3.76,-38.49,5); console.log(r.resumo, r.porCategoria); assert(r.noRaio.some(x=>x.categoria==='UC'));
 r=amb.scan(-3.7975,-38.505,1); console.log(r.resumo); assert(r.dentro.some(x=>x.categoria==='APP'));
 r=amb.scan(-3.7975,-38.5175,1); console.log('no buraco:', r.resumo); assert(!r.dentro.some(x=>x.categoria==='APP'));
 r=amb.scan(-3.69,-38.59,1); console.log(r.resumo, r.dentro[0].atributos); assert(r.dentro[0].categoria==='RL' && r.dentro[0].atributos.cod_imovel);
 r=amb.scan(-3.69,-38.62,3); console.log(r.resumo); assert(r.noRaio[0].distanciaM>2000 && r.noRaio[0].distanciaM<2300);
 r=amb.scan(-3.5,-39.5,5); console.log(r.resumo); assert(!r.restrito && !r.noRaio.length);
 console.log(JSON.stringify(amb.toGeoJSON(amb.scan(-3.76,-38.49,5))).length,'bytes geojson');
 // perf: 20k polígonos
 const amb2=A.create({domParser:new DOMParser()}); const big=[];
 for(let i=0;i<20000;i++){const la=-3-Math.random()*4,lo=-38-Math.random()*3;big.push(`<Placemark><name>RL ${i}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${lo},${la} ${lo+.01},${la} ${lo+.01},${la+.01} ${lo},${la+.01} ${lo},${la}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`)}
 let t=Date.now(); await amb2.loadText(`<kml><Document><Folder><name>Reserva Legal</name>${big.join('')}</Folder></Document></kml>`,'big'); console.log('load 20k', Date.now()-t,'ms');
 t=Date.now(); for(let i=0;i<100;i++) amb2.scan(-5,-39.5,5); console.log('scan médio', (Date.now()-t)/100,'ms');
 console.log('TODOS OK');
})().catch(e=>{console.error(e);process.exit(1)});
