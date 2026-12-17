# SoSMap Finder

App web (PWA) para colaboradores em campo da ENEL CE: posição GPS, varredura em 1/3/5 km,
rede ENEL (alimentadores) mais próxima e checagem ambiental (APA, APP, Reserva Legal, UC, CAR).

- `app/` — o app (ver `app/README.md` e `app/MODULOS.md`)
- `enel/` — módulo de busca da rede ENEL; base em blocos em `dados/enel/`
- `ambiental/` — módulo ambiental; bases em `ambiental/dados/` (rev40 + CAR em blocos)
- `mapa/` — mapa offline do Ceará (PMTiles do OpenStreetMap em partes de 20 MB), gerado pelo workflow "Mapa offline"
- `android/` — APK (Trusted Web Activity) que abre o app em tela cheia; compilado pelo workflow "APK" (sem assinatura) e
  assinado fora do GitHub com a chave guardada nos arquivos do projeto. APK publicado: `apk/sosmap-finder.apk`
- `.well-known/assetlinks.json` — liga o APK ao site (impressão digital da chave)
- `deploy/build-site.sh` — monta só o que é publicado

Publicação (Cloudflare Pages): sem comando de build, diretório de saída `/` (raiz). O endereço abre em `/app/`.
