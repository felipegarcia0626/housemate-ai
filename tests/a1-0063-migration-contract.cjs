const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const migrationPath = path.resolve(
  __dirname,
  "../database/migrations/0063_reconcile_user_identifier_and_pending_proposal_version.sql",
);

async function waitForBlocker(observer, pid, blockerPid, label) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const result = await observer.query(
      "SELECT pg_blocking_pids($1) AS blockers",
      [pid],
    );
    if (result.rows[0].blockers.map(Number).includes(Number(blockerPid))) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for the 0063 row-lock boundary: ${label}`);
}

async function expectMigrationFailure(client, migrationSql, messageFragment, label) {
  let observedError = null;
  try {
    await client.query(migrationSql);
  } catch (error) {
    observedError = error;
  }

  assert.ok(observedError, `${label}: migration unexpectedly succeeded`);
  assert.ok(
    observedError.message.includes(messageFragment),
    `${label}: unexpected migration error: ${observedError.message}`,
  );

  try {
    await client.query("ROLLBACK");
  } catch (rollbackError) {
    throw new AggregateError(
      [observedError, rollbackError],
      `${label}: migration failed as expected but its transaction could not be rolled back`,
      { cause: observedError },
    );
  }
}

module.exports = async function a1Migration0063ContractTests(postgres) {
  const databaseName = `a1_0063_${randomUUID().replaceAll("-", "")}`;
  const migrationSql = await fs.readFile(migrationPath, "utf8");
  const uniqueGuardStart = migrationSql.indexOf("count(*) FILTER (");
  const uniqueGuardEnd = migrationSql.indexOf(
    "INTO v_unique_named_count",
    uniqueGuardStart,
  );
  assert.ok(uniqueGuardStart >= 0 && uniqueGuardEnd > uniqueGuardStart);
  const uniqueGuard = migrationSql.slice(uniqueGuardStart, uniqueGuardEnd);
  for (const predicate of [
    "WHERE c.contype = 'u'",
    "AND c.conkey = ARRAY[v_external_attnum]::smallint[]",
    "AND c.convalidated",
    "AND c.conislocal",
    "AND c.coninhcount = 0",
    "AND NOT c.condeferrable",
    "AND NOT c.condeferred",
    "AND c.connoinherit",
    "AND i.indrelid = c.conrelid",
    "AND i.indisunique",
    "AND i.indisvalid",
    "AND i.indisready",
    "AND i.indislive",
    "AND i.indnkeyatts = 1",
    "AND i.indnatts = 1",
    "AND i.indimmediate",
    "AND NOT i.indisprimary",
    "AND i.indkey[0] = v_external_attnum",
    "AND i.indcollation[0] = v_external_collation",
    "AND i.indclass[0] = (",
    "AND i.indoption[0] = 0",
    "AND NOT i.indnullsnotdistinct",
    "AND i.indpred IS NULL",
    "AND i.indexprs IS NULL",
    "AND index_relation.relkind = 'i'",
    "AND index_relation.relnamespace = c.connamespace",
    "AND index_relation.relname = c.conname",
    "AND am.amname = 'btree'",
  ]) {
    assert.ok(uniqueGuard.includes(predicate), `UNIQUE guard is missing ${predicate}`);
  }
  assert.ok(!uniqueGuard.includes("AND NOT c.connoinherit"));

  const admin = postgres.getPgClient("postgres");
  const activeClients = [];
  let adminConnected = false;
  let databaseCreated = false;
  let primaryError = null;
  const cleanupErrors = [];

  async function connect(database) {
    const client = postgres.getPgClient(database);
    activeClients.push(client);
    await client.connect();
    return client;
  }

  try {
    await admin.connect();
    adminConnected = true;
    await admin.query(`CREATE DATABASE "${databaseName}" TEMPLATE housemate_test`);
    databaseCreated = true;

    const client = await connect(databaseName);

    const existingUnique = await client.query(`
      SELECT
        c.contype = 'u'
          AND c.conislocal
          AND c.coninhcount = 0
          AND c.connoinherit
          AND NOT c.condeferrable
          AND NOT c.condeferred
          AND c.convalidated
          AND i.indrelid = c.conrelid
          AND i.indisunique
          AND i.indisvalid
          AND i.indisready
          AND i.indislive
          AND i.indnkeyatts = 1
          AND i.indnatts = 1
          AND i.indimmediate
          AND NOT i.indisprimary
          AND i.indkey[0] = a.attnum
          AND i.indcollation[0] = a.attcollation
          AND i.indclass[0] = (
            SELECT op.oid
              FROM pg_catalog.pg_opclass AS op
              JOIN pg_catalog.pg_namespace AS opn ON opn.oid = op.opcnamespace
             WHERE opn.nspname = 'pg_catalog'
               AND op.opcname = 'text_ops'
               AND op.opcintype = a.atttypid
               AND op.opcdefault
               AND op.opcmethod = am.oid
          )
          AND i.indoption[0] = 0
          AND NOT i.indnullsnotdistinct
          AND i.indpred IS NULL
          AND i.indexprs IS NULL
          AND index_relation.relkind = 'i'
          AND index_relation.relnamespace = c.connamespace
          AND index_relation.relname = c.conname
          AND am.amname = 'btree' AS exact_contract
        FROM pg_catalog.pg_constraint AS c
        JOIN pg_catalog.pg_index AS i ON i.indexrelid = c.conindid
        JOIN pg_catalog.pg_class AS index_relation
          ON index_relation.oid = i.indexrelid
        JOIN pg_catalog.pg_am AS am ON am.oid = index_relation.relam
        JOIN pg_catalog.pg_attribute AS a
          ON a.attrelid = c.conrelid
         AND a.attname = 'external_identifier'
         AND NOT a.attisdropped
       WHERE c.conrelid = 'public.tb_users'::regclass
         AND c.conname = 'uq_tb_users_external_identifier'
    `);
    assert.equal(existingUnique.rowCount, 1);
    assert.equal(existingUnique.rows[0].exact_contract, true);

    await client.query(`
      CREATE TEMP TABLE a1_0063_user_snapshot AS
      SELECT id, to_jsonb(user_row) AS row_data
        FROM public.tb_users AS user_row;
    `);

    const nullCount = await client.query(
      "SELECT count(*)::int AS count FROM public.tb_users WHERE external_identifier IS NULL",
    );
    assert.equal(
      nullCount.rows[0].count,
      0,
      "clone must be safe to restore NOT NULL for the prestate fixture",
    );

    const householdId = randomUUID();
    const proposalId = randomUUID();
    await client.query(
      "INSERT INTO public.tb_households(id, name) VALUES ($1, 'A1.1 0063 disposable clone fixture')",
      [householdId],
    );
    await client.query(
      `INSERT INTO public.tb_pending_proposals(
         id, household_id, conversation_key, operation_type, payload, status
       ) VALUES ($1, $2, $3, 'CREATE_EXPENSE', '{"fixture":"0063"}'::jsonb, 'AWAITING_CONFIRMATION')`,
      [proposalId, householdId, `a1-0063:${proposalId}`],
    );

    await client.query(`
      CREATE TEMP TABLE a1_0063_proposal_snapshot_with_fixture AS
      SELECT id, to_jsonb(proposal) - 'version' AS row_data
        FROM public.tb_pending_proposals AS proposal
    `);
    await client.query(
      "ALTER TABLE public.tb_users ALTER COLUMN external_identifier SET NOT NULL",
    );
    await client.query(
      "DROP TRIGGER trg_tb_pending_proposals_set_monotonic_version ON public.tb_pending_proposals",
    );
    await client.query(
      "DROP FUNCTION public.fn_set_pending_proposal_version()",
    );
    await client.query(
      "ALTER TABLE public.tb_pending_proposals DROP CONSTRAINT ck_tb_pending_proposals_version_positive",
    );
    await client.query(
      "ALTER TABLE public.tb_pending_proposals DROP COLUMN version",
    );

    const prestate = await client.query(`
      SELECT
        (SELECT attnotnull FROM pg_catalog.pg_attribute
          WHERE attrelid='public.tb_users'::regclass
            AND attname='external_identifier' AND NOT attisdropped) AS external_not_null,
        EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
          WHERE attrelid='public.tb_pending_proposals'::regclass
            AND attname='version' AND NOT attisdropped) AS version_column_exists,
        EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
          WHERE conrelid='public.tb_pending_proposals'::regclass
            AND conname='ck_tb_pending_proposals_version_positive') AS version_check_exists,
        pg_catalog.to_regprocedure(
          'public.fn_set_pending_proposal_version()'
        ) IS NOT NULL AS version_function_exists,
        EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
          WHERE tgrelid='public.tb_pending_proposals'::regclass
            AND tgname='trg_tb_pending_proposals_set_monotonic_version') AS version_trigger_exists
    `);
    assert.equal(prestate.rows[0].external_not_null, true);
    assert.equal(prestate.rows[0].version_column_exists, false);
    assert.equal(prestate.rows[0].version_check_exists, false);
    assert.equal(prestate.rows[0].version_function_exists, false);
    assert.equal(prestate.rows[0].version_trigger_exists, false);

    await client.query(migrationSql);

    const restoredState = await client.query(`
      SELECT
        (SELECT attnotnull FROM pg_catalog.pg_attribute
          WHERE attrelid='public.tb_users'::regclass
            AND attname='external_identifier' AND NOT attisdropped) AS external_not_null,
        (SELECT count(*)::int FROM public.tb_pending_proposals) AS proposal_count,
        (SELECT count(*)::int FROM public.tb_pending_proposals
          WHERE version <> 1 OR version IS NULL) AS non_initial_versions,
        (SELECT att.attnotnull
           FROM pg_catalog.pg_attribute AS att
          WHERE att.attrelid='public.tb_pending_proposals'::regclass
            AND att.attname='version' AND NOT att.attisdropped) AS version_not_null,
        (SELECT format_type(att.atttypid, att.atttypmod)
          FROM pg_catalog.pg_attribute AS att
         WHERE att.attrelid='public.tb_pending_proposals'::regclass
           AND att.attname='version' AND NOT att.attisdropped) AS version_type,
        (SELECT pg_catalog.pg_get_expr(def.adbin, def.adrelid)
          FROM pg_catalog.pg_attribute AS att
          JOIN pg_catalog.pg_attrdef AS def
            ON def.adrelid=att.attrelid AND def.adnum=att.attnum
         WHERE att.attrelid='public.tb_pending_proposals'::regclass
           AND att.attname='version' AND NOT att.attisdropped) AS version_default,
        (SELECT pg_catalog.regexp_replace(
                  lower(pg_catalog.pg_get_constraintdef(c.oid, true)),
                  '[[:space:]()]', '', 'g'
                )
          FROM pg_catalog.pg_constraint AS c
         WHERE c.conrelid='public.tb_pending_proposals'::regclass
           AND c.conname='ck_tb_pending_proposals_version_positive') AS version_check,
        (SELECT c.contype='c' AND c.convalidated
                  AND pg_catalog.regexp_replace(
                    lower(pg_catalog.pg_get_constraintdef(c.oid, true)),
                    '[[:space:]()]', '', 'g'
                  )='checkversion>0'
           FROM pg_catalog.pg_constraint AS c
          WHERE c.conrelid='public.tb_pending_proposals'::regclass
            AND c.conname='ck_tb_pending_proposals_version_positive') AS version_check_validated,
        (SELECT pg_catalog.pg_get_userbyid(p.proowner)
          FROM pg_catalog.pg_proc AS p
         WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_owner,
        (SELECT p.prosecdef
          FROM pg_catalog.pg_proc AS p
         WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_security_definer,
        (SELECT p.proconfig
          FROM pg_catalog.pg_proc AS p
         WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_config,
        (SELECT p.pronargs::int
           FROM pg_catalog.pg_proc AS p
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_argument_count,
        (SELECT p.prorettype='pg_catalog.trigger'::regtype::oid
                  AND p.prokind='f'
                  AND NOT p.proretset
           FROM pg_catalog.pg_proc AS p
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_returns_trigger,
        (SELECT lang.lanname
           FROM pg_catalog.pg_proc AS p
           JOIN pg_catalog.pg_language AS lang ON lang.oid=p.prolang
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_language,
        (SELECT pg_catalog.regexp_replace(
                  pg_catalog.btrim(p.prosrc), '[[:space:]]+', ' ', 'g'
                )
           FROM pg_catalog.pg_proc AS p
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_source_normalized,
        (SELECT count(*)::int
          FROM pg_catalog.pg_proc AS p
          CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
          ) AS acl
         WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_acl_entries,
        (SELECT COALESCE(
                  pg_catalog.jsonb_agg(
                    pg_catalog.jsonb_build_object(
                      'grantee', CASE WHEN acl.grantee=0::oid THEN 'PUBLIC'
                                      ELSE pg_catalog.pg_get_userbyid(acl.grantee) END,
                      'privilege_type', acl.privilege_type,
                      'is_grantable', acl.is_grantable
                    ) ORDER BY acl.grantee, acl.privilege_type, acl.grantor
                  ),
                  '[]'::jsonb
                )
           FROM pg_catalog.pg_proc AS p
           CROSS JOIN LATERAL pg_catalog.aclexplode(
             COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
           ) AS acl
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_acl,
        (SELECT pg_catalog.has_function_privilege(
                  'anon', p.oid, 'EXECUTE'
                )
           FROM pg_catalog.pg_proc AS p
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS anon_can_execute_function,
        (SELECT pg_catalog.has_function_privilege(
                  'authenticated', p.oid, 'EXECUTE'
                )
           FROM pg_catalog.pg_proc AS p
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS authenticated_can_execute_function,
        (SELECT pg_catalog.has_function_privilege(
                  'service_role', p.oid, 'EXECUTE'
                )
           FROM pg_catalog.pg_proc AS p
          WHERE p.oid='public.fn_set_pending_proposal_version()'::regprocedure) AS service_role_can_execute_function,
        (SELECT t.tgtype::int
          FROM pg_catalog.pg_trigger AS t
         WHERE t.tgrelid='public.tb_pending_proposals'::regclass
           AND t.tgname='trg_tb_pending_proposals_set_monotonic_version') AS trigger_type,
        (SELECT t.tgenabled::text
           FROM pg_catalog.pg_trigger AS t
          WHERE t.tgrelid='public.tb_pending_proposals'::regclass
            AND t.tgname='trg_tb_pending_proposals_set_monotonic_version') AS trigger_enabled,
        (SELECT t.tgfoid='public.fn_set_pending_proposal_version()'::regprocedure::oid
                  AND t.tgconstraint=0
                  AND t.tgnargs=0
                  AND t.tgargs=''::bytea
                  AND t.tgqual IS NULL
                  AND t.tgattr::text=''
                  AND NOT t.tgisinternal
           FROM pg_catalog.pg_trigger AS t
          WHERE t.tgrelid='public.tb_pending_proposals'::regclass
            AND t.tgname='trg_tb_pending_proposals_set_monotonic_version') AS trigger_definition_exact,
        (SELECT count(*)::int FROM (
          (SELECT id, row_data FROM a1_0063_proposal_snapshot_with_fixture
           EXCEPT
           SELECT id, to_jsonb(proposal) - 'version' FROM public.tb_pending_proposals AS proposal)
          UNION ALL
          (SELECT id, to_jsonb(proposal) - 'version' FROM public.tb_pending_proposals AS proposal
           EXCEPT
           SELECT id, row_data FROM a1_0063_proposal_snapshot_with_fixture)
        ) AS differences) AS proposal_data_differences,
        (SELECT count(*)::int FROM (
          (SELECT id, row_data FROM a1_0063_user_snapshot
           EXCEPT
           SELECT id, to_jsonb(user_row) FROM public.tb_users AS user_row)
          UNION ALL
          (SELECT id, to_jsonb(user_row) FROM public.tb_users AS user_row
           EXCEPT
           SELECT id, row_data FROM a1_0063_user_snapshot)
        ) AS differences) AS user_data_differences
    `);
    assert.equal(restoredState.rows[0].external_not_null, false);
    assert.equal(restoredState.rows[0].non_initial_versions, 0);
    assert.equal(restoredState.rows[0].version_type, "bigint");
    assert.equal(restoredState.rows[0].version_not_null, true);
    assert.match(restoredState.rows[0].version_default, /^1(?:::(?:bigint|int8|pg_catalog\.int8))?$/);
    assert.equal(restoredState.rows[0].version_check, "checkversion>0");
    assert.equal(restoredState.rows[0].version_check_validated, true);
    assert.equal(restoredState.rows[0].function_owner, "postgres");
    assert.equal(restoredState.rows[0].function_security_definer, false);
    assert.deepEqual(restoredState.rows[0].function_config, ["search_path=pg_catalog"]);
    assert.equal(restoredState.rows[0].function_acl_entries, 1);
    assert.equal(restoredState.rows[0].function_argument_count, 0);
    assert.equal(restoredState.rows[0].function_returns_trigger, true);
    assert.equal(restoredState.rows[0].function_language, "plpgsql");
    assert.equal(
      restoredState.rows[0].function_source_normalized.trim(),
      "BEGIN IF TG_OP = 'INSERT' THEN NEW.version := 1; ELSE NEW.version := OLD.version + 1; END IF; RETURN NEW; END;",
    );
    assert.deepEqual(restoredState.rows[0].function_acl, [
      {
        grantee: "postgres",
        privilege_type: "EXECUTE",
        is_grantable: false,
      },
    ]);
    assert.equal(restoredState.rows[0].anon_can_execute_function, false);
    assert.equal(restoredState.rows[0].authenticated_can_execute_function, false);
    assert.equal(restoredState.rows[0].service_role_can_execute_function, false);
    assert.equal(restoredState.rows[0].trigger_type, 23);
    assert.equal(restoredState.rows[0].trigger_enabled, "O");
    assert.equal(restoredState.rows[0].trigger_definition_exact, true);
    assert.equal(restoredState.rows[0].proposal_data_differences, 0);
    assert.equal(restoredState.rows[0].user_data_differences, 0);
    assert.ok(restoredState.rows[0].proposal_count >= 1);
    console.log(
      "PASS migration 0063 accepts the local, non-inherited, non-inheritable " +
        "UNIQUE constraint and its exact supporting index",
    );
    console.log(
      "PASS migration 0063 restores pre-0050/0056 schema in an isolated clone " +
        "and preserves row data",
    );

    await client.query(`
      CREATE TEMP TABLE a1_0063_complete_snapshot AS
      SELECT id, to_jsonb(proposal) AS row_data
        FROM public.tb_pending_proposals AS proposal
    `);
    // A3.22 excluded 0063: its original source guard rejects even a complete
    // contract because btrim does not remove surrounding newlines. Verify the
    // precise rejection and that it leaves the complete state unchanged.
    await expectMigrationFailure(client, migrationSql,
      "fn_set_pending_proposal_version() has an unexpected definition or owner",
      "excluded migration on complete contract");
    const noOpDifferences = await client.query(`
      SELECT count(*)::int AS count
        FROM (
          (SELECT id, row_data FROM a1_0063_complete_snapshot
           EXCEPT
           SELECT id, to_jsonb(proposal) FROM public.tb_pending_proposals AS proposal)
          UNION ALL
          (SELECT id, to_jsonb(proposal) FROM public.tb_pending_proposals AS proposal
           EXCEPT
           SELECT id, row_data FROM a1_0063_complete_snapshot)
        ) AS differences
    `);
    assert.equal(noOpDifferences.rows[0].count, 0);
    console.log("PASS excluded migration 0063 fails closed on the complete contract without rewriting proposal rows");

    await client.query(
      "ALTER TABLE public.tb_users ALTER COLUMN external_identifier SET NOT NULL",
    );
    await client.query(
      "DROP TRIGGER trg_tb_pending_proposals_set_monotonic_version ON public.tb_pending_proposals",
    );
    await expectMigrationFailure(
      client,
      migrationSql,
      "partial 0056 version contract",
      "partial version-object set",
    );
    const partialState = await client.query(`
      SELECT
        (SELECT attnotnull FROM pg_catalog.pg_attribute
          WHERE attrelid='public.tb_users'::regclass
            AND attname='external_identifier' AND NOT attisdropped) AS external_not_null,
        EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
          WHERE tgrelid='public.tb_pending_proposals'::regclass
            AND tgname='trg_tb_pending_proposals_set_monotonic_version') AS trigger_exists
    `);
    assert.equal(partialState.rows[0].external_not_null, true);
    assert.equal(partialState.rows[0].trigger_exists, false);
    console.log("PASS migration 0063 rejects partial contracts before changing external_identifier");

    await client.query(`
      CREATE TRIGGER trg_tb_pending_proposals_set_monotonic_version
      BEFORE INSERT OR UPDATE ON public.tb_pending_proposals
      FOR EACH ROW EXECUTE FUNCTION public.fn_set_pending_proposal_version()
    `);
    await client.query(`
      CREATE OR REPLACE FUNCTION public.fn_set_pending_proposal_version()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = pg_catalog
      AS $body$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          NEW.version := 1;
        ELSE
          NEW.version := OLD.version + 2;
        END IF;
        RETURN NEW;
      END;
      $body$
    `);
    await expectMigrationFailure(
      client,
      migrationSql,
      "fn_set_pending_proposal_version() has an unexpected definition or owner",
      "divergent trigger function definition",
    );
    const divergentState = await client.query(`
      SELECT
        (SELECT attnotnull FROM pg_catalog.pg_attribute
          WHERE attrelid='public.tb_users'::regclass
            AND attname='external_identifier' AND NOT attisdropped) AS external_not_null,
        (SELECT prosrc FROM pg_catalog.pg_proc
          WHERE oid='public.fn_set_pending_proposal_version()'::regprocedure) AS function_source
    `);
    assert.equal(divergentState.rows[0].external_not_null, true);
    assert.match(divergentState.rows[0].function_source, /OLD\.version\s*\+\s*2/);
    console.log("PASS migration 0063 rejects a divergent existing function without replacing it");

    const first = await connect(databaseName);
    const second = await connect(databaseName);
    const observer = await connect(databaseName);
    await Promise.all(
      [first, second, observer].map((session) =>
        session.query("SET statement_timeout='12s'"),
      ),
    );

    // Restore the exact helper only inside the disposable clone so the trigger
    // test isolates row-version increments from expected_version RPC checks.
    await client.query(`
      CREATE OR REPLACE FUNCTION public.fn_set_pending_proposal_version()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = pg_catalog
      AS $body$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          NEW.version := 1;
        ELSE
          NEW.version := OLD.version + 1;
        END IF;
        RETURN NEW;
      END;
      $body$
    `);
    await client.query(
      "ALTER TABLE public.tb_users ALTER COLUMN external_identifier DROP NOT NULL",
    );

    const proposalPid = Number((await first.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
    await first.query("BEGIN");
    await first.query(
      "UPDATE public.tb_pending_proposals SET payload=payload WHERE id=$1",
      [proposalId],
    );
    await second.query("BEGIN");
    const contenderPid = Number((await second.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
    const secondUpdate = second.query(
      "UPDATE public.tb_pending_proposals SET payload=payload WHERE id=$1",
      [proposalId],
    );
    await waitForBlocker(observer, contenderPid, proposalPid, "trigger-only concurrent UPDATE");
    await first.query("COMMIT");
    await secondUpdate;
    await second.query("COMMIT");

    const concurrentResult = await observer.query(
      "SELECT version::text AS version, status, payload FROM public.tb_pending_proposals WHERE id=$1",
      [proposalId],
    );
    assert.equal(concurrentResult.rows[0].version, "3");
    assert.equal(concurrentResult.rows[0].status, "AWAITING_CONFIRMATION");
    assert.deepEqual(concurrentResult.rows[0].payload, { fixture: "0063" });
    console.log(
      "PASS trigger-only concurrent UPDATEs serialize two increments " +
        "without expected_version RPC checks",
    );

    const divergentUniqueFixtures = [
      [
        "UNIQUE on a different column",
        "UNIQUE (id)",
      ],
      [
        "deferrable UNIQUE constraint",
        "UNIQUE (external_identifier) DEFERRABLE",
      ],
    ];
    for (const [label, definition] of divergentUniqueFixtures) {
      await client.query(`
        ALTER TABLE public.tb_users
          DROP CONSTRAINT uq_tb_users_external_identifier
      `);
      await client.query(`
        ALTER TABLE public.tb_users
          ADD CONSTRAINT uq_tb_users_external_identifier ${definition}
      `);
      await expectMigrationFailure(
        client,
        migrationSql,
        "uq_tb_users_external_identifier is missing or divergent",
        label,
      );
      console.log(`PASS migration 0063 rejects ${label}`);
    }

  } catch (error) {
    primaryError = error;
  } finally {
    for (const client of activeClients.reverse()) {
      try {
        await client.end();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }

    if (databaseCreated && adminConnected) {
      try {
        await admin.query(`DROP DATABASE "${databaseName}"`);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }

    if (adminConnected) {
      try {
        await admin.end();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
  }

  if (primaryError && cleanupErrors.length > 0) {
    throw new AggregateError(
      [primaryError, ...cleanupErrors],
      "A1.1 0063 migration contract test failed and cleanup also reported errors",
      { cause: primaryError },
    );
  }
  if (primaryError) throw primaryError;
  if (cleanupErrors.length > 0) {
    throw new AggregateError(
      cleanupErrors,
      "A1.1 0063 migration contract test cleanup failed",
    );
  }
};
