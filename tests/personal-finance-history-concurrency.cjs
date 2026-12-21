const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const container = "supabase_db_housemate-jwt-local-nomigrations-2026110";
const database = "housemate_c34_race_" + process.pid;
const cli = (args, input) => execFileSync("docker", ["exec", "-i", container, ...args], { input, encoding: "utf8" }).trim();
const psql = ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", database];
const prefix = fs.readFileSync(path.join(__dirname, "personal-finance-history.sql"), "utf8")
  .split("SET CONSTRAINTS ALL IMMEDIATE;")[0];
const membership = "69000000-0000-4000-8000-000000000032";
const household = "69000000-0000-4000-8000-000000000022";
const actor = "69000000-0000-4000-8000-000000000001";

function call(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["exec", "-i", container, ...psql], { windowsHide: true });
    let stderr = "";
    child.stdout.resume();
    child.stderr.on("data", (part) => { stderr += part; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stderr }));
    child.stdin.end(sql);
  });
}

(async () => {
  cli(["createdb", "-U", "postgres", "-T", "housemate_c1_0069", database]);
  try {
    cli(psql, prefix + `
      UPDATE public.tb_household_members SET role='MEMBER' WHERE id='${membership}';
      UPDATE public.tb_household_members SET role='OWNER' WHERE id='69000000-0000-4000-8000-000000000034';
      COMMIT;
    `);
    const write = call(`
      BEGIN;
      SELECT id FROM public.tb_households WHERE id='${household}' FOR SHARE;
      UPDATE public.tb_expenses SET description='Committed before exit' WHERE id='69000000-0000-4000-8000-000000000042';
      SELECT pg_sleep(2);
      COMMIT;
    `);
    // Observe the update transaction's row lock before issuing both exits.
    const probe = "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND query LIKE 'SELECT pg_sleep(2)%' AND state='active')";
    const deadline = Date.now() + 7000;
    while (cli(psql, probe) !== "t") {
      if (Date.now() > deadline) throw new Error("Writer did not enter its lock window");
    }
    const leave = `SELECT public.fn_leave_household('${actor}','${household}');`;
    const [writer, first, second] = await Promise.all([write, call(leave), call(leave)]);
    assert.equal(writer.code, 0, writer.stderr);
    assert.deepEqual([first.code, second.code].sort(), [0, 3]);
    assert.match((first.code === 3 ? first : second).stderr, /Membership not found/);
    assert.equal(cli(psql, `
      SELECT count(*) || ':' || max(snapshot->>'description') FILTER (WHERE kind='expense')
      FROM public.tb_personal_finance_history WHERE household_id='${household}';
    `), "2:Committed before exit");
    console.log("PASS concurrent writes and duplicate leave against isolated PostgreSQL");
  } finally {
    cli(["dropdb", "-U", "postgres", database]);
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
