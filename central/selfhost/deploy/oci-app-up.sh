#!/usr/bin/env bash
# Instala as dependências e sobe o backend auto-hospedado dentro da rede do Evolution.
set -eu
cd "$HOME/carne-app"

if [ ! -d selfhost/node_modules/pg ]; then
  docker run --rm -v "$PWD:/app" -w /app/selfhost node:22-alpine npm install --no-audit --no-fund
fi

if [ ! -f .env ]; then
  PW=$(cat "$HOME/carne-app/.dbpass")
  umask 077
  {
    echo "DATABASE_URL=postgresql://carne_app:${PW}@evolution-postgres:5432/carniceiros"
    echo "PGSCHEMA=app"
    echo "PG_POOL_MAX=4"
    echo "PG_STATEMENT_TIMEOUT_MS=8000"
    echo "HOST=0.0.0.0"
    echo "PORT=8787"
    echo "STATIC_ROOT=/app/dist"
    echo "STORAGE_ROOT=/app/storage"
    echo "STORAGE_BUCKET=app"
    echo "AI_MODE=off"
    echo "ALLOW_BOOTSTRAP=1"
    echo "OWNER_ID=local-a"
    # Producao nunca expoe as alavancas de teste: quem precisa delas e o container do apitest (oci-test-run.sh).
    echo "TEST_CONTROLS=0"
  } > .env
  chmod 600 .env
  echo ".env criado"
fi

cat > docker-compose.yml <<'YML'
services:
  carne-app:
    image: node:22-alpine
    container_name: carne-app
    restart: unless-stopped
    working_dir: /app/selfhost
    command: ["node", "server.mjs"]
    env_file: .env
    ports:
      - "127.0.0.1:8787:8787"
    volumes:
      - .:/app
    networks: [carniceiros]
networks:
  carniceiros:
    external: true
    name: evolution_default
YML

docker compose up -d carne-app
sleep 3
curl -s -m 8 http://127.0.0.1:8787/healthz
echo
docker logs --tail 8 carne-app 2>&1
