#!/usr/bin/env bash
# Fusiona un PR ya aprobado y vigila su despliegue, sin subagentes.
# Uso (lo lanza el CTO en segundo plano): bash .claude/skills/cto/fusionar.sh <pr>
# Termina con 0 si el PR queda fusionado y producción responde 200; si no, con 1
# y una línea que dice qué ha fallado. Solo escribe un resumen corto.
set -u
pr=${1:?Uso: fusionar.sh <pr>}
prod=https://tripmap-unai.duckdns.org/api/v1/public/catalog

falla() { echo "FALLA PR #$pr: $*"; exit 1; }

# 1. La CI del PR. Justo después de abrirlo aún no hay checks: se espera a que
#    aparezca ci-ok, que siempre corre, antes de vigilarla.
for _ in $(seq 1 60); do
  gh pr checks "$pr" --json name -q '.[].name' 2>/dev/null | grep -qx ci-ok && break
  sleep 10
done
gh pr checks "$pr" --watch --fail-fast --interval 20 >/dev/null 2>&1
ci=$(gh pr checks "$pr" --json name,bucket -q '.[] | select(.name == "ci-ok") | .bucket')
if [ "$ci" != pass ]; then
  fallos=$(gh pr checks "$pr" --json name,bucket,link -q '.[] | select(.bucket == "fail") | "\(.name) \(.link)"' | tr '\n' ' ')
  falla "CI del PR en «${ci:-sin ci-ok}». Fallan: ${fallos:-?}"
fi

# 2. Merge con rebase. main no tiene protección de rama: esta comprobación de
#    ci-ok es la única barrera, por eso va antes y no se salta.
if ! gh pr merge "$pr" --rebase --delete-branch >/dev/null 2>&1; then
  estado=$(gh pr view "$pr" --json mergeable,mergeStateStatus -q '"\(.mergeable) \(.mergeStateStatus)"')
  falla "no se puede fusionar ($estado). Si es CONFLICTING, encarga el rebase a un integrator"
fi
sha=$(gh pr view "$pr" --json mergeCommit -q .mergeCommit.oid)
echo "PR #$pr fusionado: ${sha:0:7}"

# 3. CI de main sobre el commit fusionado (prueba el árbol ya rebasado) y despliegue.
buscar_run() { # $1 workflow
  for _ in $(seq 1 60); do
    id=$(gh run list --workflow "$1" --branch main -L 20 --json databaseId,headSha \
      -q ".[] | select(.headSha == \"$sha\") | .databaseId" | head -1)
    [ -n "$id" ] && { echo "$id"; return 0; }
    sleep 10
  done
  return 1
}
ci_main=$(buscar_run ci.yml) || falla "no aparece la CI de main de ${sha:0:7}"
gh run watch "$ci_main" --interval 30 >/dev/null 2>&1
concl=$(gh run view "$ci_main" --json conclusion -q .conclusion)
case "$concl" in
  success) ;;
  cancelled) echo "CI de main de ${sha:0:7} cancelada por un merge posterior: lo despliega el siguiente"; exit 0 ;;
  *) falla "CI de main ($ci_main) en «$concl». Valorar revert" ;;
esac
dep=$(buscar_run deploy.yml) || falla "no aparece el despliegue de ${sha:0:7}"
gh run watch "$dep" --interval 30 >/dev/null 2>&1
concl=$(gh run view "$dep" --json conclusion -q .conclusion)
[ "$concl" = success ] || falla "despliegue ($dep) en «$concl». Valorar revert"
code=$(curl -s -o /dev/null -w '%{http_code}' "$prod")
[ "$code" = 200 ] || falla "desplegado, pero producción responde $code"
echo "Desplegado ${sha:0:7} (run $dep). Producción 200. OK"
