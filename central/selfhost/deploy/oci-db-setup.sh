#!/usr/bin/env bash
# Preparação do banco auto-hospedado na OCI: papel, base de dados e checagem final.
set -u
PW=$(cat "$HOME/carne-app/.dbpass")
echo "comprimento da senha: ${#PW}"

docker exec -i evolution-postgres psql -U evolution -tAc "SELECT 'existe' FROM pg_roles WHERE rolname='carne_app'"

SQL="DO \$tag\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='carne_app') THEN
    CREATE ROLE carne_app LOGIN PASSWORD '${PW}';
  ELSE
    ALTER ROLE carne_app LOGIN PASSWORD '${PW}';
  END IF;
END \$tag\$;"
printf '%s\n' "$SQL" | docker exec -i evolution-postgres psql -U evolution -q -f -
echo "role_rc=$?"

docker exec -i evolution-postgres psql -U evolution -tAc "SELECT 1 FROM pg_database WHERE datname='carniceiros'" | grep -q 1 \
  && echo "banco carniceros ja existia" \
  || { docker exec -i evolution-postgres psql -U evolution -q -c "CREATE DATABASE carniceros OWNER carne_app" && echo "banco carniceros criado"; }

echo "--- bancos ---"
docker exec -i evolution-postgres psql -U evolution -tAc "SELECT datname FROM pg_database ORDER BY 1"
echo "--- auth ---"
docker exec -i evolution-postgres psql -U evolution -tAc "SELECT rolname, rolcanlogin FROM pg_roles WHERE rolname='carne_app'"
