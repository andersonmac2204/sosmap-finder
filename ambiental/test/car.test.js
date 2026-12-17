// Testa os tiles do CAR (Reserva Legal e APP). Sobe um servidor local em dados/car e consulta pontos reais.
// Uso: node test/car.test.js
const fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert');
const A = require('../ambiental.js');
const raiz = path.join(__dirname, '../dados/car');
const srv = http.createServer((q, r) => { const f = path.join(raiz, decodeURIComponent(q.url)); fs.existsSync(f) ? r.end(fs.readFileSync(f)) : (r.statusCode = 404, r.end()); });
srv.listen(0, async () => {
  try {
    const g = A.create();
    await g.usarCAR(`http://localhost:${srv.address().port}`);
    const casos = [ // pontos internos de feições reais do GPKG (representative_point)
      [-7.019615136543325, -39.690222062719116, 'RL', 'CE-2309201-09ECE33C2A4D4900AE96CA67360D3513'],
      [-3.80721603161931, -40.95408788953877, 'RL', 'CE-2313401-A748E9A5D8394363BA5F3663539CD1D2'],
      [-6.12089145276246, -40.70815572974523, 'APP', 'CE-2310308-1265E3D151FF4428A0E53585D51F9BD3'],
      [-5.572417656967545, -40.53269582719251, 'APP', 'CE-2305605-EB4180A8BFD44DE09C029F8632A79301'],
    ];
    for (const [la, lo, cat, cod] of casos) {
      const r = await g.scanAsync(la, lo, 3);
      assert(r.dentro.some(i => i.categoria === cat && i.atributos.cod_imovel === cod), `${cat} ${cod}`);
      console.log('ok', cat, cod);
    }
    console.log('CAR OK');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { srv.close(); }
});
