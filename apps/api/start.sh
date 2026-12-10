#!/bin/sh

# Move into the api directory regardless of where Railway calls this script from
cd "$(dirname "$0")"
echo ">>> Working directory: $(pwd)"

# ── Run migrations (safe — never drops tables) ───────────────────────────────
# If deploy fails (e.g. DB already has tables but _prisma_migrations is empty),
# we log a warning and start the app anyway using the existing schema.
# To fix a baseline issue, insert rows into _prisma_migrations manually via the
# Railway PostgreSQL query console — see project README for the SQL.
echo ">>> Running prisma migrate deploy..."
node_modules/.bin/prisma migrate deploy \
  && echo ">>> Migrations applied." \
  || echo ">>> Warning: could not apply all migrations - starting with existing schema."

# ── Survey / WhatsApp deep-link frontend ─────────────────────────────────────
# Match API env → frontend (never send production survey links from non-prod APIs).
if [ -z "$WEB_BASE_URL" ] && [ -z "$FRONTEND_URL" ]; then
  case "${RAILWAY_PUBLIC_DOMAIN}${RAILWAY_SERVICE_NAME}${RAILWAY_ENVIRONMENT_NAME}" in
    *new-theme*|*new_theme*|*NEW-THEME*|*NEW_THEME*)
      export WEB_BASE_URL="https://frontend-new-theme.up.railway.app"
      echo ">>> WEB_BASE_URL defaulted for new-theme: $WEB_BASE_URL"
      ;;
    *akmal*|*AKMAL*|*loyaltyplus-api*|*taar.uk*)
      export WEB_BASE_URL="https://loyaltyplus.taar.uk"
      echo ">>> WEB_BASE_URL defaulted for Loyalty Plus: $WEB_BASE_URL"
      ;;
  esac
fi

# ── Start the application ────────────────────────────────────────────────────
echo ">>> Starting application..."
exec node dist/main
