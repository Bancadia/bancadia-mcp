# Plan: `POST /v1/listings` (create a business checking listing)

Status: draft plan, not implemented.

## Goal

One admin call creates the metadata for a new business checking listing:

1. The institution. The call either creates a new one or links to an existing one.
2. The `business_deposit_accounts` row.
3. The `business_checking_details` row.

The new listing starts as `paused`. It goes live through the existing `POST /v1/listings/{id}/resume`. Fees, features, plan tiers, promotions, target segments, sources and integrations are added through the existing `/v1/listings/{id}/...` endpoints, using the listing id this call returns.

Every write happens in one Postgres function, `admin_create_listing`, in one transaction with its audit row. This matches every other admin write (`admin_mutate` 097/110, `admin_update_details` and `admin_set_status` 098). The Worker reaches Postgres through PostgREST, where each call is its own transaction. Only a function can make all the inserts and the audit row succeed or fail together (see the 097 header).

## Decisions made

| Decision | Choice |
|---|---|
| Where the writes happen | DB function `admin_create_listing` (bancadia-db migration 116), called with `rpc()` |
| Initial status | `paused`, then published with the existing `POST /{id}/resume`. `admin_set_status` only resumes from `paused`, so a `draft` listing could never be published through the API. |
| Institution | Exactly one of `institution_id` (link an existing institution) or `institution` (create a new one) |
| Duplicate slug | App-side pre-check before the RPC, plus the existing UNIQUE constraint as the race-proof guard. Both return the same error (see the slug check section). |
| Ids | Made by the database (`gen_random_uuid()` defaults), never by the app |

## Facts from the schema

Sources: bancadia-db migrations 001, 008, 020, 021, 035, 042, 044, 052, 083, 092, 097, 098, 102, 110, and `src/lib/database.types.ts`.

| Table | PK | How the id is made | NOT NULL with no default (must be supplied) |
|---|---|---|---|
| `institutions` | `id uuid` | `DEFAULT gen_random_uuid()` | `name`, `institution_type` (`institution_type_enum`) |
| `business_deposit_accounts` | `id uuid` | `DEFAULT gen_random_uuid()` | `institution_id` (FK), `product_name`, `product_type`, `application_url`, `insurance_type`, `entity_types_accepted`, `listing_slug` (UNIQUE, `^[a-z0-9]+(-[a-z0-9]+)*$`) |
| `business_checking_details` | `listing_id uuid` | **No default.** It is the FK to `business_deposit_accounts.id`, so the function sets it to the new account id. | none: every other column is nullable or has a default |

- `institutions.name` has no UNIQUE constraint. That is why the client can pass an existing `institution_id` instead of creating a duplicate.
- `available_states` has a CHECK (102): non-empty, holding only `'ALL'` or USPS codes.
- `listing_audits` needs `institution_id`, `listing_id`, `action`, `actor_id` and `actor_email`, and is append-only.
- Every public RPC filters on `listing_status = 'active'` (073), so a `paused` listing is invisible to MCP and REST.

## Where the ids come from

**Postgres makes every id, inside the function. The app makes none and needs no `uuid` package.**

- **New `institutions.id`.** The column default `gen_random_uuid()` fills it in the institution `INSERT ... RETURNING`.
- **Existing institution.** The caller sends the id as `institution_id`. The function checks that it exists.
- **`business_deposit_accounts.id`, the listing id.** The column default `gen_random_uuid()` fills it, and `RETURNING` hands it to the next step.
- **`business_checking_details.listing_id`.** The function copies the account id into it. It is a foreign key, not a new id.
- **`listing_audits.id`.** The column default fills it.

The function returns all three rows. The app reads the ids from that result.

## DB function (bancadia-db `supabase/migrations/116_admin_create_listing.sql`)

It follows the 097/098 conventions:

- `LANGUAGE plpgsql`, `SECURITY INVOKER`, and `SET search_path TO 'public', 'pg_temp'`.
- EXECUTE is granted to `service_role` only.
- Column names go through `format('%I')`, never concatenation.
- Payload keys are checked against an allowlist built by `admin__columns()`. An unknown or read-only key raises 22023.

Errors use the SQLSTATEs the Worker already maps in `DB_STATUS`.

