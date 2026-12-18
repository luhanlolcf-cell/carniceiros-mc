#!/usr/bin/env bash
# Sobe a cópia de teste do backend (porta 8790) e roda a suíte completa contra ela.
# O .env de produção e o container carne-app não são tocados.
set -eu
cd "$HOME/carne-app"

if [ ! -f .env.test ]; then
  umask 077
  grep -E '^(PG_POOL_MAX)=' .env > .env.test
  echo "DATABASE_URL=$(grep -E '^DATABASE_URL=' .env | cut -d= -f2-)" >> .env.test
  cat >> .env.test <<'EOF'
PGSCHEMA=apitest
HOST=0.0.0.0
PORT=8790
STATIC_ROOT=/app/dist
STORAGE_ROOT=/app/storage-test
STORAGE_BUCKET=app
AI_MODE=fake
ALLOW_BOOTSTRAP=1
OWNER_ID=local-a
TEST_CONTROLS=1
PUBLIC_ORIGIN=http://127.0.0.1:8790
# Só para a suíte enxergar o mesmo caminho do dev local: chave falsa em endereço que não responde.
EVO_BASE_URL=http://127.0.0.1:9
EVO_API_KEY=chave-falsa-de-teste
EOF
  chmod 600 .env.test
  echo ".env.test criado"
fi
# Schema próprio para a carga de fixtures: sem isto o TRUNCATE do load-fixtures apagaria os dados reais.
sed -i 's/^PGSCHEMA=.*/PGSCHEMA=apitest/' .env.test

cat > docker-compose.test.yml <<'YML'
services:
  carne-app-test:
    image: node:22-alpine
    container_name: carne-app-test
    restart: unless-stopped
    working_dir: /app/selfhost
    command: ["node", "--env-file=/app/.env.test", "server.mjs"]
    ports:
      - "127.0.0.1:8790:8790"
    volumes:
      - .:/app
    networks:
      - evolution_default
networks:
  evolution_default:
    external: true
YML

docker compose -f docker-compose.test.yml run --rm --no-deps carne-app-test \
  node --env-file=/app/.env.test apply-schema.mjs >/dev/null
docker compose -f docker-compose.test.yml up -d --force-recreate carne-app-test >/dev/null 2>&1
sleep 1
docker compose -f docker-compose.test.yml up -d carne-app-test >/dev/null
sleep 3
curl -s -m 8 http://127.0.0.1:8790/healthz
echo
echo "--- fixtures ---"
docker compose -f docker-compose.test.yml exec -T carne-app-test \
  node --env-file=/app/.env.test load-fixtures.mjs
echo "--- suíte ---"
docker compose -f docker-compose.test.yml exec -T carne-app-test \
  sh -c 'cd /app && API_BASE=http://127.0.0.1:8790 node dev/apitest.mjs' > "$HOME/selfhost-run.log" 2>&1 || true
echo "PASS=$(grep -c 'PASS ' "$HOME/selfhost-run.log") FAIL=$(grep -c 'FAIL ' "$HOME/selfhost-run.log")"
grep -n 'FAIL ' "$HOME/selfhost-run.log" | head -30
tail -16 "$HOME/selfhost-run.log"
