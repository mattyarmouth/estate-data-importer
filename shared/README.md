# shared/

Code the website (`web/`) and the phone app (`mobile/`) both use, kept in one place:

- `api-types.ts` – what the server sends back
- `format.ts` – UK number/date formatting and status wording
- `review.ts` – how a review item's suggestion is worked out (our rules first, then the AI)
- `contract/responses.json` – real server responses, recorded by `backend/tests/test_api.py::test_responses_match_the_contract_the_apps_are_built_against`

**Edit files here, then run `node scripts/sync-shared.mjs`.** It copies them into `web/src/shared/` and
`mobile/src/shared/` (copies, because EAS Build only uploads the `mobile/` folder) and writes
`contract.check.ts`, which makes each app's type-check fail if the recorded responses and `api-types.ts` disagree.

If the server's responses change shape, the backend test fails. Then:

```
cd backend && UPDATE_CONTRACT=1 python -m pytest -q -k contract
cd .. && node scripts/sync-shared.mjs
cd mobile && npm run typecheck     # and: cd web && npx tsc -b
```

and fix `api-types.ts` until both type-checks pass. CI runs `node scripts/sync-shared.mjs --check`.
