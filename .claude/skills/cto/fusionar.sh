#!/usr/bin/env bash
# Fusiona un PR ya aprobado y vigila su despliegue, sin subagentes.
# Uso (lo lanza el CTO en segundo plano):
#   bash .claude/skills/cto/fusionar.sh <pr> [<commit-aprobado>]
# Con <commit-aprobado> (el último que vio el revisor), se niega a fusionar si la
# rama tiene commits posteriores. Termina con 0 si el PR queda fusionado y
# producción responde 200 (o el despliegue lo cubre un merge posterior); si no,
# con 1 y una línea que dice qué ha fallado. Solo escribe un resumen corto.
set -u
pr=${1:?Uso: fusionar.sh <pr> [<commit-aprobado>]}
aprobado=${2:-}
prod=https://tripmap.unaibermudez.dev/api/v1/public/catalog

falla() { echo "FALLA PR #$pr: $*"; exit 1; }

# Espera a que exista el run de un workflow para un commit y a que acabe.
# Imprime su conclusión. $1 workflow, $2 sha, $3 rama (vacío: cualquiera).
esperar_run() {
  local id="" _
  for _ in $(seq 1 90); do
    id=$(gh run list --workflow "$1" ${3:+--branch "$3"} -L 30 --json databaseId,headSha \
      -q ".[] | select(.headSha == \"$2\") | .databaseId" | head -1)
    [ -n "$id" ] && break
    sleep 10
  done
  [ -n "$id" ] || { echo "sin-run"; return; }
  gh run watch "$id" --interval 20 >/dev/null 2>&1
  echo "$(gh run view "$id" --json conclusion -q .conclusion) $id"
}

head=$(gh pr view "$pr" --json headRefOid -q .headRefOid)
rama=$(gh pr view "$pr" --json headRefName -q .headRefName)
[ -n "$head" ] || falla "no encuentro el PR"
if [ -n "$aprobado" ] && [ "${head#"$aprobado"}" = "$head" ]; then
  falla "la rama está en ${head:0:7} y el revisor aprobó $aprobado: falta revisar lo nuevo"
fi

# 1. La CI del PR sobre ese commit exacto. Se espera al run entero y después se
#    mira ci-ok, el check que agrega todos los jobs.
set -- $(esperar_run ci.yml "$head" "")
[ "${1:-}" = sin-run ] && falla "no aparece la CI del PR para ${head:0:7}"
ci=$(gh pr checks "$pr" --json name,bucket -q '.[] | select(.name == "ci-ok") | .bucket')
if [ "$ci" != pass ]; then
  fallos=$(gh pr checks "$pr" --json name,bucket,link -q '.[] | select(.bucket == "fail") | "\(.name) \(.link)"' | tr '\n' ' ')
  falla "CI del PR en «${ci:-sin ci-ok}». Fallan: ${fallos:-?}"
fi

# 2. Merge con rebase. GitHub exige ci-ok en main, pero el administrador puede
#    saltárselo (para la documentación directa) y esto corre con su cuenta: por
#    eso se comprueba antes aquí. --match-head-commit impide fusionar un
#    commit distinto del que pasó la CI. Sin --delete-branch: gh borraría también
#    la rama local y falla si está en el worktree de un agente.
if ! gh pr merge "$pr" --rebase --match-head-commit "$head" >/dev/null 2>&1; then
  estado=$(gh pr view "$pr" --json state,mergeable,mergeStateStatus -q '"\(.state) \(.mergeable) \(.mergeStateStatus)"')
  case "$estado" in
    MERGED*) ;;
    *) falla "no se puede fusionar ($estado). Si es CONFLICTING, encarga el rebase a un integrator" ;;
  esac
fi
gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/$rama" >/dev/null 2>&1
sha=""
for _ in $(seq 1 12); do
  sha=$(gh pr view "$pr" --json mergeCommit -q '.mergeCommit.oid // empty')
  [ -n "$sha" ] && break
  sleep 5
done
[ -n "$sha" ] || falla "fusionado, pero GitHub no da el commit de merge: vigila main a mano"
echo "PR #$pr fusionado: ${sha:0:7}"

# 3. CI de main sobre el commit fusionado (prueba el árbol ya rebasado) y despliegue.
#    Si un merge posterior cancela uno de los dos, lo despliega ese merge.
set -- $(esperar_run ci.yml "$sha" main)
case "${1:-}" in
  success) ;;
  cancelled) echo "CI de main de ${sha:0:7} cancelada por un merge posterior: lo despliega el siguiente"; exit 0 ;;
  sin-run) falla "no aparece la CI de main de ${sha:0:7}" ;;
  *) falla "CI de main (${2:-?}) en «${1:-?}». Valorar revert" ;;
esac
set -- $(esperar_run deploy.yml "$sha" main)
case "${1:-}" in
  success) ;;
  cancelled) echo "Despliegue de ${sha:0:7} cancelado por uno posterior: lo cubre el siguiente"; exit 0 ;;
  sin-run) falla "no aparece el despliegue de ${sha:0:7}" ;;
  *) falla "despliegue (${2:-?}) en «${1:-?}». Valorar revert" ;;
esac
code=$(curl -s -o /dev/null -w '%{http_code}' "$prod")
[ "$code" = 200 ] || falla "desplegado, pero producción responde $code"
echo "Desplegado ${sha:0:7} (run $2). Producción 200. OK"
