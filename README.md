# Previdog's do Tempo

Campo Largo Dogs Motoclube · previsão de chuva ponto a ponto na rota de moto, por voz.

- `index.html` + `core.js`: o app (GitHub Pages, branch `main`, pasta raiz).
- `scripts/alerta.js` + `.github/workflows/alertas.yml`: alerta automático das rotas favoritas via ntfy, a cada 10 min.
- Segredo necessário: `PREVIDOGS_CONFIG` (copiado em Ajustes e alertas, no app).

Fontes: OSRM/OpenStreetMap, Open-Meteo (ensembles ECMWF, GFS, ICON + 7 modelos), RainViewer, CARTO.
