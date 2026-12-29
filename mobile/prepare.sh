#!/usr/bin/env bash
# Prepara a pasta www/ e a configuração do Capacitor para uma das apps.
# Uso: mobile/prepare.sh cliente|recolhedor
set -euo pipefail
APP="${1:?uso: prepare.sh cliente|recolhedor}"
rm -rf www && mkdir -p www
cp styles.css data.js backend.js rota.js app.js favicon.ico www/
cp -r marca www/
case "$APP" in
  cliente)    cp cliente.html www/index.html; ID="mz.recolixo.cliente";    NAME="Recolixo" ;;
  recolhedor) cp recolhedor.html www/index.html; ID="mz.recolixo.recolhedor"; NAME="Recolixo Parceiro" ;;
  *) echo "app desconhecida: $APP"; exit 1 ;;
esac
# Dentro da app não há manifest nem service worker a usar
sed -i '/rel="manifest"/d' www/index.html
cat > capacitor.config.json <<JSON
{ "appId": "$ID", "appName": "$NAME", "webDir": "www", "backgroundColor": "#F4FCF0" }
JSON
echo "ok: $APP ($ID)"
