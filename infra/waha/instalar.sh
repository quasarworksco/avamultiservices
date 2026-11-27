#!/usr/bin/env bash
# Instala WAHA (WhatsApp HTTP API) para el CRM de AVA en un servidor Ubuntu (por ejemplo, la e2-micro gratis de Google Cloud). Usa el motor NOWEB: GOWS no alcanza a arrancar a tiempo en una máquina tan pequeña.
# Deja WAHA detrás de Caddy con HTTPS automático en el dominio que se le pase.
# Uso:  sudo bash instalar.sh waha.avamultiservices.com
set -euo pipefail
DOMINIO="${1:?Escribe el dominio. Ejemplo: sudo bash instalar.sh waha.avamultiservices.com}"
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo con sudo."; exit 1; }

echo "1/4 Memoria de respaldo (la máquina gratis solo tiene 1 GB)…"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "2/4 Docker…"
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh

echo "3/4 Configuración de WAHA…"
mkdir -p /opt/waha && cd /opt/waha
if [ ! -f .env ]; then
  CLAVE=$(openssl rand -hex 24)
  PASS=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 20)
  cat > .env <<EOF
WAHA_API_KEY=$CLAVE
WHATSAPP_API_KEY=$CLAVE
WAHA_DASHBOARD_USERNAME=admin
WAHA_DASHBOARD_PASSWORD=$PASS
WHATSAPP_SWAGGER_USERNAME=admin
WHATSAPP_SWAGGER_PASSWORD=$PASS
WHATSAPP_DEFAULT_ENGINE=NOWEB
WAHA_PRINT_QR=False
TZ=America/Chicago
EOF
  chmod 600 .env
fi
cat > docker-compose.yml <<'EOF'
services:
  waha:
    image: devlikeapro/waha:latest
    restart: always
    env_file: .env
    volumes:
      - ./sessions:/app/.sessions
      - ./media:/app/.media
    expose:
      - "3000"
  caddy:
    image: caddy:2
    restart: always
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile
      - caddy_data:/data
volumes:
  caddy_data:
EOF
printf '%s {\n  reverse_proxy waha:3000\n}\n' "$DOMINIO" > Caddyfile

echo "4/4 Encendiendo WAHA (la primera vez tarda unos minutos en descargar)…"
docker compose pull -q
docker compose up -d

. ./.env
echo
echo "================  LISTO  ================"
echo "Panel de WAHA:   https://$DOMINIO/dashboard"
echo "Usuario:         admin"
echo "Contraseña:      $WAHA_DASHBOARD_PASSWORD"
echo "Clave API (para pegar en el CRM, Ajustes → Claves de integración):"
echo "                 $WAHA_API_KEY"
echo "Guarda estos datos en un lugar seguro. Para verlos otra vez:  sudo cat /opt/waha/.env"
echo "========================================="
