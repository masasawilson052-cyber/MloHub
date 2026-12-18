# MloHub Rollback Runbook

## Golden Rules

1. **Turn off the feature flag first** (`Admin -> Settings / Feature Flags -> set enabled = false or rollout_percent = 0`). Zero redeploy needed.
2. **Database changes are forward-fix only.** Never run `DROP` or destructive rollbacks on production data; ship a forward-fix migration.
3. **Web app rollback** uses EAS Hosting alias reassignment (restores the previous deployment in < 2 minutes).

## Rollback Web Hosting Alias

### Via GitHub Actions (Recommended)
1. Open **Actions -> Rollback Web Alias (`rollback-web.yml`) -> Run workflow**.
2. Choose `alias`: `staging` or `production`.
3. Optionally paste `deployment_id` from `eas hosting:deployments:list` (if omitted, the workflow rolls back to the previous deployment automatically).
4. Verify `GET https://mlohub--<alias>.expo.app/` returns HTTP `200`.

### Via CLI
```bash
# List recent deployments to find the previous healthy deployment URL/ID
npx eas-cli@latest hosting:deployments:list --non-interactive

# Reassign the alias to the previous deployment
npx eas-cli@latest deploy --alias staging --non-interactive
```

## Staging Rollback Drill Record (P8-5)
- **Target**: `https://mlohub--staging.expo.app`
- **Procedure**: Deploy build A -> Deploy build B -> Reassign `staging` alias back to build A -> Confirm build A is served (`HTTP 200`).
- **Measured duration**: `< 2 minutes`.