```sql
-- Create a business checking listing (bancadia-mcp POST /v1/listings) in one transaction:
-- optional new institution, business_deposit_accounts (product_type 'checking', listing_status 'paused'),
-- business_checking_details, and one listing_audits row (action 'created').
-- Same contract as 097/098: INVOKER, service_role only. Ids come from the gen_random_uuid() column defaults.
-- Rollback: DROP FUNCTION admin_create_listing, admin__insert_row.

-- Insert one row from a jsonb payload; keys outside p_allowed raise 22023. Omitted columns take their
-- defaults (only the payload's keys are listed in the INSERT). Same steps as admin_mutate's create branch.
CREATE OR REPLACE FUNCTION public.admin__insert_row(p_table text, p_payload jsonb, p_allowed text[])
 RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_bad  text;
  v_cols text;
  v_row  jsonb;
BEGIN
  SELECT string_agg(k, ', ') INTO v_bad FROM jsonb_object_keys(p_payload) k WHERE k <> ALL (p_allowed);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '%: unknown or read-only field(s): %', p_table, v_bad USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(format('%I', k), ', ') INTO v_cols FROM jsonb_object_keys(p_payload) k;
  EXECUTE format('INSERT INTO %I (%s) SELECT %s FROM jsonb_populate_record(NULL::%I, $1) RETURNING to_jsonb(%I)',
                 p_table, v_cols, v_cols, p_table, p_table)
    INTO v_row USING p_payload;
  RETURN v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_listing(
  p_institution_id uuid, p_institution jsonb, p_account jsonb, p_details jsonb,
  p_actor_id uuid, p_actor_label text)
 RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- same exclusions as admin_update_details (098) minus the three this function sets or takes on create
  c_accounts_excl CONSTANT text[] := ARRAY[
    'id', 'institution_id', 'listing_status', 'scheduled_publish_at', 'tracker_url', 'is_affiliate_tracked',
    'agent_matching_paused', 'is_verified', 'staleness_flag', 'last_modified', 'last_verified',
    'schema_version', 'created_at', 'product_type'];
  v_inst    jsonb;
  v_created boolean := p_institution IS NOT NULL;
  v_acct    jsonb;
  v_det     jsonb;
BEGIN
  IF (p_institution_id IS NULL) = (p_institution IS NULL) THEN
    RAISE EXCEPTION 'pass exactly one of institution_id or institution' USING ERRCODE = '22023';
  END IF;

  IF v_created THEN
    v_inst := admin__insert_row('institutions', p_institution,
                                admin__columns('institutions', ARRAY['id', 'is_active', 'created_at', 'updated_at']));
  ELSE
    SELECT to_jsonb(i) INTO v_inst FROM institutions i WHERE i.id = p_institution_id;
    IF v_inst IS NULL THEN
      RAISE EXCEPTION 'institution % not found', p_institution_id USING ERRCODE = '22023';
    END IF;
  END IF;

  v_acct := admin__insert_row('business_deposit_accounts',
    coalesce(p_account, '{}') || jsonb_build_object(
      'institution_id', v_inst ->> 'id', 'product_type', 'checking', 'listing_status', 'paused'),
    admin__columns('business_deposit_accounts', c_accounts_excl) || ARRAY['institution_id', 'product_type', 'listing_status']);

  v_det := admin__insert_row('business_checking_details',
    coalesce(p_details, '{}') || jsonb_build_object('listing_id', v_acct ->> 'id'),
    admin__columns('business_checking_details', ARRAY[]::text[]));

  INSERT INTO listing_audits (institution_id, listing_id, action, actor_id, actor_email, before_values, after_values)
  VALUES ((v_inst ->> 'id')::uuid, (v_acct ->> 'id')::uuid, 'created', p_actor_id, p_actor_label, NULL,
          jsonb_strip_nulls(jsonb_build_object(
            'institutions', CASE WHEN v_created THEN v_inst END,
            'business_deposit_accounts', v_acct - 'tracker_url' - 'tsv',
            'business_checking_details', v_det)));

  RETURN jsonb_build_object('institutions', v_inst, 'business_deposit_accounts', v_acct,
                            'business_checking_details', v_det);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin__insert_row(text, jsonb, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_listing(uuid, jsonb, jsonb, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin__insert_row(text, jsonb, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_listing(uuid, jsonb, jsonb, jsonb, uuid, text) TO service_role;
```

Notes:

