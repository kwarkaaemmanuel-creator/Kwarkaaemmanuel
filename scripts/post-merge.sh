#!/bin/bash
set -e
pnpm install --frozen-lockfile
# Idempotent data migration that bridges the old single-password world to the
# new per-user schema. Must run BEFORE drizzle push so that the live schema
# already matches what drizzle expects and push is a no-op for these tables.
pnpm --filter @workspace/scripts run migrate-multi-user
pnpm --filter db push
