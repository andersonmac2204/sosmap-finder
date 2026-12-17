# SoSMap Finder

App leve (PWA) para colaboradores em campo da ENEL CE: mostra a posição GPS, faz varredura
em raio de 1, 3 ou 5 km e lista o que há por perto (rede elétrica, áreas ambientais).

- Sem build, sem framework: HTML + JS puro + Leaflet (incluído em `vendor/`).
- Instala no Android pelo Chrome ("Adicionar à tela inicial"), abre em tela cheia como app.
- Bases KMZ/KML carregadas pelo usuário ficam salvas no aparelho.

## Rodar no computador

O app fica em `sosmap/app/` e usa os módulos vizinhos `sosmap/enel/` e `sosmap/ambiental/`,
então sirva a pasta **`sosmap/` inteira**:

```bash
cd sosmap
python3 -m http.server 8080
# abra http://localhost:8080/app/?demo=1
```

GPS e instalação como app exigem **HTTPS** (ou localhost). Para testar no celular, publique
em um host HTTPS (GitHub Pages, Netlify, Cloudflare Pages).

## Uso

- **Raio**: 1 / 3 / 5 km (fica salvo).
- **Varrer área**: consulta todos os módulos ativos.
- **Toque e segure** no mapa: varre a partir de outro ponto (ex.: planejar antes de sair). "voltar ao GPS" desfaz.
- **◎**: volta para a posição atual.
- **Bases de dados**: ativa/desativa módulos e carrega os arquivos KMZ/KML. A base ambiental do Ceará (`ambiental/dados/`) já vem junto com o app (3,7 MB, baixada uma vez e guardada no aparelho).
- Toque num resultado: mostra no mapa, com detalhes e "Como chegar" (Google Maps).

## Estrutura

```
index.html            tela
css/app.css           estilo (mobile first)
js/geo.js             utilitários geográficos (SoSMap.geo)
js/core.js            registro de módulos, varredura, armazenamento das bases
js/app.js             mapa, GPS, raio, lista
js/modules/*.js       adaptadores dos módulos (enel.js, ambiental.js, demo.js); ver MODULOS.md
sw.js                 service worker (cache do app)
manifest.webmanifest  dados de instalação
vendor/               Leaflet 1.9.4
```

## Offline (próxima fase)

Já funciona sem sinal: o app em si (cache do service worker), GPS e as bases salvas no aparelho.
Falta: guardar os tiles do mapa da região (ou usar um mapa base vetorial/MBTiles local).