- **Why a new `admin__insert_row`.** The new function inserts three times, so the helper is worth having. `admin_mutate`'s create branch has the same steps inline and is left untouched, so this migration does not change a working write path.
- **A bad `institution_id` is 22023, which maps to 422, not 404.** The URL `/v1/listings` exists. What is wrong is a reference in the body.
- **The allowlist is the second line of defense.** It still blocks `tracker_url`, `is_affiliate_tracked`, `listing_status` and the other excluded columns if the zod schema ever drifts.
- **A bad value in any table rolls back everything.** Examples are an enum value (22P02), `available_states` (23514) and numeric overflow (22003). Nothing is left half-created.
- **The generated types.** After the migration, regenerate `src/lib/database.types.ts`, per CLAUDE.md. The admin `db(c)` client is untyped, so the handler does not depend on the regenerated types.

## API

`POST /v1/listings` needs a write token. The existing middleware already rejects any non-GET request from a read token. The success status is `201` with a `Location` header.

### Request: new institution

```json
{
  "institution": {
    "name": "Acme Bank",
    "institution_type": "neobank",
    "display_name": "Acme",
    "website_url": "https://acme.example"
  },
  "account": {
    "listing_slug": "acme-business-checking",
    "product_name": "Acme Business Checking",
    "application_url": "https://acme.example/apply",
    "insurance_type": "fdic",
    "entity_types_accepted": ["llc", "s_corp", "sole_prop"],
    "monthly_fee": 0
  },
  "checking": { "interest_bearing": true, "apy_max": 0.015 }
}
```

### Request: existing institution

```json
{
  "institution_id": "6f1c2a9e-1111-4c3b-9d7e-0a1b2c3d4e5f",
  "account": {
    "listing_slug": "acme-business-checking-plus",
    "product_name": "Acme Business Checking Plus",
    "application_url": "https://acme.example/apply-plus",
    "insurance_type": "fdic",
    "entity_types_accepted": ["llc"]
  }
}
```

The request requires only what the DB requires:

- Exactly one of `institution_id` or `institution`. A new `institution` requires only `name` and `institution_type`.
- `account.listing_slug`, `product_name`, `application_url`, `insurance_type` and `entity_types_accepted` (min 1).
- `checking` is optional. The details row is always inserted, and every column you leave out takes its default.

All other fields are optional and reuse the existing `accountShape` and `checkingShape` validators. Unknown keys are a 422.

The client can never set `product_type`, `listing_status`, `institution_id` (inside `account`), `listing_id`, `tracker_url`, `is_affiliate_tracked` or `tsv`.

### Response `201`

The `institution` object is the existing institution when the request passed `institution_id`.

```json
{
  "data": {
    "institution": { "id": "6f1c…", "name": "Acme Bank", "display_name": "Acme", "institution_type": "neobank", "website_url": "https://acme.example", "support_email": null, "logo_url": null },
    "account": { "id": "b2e4…", "listing_slug": "acme-business-checking", "institution_id": "6f1c…", "product_type": "checking", "listing_status": "paused", "product_name": "Acme Business Checking", "...": "every ACCOUNT_COLUMNS field" },
    "checking": { "listing_id": "b2e4…", "interest_bearing": true, "apy_max": 0.015, "...": "every CHECKING_COLUMNS field" }
  },
  "meta": { "request_id": "…" }
}
```

The response also sets `Location: /v1/listings/b2e4…`. Publish the listing with `POST /v1/listings/b2e4…/resume`.

### Errors

All errors are problem+json, through the existing `body()`, `problem()` and `dbFail()` helpers.

| Case | Status | Detail |
|---|---|---|
| Body is not JSON | 400 | existing message |
| Zod failure: missing field, unknown key, wrong type, bad slug format, both or neither of `institution_id` and `institution` | 422 | field paths |
| `listing_slug` already exists (pre-check or 23505) | **409** | `Listing already exists.` |
| `institution_id` not found (22023) | 422 | `institution … not found` |
| Bad enum value (22P02), bad `available_states` (23514), numeric overflow (22003) | 422 | DB message |
| Read-scope token | 403 | existing middleware |
| Any other DB error | 500 | generic message |

## Listing slug check in the app

Before the RPC, the handler looks the slug up. If a row exists, it returns the "listing already exists" error with no RPC call.

```ts
// Friendly fast path only: two concurrent creates can both pass it, so the UNIQUE constraint
// (business_deposit_accounts_listing_slug_key) is the real guard and returns the same error below.
const taken = await db(c).from('business_deposit_accounts').select('id').eq('listing_slug', slug).maybeSingle()
```

**On the status code.** You asked for a 5XX. The plan uses **409 Conflict** for these reasons:

