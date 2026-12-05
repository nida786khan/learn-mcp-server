# Release checklist

- [ ] Review the diff and changelog; keep tool name, input and output changes backward compatible where possible.
- [ ] Run typecheck, Workers-runtime tests, widget build, evals and architecture check.
- [ ] Confirm staging and production use different D1 databases, Neon branches, KV namespaces and secrets.
- [ ] Deploy staging from the protected manual workflow and run the cross-client checklist.
- [ ] Check logs, traces, tenant-isolation results and error rates before requesting production approval.
- [ ] Confirm production environment protection is enabled in GitHub and all required secrets are configured there.
- [ ] Deploy production only after a human approves the protected GitHub environment.
- [ ] Watch errors, request duration and CPU after release; roll back to the last known-good Worker version if a gate fails.
- [ ] Record release version, test evidence and rollback result in `NOTES.md`.

This repository contains workflow configuration only. It has not deployed a Worker, created a Cloudflare resource or performed a rollback.
