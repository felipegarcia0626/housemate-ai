// Only invoked by the verified disposable SQL runner, never from a provider URL.
const assert = require("node:assert/strict");

module.exports = async function testBudgetConcurrency(postgres) {
  const observer = postgres.getPgClient("housemate_test");
  const first = postgres.getPgClient("housemate_test");
  const second = postgres.getPgClient("housemate_test");
  const actor = "77000000-0000-4000-8000-000000000091";
  const template = { method: "FREE", status: "TEMPLATE", allocations: [] };
  const active = { method: "FREE", status: "ACTIVE", allocations: [] };
  try {
    await Promise.all([observer.connect(), first.connect(), second.connect()]);
    // Only setup is visible to both transactions. The runner drops its whole
    // disposable database at shutdown, including this single synthetic identity.
    await observer.query(
      "INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,'p1-race@example.test',now())",
      [actor],
    );
    for (const db of [first, second]) {
      await db.query(
        "SET statement_timeout='15s'; SET request.jwt.claim.role='authenticated'; SET ROLE authenticated",
      );
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [
        actor,
      ]);
    }
    const h = (
      await first.query("SELECT public.fn_ensure_individual_household() AS id")
    ).rows[0].id;
    await first.query("SELECT public.fn_budget_save($1,NULL,0,$2)", [
      h,
      template,
    ]);
    const save = async (db, version, config) =>
      (
        await db.query(
          "SELECT public.fn_budget_save($1,date '9990-01-01',$2,$3) AS plan",
          [h, version, config],
        )
      ).rows[0].plan;
    const pid = (await second.query("SELECT pg_backend_pid() AS pid")).rows[0]
      .pid;
    async function race(version, input) {
      await first.query("BEGIN");
      await second.query("BEGIN");
      const winner = await save(first, version, input);
      const other = save(second, version, input).catch((error) => ({
        error: error.code,
      }));
      const deadline = Date.now() + 5000;
      while (
        !(
          await observer.query(
            "SELECT cardinality(pg_blocking_pids($1))>0 AS waiting",
            [pid],
          )
        ).rows[0].waiting
      ) {
        if (Date.now() >= deadline)
          throw new Error("Budget contention was not observed");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await first.query("COMMIT");
      const loser = await other;
      await second.query("ROLLBACK");
      return { winner, loser };
    }
    const period = await race(0, null);
    assert.equal(period.winner.created, true);
    assert.equal(period.loser.created, false);
    assert.equal(period.winner.id, period.loser.id);
    const edit = await race(1, active);
    assert.equal(edit.winner.version, "2");
    assert.equal(edit.loser.error, "40001");
    const count = await observer.query(
      "SELECT count(*)::int AS n FROM public.tb_budget_plans WHERE household_id=$1 AND month_start IS NOT NULL",
      [h],
    );
    assert.equal(count.rows[0].n, 1);
    console.log(
      "PASS P1 concurrent materialization and stale update with observed PostgreSQL lock waits",
    );
  } finally {
    await Promise.allSettled([
      first.query("ROLLBACK"),
      second.query("ROLLBACK"),
    ]);
    await Promise.all([first.end(), second.end(), observer.end()]);
  }
};