- A duplicate slug is the caller's mistake, not a server fault.
- The admin API already returns 409 for this same condition. `DB_STATUS` maps 23505 to 409, and `POST /vocab/limit-keys` returns 409 for a duplicate slug.
- Clients and monitoring treat 5XX as "the server broke, retry". Retrying a duplicate never succeeds, and every attempt would count against the error-rate alerts.

To use a 5XX anyway, change the two `problem(c, 409, ...)` calls to `problem(c, 500, ...)`.

## App code changes

### `src/admin/resources.ts` (about 15 lines)

```ts
const listingSlug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
export const createListingSchema = z.strictObject({
  institution_id: z.uuid().optional(),
  institution: z.strictObject({
    name: s, institution_type: s, display_name: sn, website_url: sn, support_email: sn, logo_url: sn,
  } satisfies Shape<TablesInsert<'institutions'>>).optional(),
  account: z.strictObject(accountShape).partial()
    .required({ product_name: true, application_url: true, insurance_type: true, entity_types_accepted: true })
    .extend({ listing_slug: listingSlug }),
  checking: z.strictObject(checkingShape).partial().optional(),
}).refine((b) => (b.institution_id === undefined) !== (b.institution === undefined), {
  message: 'pass exactly one of institution_id or institution',
})
export const INSTITUTION_COLUMNS = ['id', 'name', 'display_name', 'institution_type', 'website_url', 'support_email', 'logo_url']
```

### `src/admin/app.ts` (about 25 lines)

Add `admin.post('/', ...)` next to `admin.get('/')`. Hono matches `/` exactly, so it cannot collide with `/:id`, `/enums` or `/vocab`.

```ts
const LISTING_EXISTS = 'Listing already exists.'

admin.post('/', async (c) => {
  const parsed = await body(c, createListingSchema)
  if ('res' in parsed) return parsed.res
  const { institution_id, institution, account, checking } = parsed.data

  // Fast path only: two concurrent creates can both pass this, so the UNIQUE constraint is the real guard (23505 below).
  const taken = await db(c).from('business_deposit_accounts').select('id').eq('listing_slug', account.listing_slug).maybeSingle()
  if (taken.error) return dbFail(c, taken.error)
  if (taken.data) return problem(c, 409, LISTING_EXISTS)

  const { data, error } = await db(c).rpc('admin_create_listing', {
    p_institution_id: institution_id ?? null, p_institution: (institution ?? null) as Json,
    p_account: account as Json, p_details: (checking ?? {}) as Json,
    p_actor_id: c.get('actor').id, p_actor_label: c.get('actor').label,
  })
  if (error) return error.code === '23505' ? problem(c, 409, LISTING_EXISTS) : dbFail(c, error)

  const r = data as Record<string, Record<string, unknown>>
  const id = r.business_deposit_accounts.id as string
  console.info(`admin listing created id=${id} slug=${account.listing_slug} actor=${c.get('actor').label}`)
  c.header('Location', `/v1/listings/${id}`)
  return ok(c, {
    institution: pick(r.institutions, INSTITUTION_COLUMNS),
    account: pick(r.business_deposit_accounts, ACCOUNT_COLUMNS),
    checking: pick(r.business_checking_details, CHECKING_COLUMNS),
  }, 201)
})
```

`pick` with the existing column lists keeps `tracker_url`, `is_affiliate_tracked` and `tsv` out of the response, as on `PUT /details`.

The 23505 branch only covers the slug. It is the only UNIQUE constraint these inserts can hit: the PKs are new UUIDs, and the details PK is a brand-new listing id.

### Docs

- **CLAUDE.md, admin section.**
  - Add `POST /v1/listings` (`{institution_id | institution, account, checking?}`, creates `paused`, publish with `/resume`) to the route list.
  - Add `admin_create_listing` (116) to the "Writes are Postgres functions" list.
- **There is no OpenAPI change.** The admin API is not in `docs/openapi-rest.json`.

## Delivery order

Each step ends in a check:

1. **bancadia-db migration 116.**
   - `npm run db:reset` in this repo applies it locally.
   - Call the function by hand in psql once for a new institution, once for an existing one, and once with a bad `available_states`. After the bad call, confirm no rows were left behind.
2. **Regenerate `database.types.ts`.**
3. **Schema and handler, with the unit tests.** Then run `npm run lint` and `npm test`.
4. **Integration tests.** Run `npm run db:fresh`, then `npm run test:integration`.
5. **Apply the migration to dev before merging this repo's PR.** CI's integration job runs against dev, and production deploys on merge with no gate.

