#!/usr/bin/env bash
# Run every LabTrak/SOS node test plus the headless-Chrome smoke + calc golden checks.
set -u
cd "$(dirname "$0")/.."
fail=0
for f in js/*.test.js sos/*.test.js; do
  if node "$f" > /tmp/labtrak-test.out 2>&1; then echo "ok   $f"; else echo "FAIL $f"; sed -n '1,15p' /tmp/labtrak-test.out; fail=1; fi
done
node tests/smoke/labtrak-smoke.mjs || fail=1
node tests/smoke/labtrak-golden.mjs || fail=1
node tests/smoke/fc-theme-smoke.mjs || fail=1
node tests/smoke/foc-chart-smoke.mjs || fail=1
node tests/smoke/lt-theme-smoke.mjs || fail=1
node tests/smoke/r18-checklists-smoke.mjs || fail=1
node tests/smoke/core-drill-smoke.mjs || fail=1
node tests/smoke/borelog-lazy-smoke.mjs || fail=1
node tests/smoke/supplier-portal-smoke.mjs || fail=1
node tests/smoke/eticket-digital-form-smoke.mjs || fail=1
node tests/smoke/eticket-dropdowns-smoke.mjs || fail=1
node tests/smoke/eticket-missing-tickets-smoke.mjs || fail=1
node tests/smoke/eticket-digital-loads-smoke.mjs || fail=1
node tests/smoke/eticket-module-smoke.mjs || fail=1
node tests/smoke/people-directory-smoke.mjs || fail=1
node tests/smoke/home-hub-drag-smoke.mjs || fail=1
node tests/smoke/sample-paint-memory-smoke.mjs || fail=1
node tests/smoke/concrete-save-speed-smoke.mjs || fail=1
node tests/smoke/tenant-swap-smoke.mjs || fail=1
node tests/smoke/dmf-onepass-smoke.mjs || fail=1
node tests/smoke/lazy-screens-smoke.mjs || fail=1
node tests/smoke/guided-fc-smoke.mjs || fail=1
node tests/smoke/guided-concrete-soil-smoke.mjs || fail=1
node tests/smoke/guided-etickets-portals-smoke.mjs || fail=1
node tests/smoke/guided-ops-admin-smoke.mjs || fail=1
node tests/smoke/soil-multipoint-limits-smoke.mjs || fail=1
node tests/smoke/consultant-portal-smoke.mjs || fail=1
node tests/smoke/eticket-mix-fixes-smoke.mjs || fail=1
node tests/smoke/qr-slip-reprint-smoke.mjs || fail=1
node tests/smoke/borelog-back-smoke.mjs || fail=1
node tests/smoke/sos-per-source-smoke.mjs || fail=1
node tests/smoke/sos-chart-smoke.mjs || fail=1
node tests/rls/eticket-mix-fixes.test.mjs || fail=1
node tests/rls/rls-lockdown.test.mjs || fail=1
node tests/rls/rls-lockdown-sos.test.mjs || fail=1
node tests/rls/r18-staff-access.test.mjs || fail=1
node tests/rls/sos-source-contacts.test.mjs || fail=1
exit $fail