## Tests

### Unit: `src/__tests__/admin.test.ts` (mocked, through `app.fetch`)

These tests use the file's existing mock setup:

- `from('business_deposit_accounts').select().eq().maybeSingle()` returns the fixture for the slug pre-check.
- `rpc` is a `vi.fn` that records its arguments.

1. **New institution, happy path.** Expect 201, `Location` set, and `data.account.id` from the RPC result. The RPC is called once with `p_institution_id: null`, `p_institution` equal to the body's institution, `p_account` without any server-set keys, and the actor id and label.
2. **Existing institution.** Expect `p_institution_id` = the body's id and `p_institution: null`.
3. **Without `checking`.** Expect `p_details: {}`.
4. **Institution xor.**
   - Both `institution_id` and `institution` returns 422.
   - Neither returns 422.
   - A malformed `institution_id` (not a UUID) returns 422.
   - No pre-check query and no RPC run in any of these.
5. **Required fields.** For each required field (2 institution fields and 5 account fields), drop it and expect 422 with its path. No RPC.
6. **Forbidden fields.** Each of these returns 422 with no RPC: `account.listing_status`, `account.product_type`, `account.institution_id`, `account.tracker_url`, `account.id`, `checking.listing_id`, and an unknown top-level key.
7. **Bad slug format** (`"Acme_Checking"`) returns 422 with no RPC.
8. **Slug pre-check hit.** The pre-check returns `{ id }`. Expect 409 `Listing already exists.`, and `rpc` is never called.
9. **Slug race.** The pre-check is empty, then the RPC returns `{ code: '23505' }`. Expect 409 with the same message.
10. **DB validation pass-through.** The RPC returns `22023` (`institution … not found`). Expect 422 with that message. The RPC returns an unmapped code. Expect 500 with the generic message.
11. **Read-scope token** returns 403 with no pre-check and no RPC.

### Integration: `src/__tests__/integration/admin.integration.test.ts` (real Postgres)

These are write tests, so they go inside the file's existing **local-only** guard. Every create leaves an immutable `listing_audits` row, and those must not pile up on dev.

Each test uses a unique slug (`it-create-<random>`). `afterEach` deletes the institutions the test created, and the cascade removes the account and details.

1. **Create with a new institution, then read it back.** POST returns 201. `GET /v1/listings/{id}` shows:
   - `listing_status: 'paused'` and `product_type: 'checking'`.
   - The institution is linked.
   - `checking` defaults are filled in, for example `physical_debit_card_available: true` and `incoming_domestic_wire_fee: 0`.
   - The sub-resources are empty.
   - All ids are valid UUIDs.
2. **Create with an existing institution.** Create listing A with a new institution, then listing B with `institution_id` = A's institution. The `institutions` row count with that name is still 1, and both listings point to it.
3. **Publish flow.**
   - Right after create, the public `GET /v1/business-checking-listings/{slug}` returns 404.
   - `POST /{id}/fees` with one fee returns 201.
   - `POST /{id}/resume` returns `active`.
   - The public GET now returns the listing.
4. **Duplicate slug.** A second create with the same slug returns 409 `Listing already exists.`, and its new institution was never inserted.
5. **Atomicity.** These use bodies that pass zod but fail in Postgres:
   - Valid institution and account, plus `checking.apy_max: 100000`, which overflows `NUMERIC(6,4)` (22003). Expect 422.
   - A new institution plus `account.available_states: ["XX"]` (23514). Expect 422.
   - In both cases, check afterward that no `institutions` row with that name and no account with that slug exist. This proves the whole create rolled back.
6. **Unknown `institution_id`** (a random UUID) returns 422 `institution … not found`, and no account row exists.
7. **Audit row.** Exactly one `listing_audits` row exists for the new listing:
   - `action = 'created'`.
   - `actor_email` = the token name.
   - `after_values.business_deposit_accounts.listing_slug` matches.
   - `after_values` has an `institutions` key only in the new-institution case.
   - `after_values` contains no `tracker_url`.

### Before pushing

Per CLAUDE.md, run `npm run lint`, `npm test`, `npm run db:fresh` and `npm run test:integration`.

## Out of scope

- Personal products and non-checking business products.
- Editing or deleting institutions.
- Creating sub-resources inline in this call.
- Bulk create.
- Moving `admin_mutate`'s create branch onto `admin__insert_row`. Do that later if wanted.
