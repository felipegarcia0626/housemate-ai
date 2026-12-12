"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash, X509Certificate } = require("node:crypto");
const fs = require("node:fs/promises");
const net = require("node:net");
const path = require("node:path");
const tls = require("node:tls");
const { Client } = require("pg");
const { workerRoot, withCluster } = require("./personal-continuity.cjs");

const caFile = "C:/Users/user/Downloads/prod-ca-2021 (1).crt";
const caHash = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7";

function strictTls(ca) {
  return {
    ca,
    rejectUnauthorized: true,
    checkServerIdentity(host, cert) {
      const error = tls.checkServerIdentity(host, cert);
      if (error) return error;
      if (!/(^|, )DNS:/.test(cert.subjectaltname ?? "")) {
        return Object.assign(new Error("A DNS SAN is required"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
      }
    }
  };
}

async function fixtures(dir) {
  const openssl = "C:/Program Files (x86)/OpenSSL-Win32/bin/openssl.exe";
  const run = (...args) => execFileSync(openssl, args, { cwd: dir, stdio: "pipe", timeout: 20000 });
  await fs.writeFile(path.join(dir, "req.cnf"), "[req]\ndistinguished_name=dn\n[dn]\n");
  await fs.writeFile(path.join(dir, "ext.cnf"),
    "[ca_ext]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n" +
    "[good]\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost\n" +
    "[wrong]\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:other.invalid\n" +
    "[sans_missing]\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n");
  for (const root of ["trusted", "untrusted"]) {
    run("req", "-config", "req.cnf", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "7", "-sha256",
      "-subj", "/CN=" + root + "-test-root", "-addext", "basicConstraints=critical,CA:TRUE",
      "-addext", "keyUsage=critical,keyCertSign,cRLSign", "-keyout", root + ".key", "-out", root + ".crt");
  }
  function request(name, cn) {
    run("req", "-config", "req.cnf", "-new", "-newkey", "rsa:2048", "-nodes",
      "-subj", "/CN=" + cn, "-keyout", name + ".key", "-out", name + ".csr");
  }
  function sign(name, signer, ext, serial) {
    run("x509", "-req", "-in", name + ".csr", "-CA", signer + ".crt", "-CAkey", signer + ".key",
      "-set_serial", String(serial), "-days", "5", "-sha256", "-extfile", "ext.cnf", "-extensions", ext, "-out", name + ".crt");
  }
  request("intermediate", "test-intermediate");
  sign("intermediate", "trusted", "ca_ext", 11);
  for (const [index, [name, signer, ext]] of [
    ["leaf", "intermediate", "good"], ["foreign", "untrusted", "good"],
    ["wrong", "trusted", "wrong"], ["no-san", "trusted", "sans_missing"]
  ].entries()) {
    request(name, "localhost");
    sign(name, signer, ext, index + 20);
  }
  request("expired", "localhost");
  await fs.writeFile(path.join(dir, "index.txt"), "");
  await fs.writeFile(path.join(dir, "serial"), "A0\n");
  await fs.writeFile(path.join(dir, "ca.cnf"),
    "[ca]\ndefault_ca=test_ca\n[test_ca]\ndatabase=index.txt\nserial=serial\nnew_certs_dir=.\n" +
    "certificate=trusted.crt\nprivate_key=trusted.key\ndefault_md=sha256\npolicy=policy\n[policy]\ncommonName=supplied\n");
  run("ca", "-config", "ca.cnf", "-batch", "-notext", "-startdate", "20000101000000Z", "-enddate", "20010101000000Z",
    "-extfile", "ext.cnf", "-extensions", "good", "-in", "expired.csr", "-out", "expired.crt");
  return (name) => fs.readFile(path.join(dir, name), "utf8");
}

function loopbackStream() {
  const socket = new net.Socket();
  const connect = socket.connect.bind(socket);
  socket.connect = (port, host) => {
    assert.equal(host, "localhost");
    return connect({ port, host: "127.0.0.1", family: 4 });
  };
  return socket;
}

async function probe(files, trust, name, chain, expectedError) {
  const context = tls.createSecureContext({ key: await files(name + ".key"), cert: chain });
  const sockets = new Set();
  const sni = [];
  const server = net.createServer((raw) => {
    sockets.add(raw);
    raw.on("error", () => {});
    raw.once("data", (request) => {
      if (!request.equals(Buffer.from("0000000804d2162f", "hex"))) return raw.destroy();
      raw.write("S");
      const secured = new tls.TLSSocket(raw, {
        isServer: true, secureContext: context,
        SNICallback(host, callback) { sni.push(host); callback(null, context); }
      });
      secured.on("error", () => {});
      // Minimal PostgreSQL AuthenticationOk and ReadyForQuery after TLS startup.
      secured.once("data", () => secured.write(Buffer.from("5200000008000000005a0000000549", "hex")));
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const client = new Client({
    host: "localhost", port: server.address().port, database: "synthetic", user: "synthetic", password: "synthetic",
    sslnegotiation: "postgres", ssl: strictTls(trust), stream: loopbackStream, connectionTimeoutMillis: 4000
  });
  client.on("error", () => {});
  try {
    if (expectedError) await assert.rejects(() => client.connect(), (error) => expectedError.includes(error.code));
    else {
      await client.connect();
      assert(client.connection.stream.encrypted && client.connection.stream.authorized);
      assert.equal(client.connection.stream.remoteAddress, "127.0.0.1");
    }
    assert.deepEqual(sni, ["localhost"]);
    console.log("PASS TLS", name, expectedError ? expectedError.join("/") : "authorized localhost");
  } finally {
    for (const socket of sockets) socket.destroy();
    await client.end();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function transaction(using, connect) {
  const client = await connect("postgres");
  client.on("error", () => {});
  const inspect = async () => (await client.query(`
    SELECT pg_backend_pid() AS pid, current_setting('transaction_read_only') AS mode,
           current_setting('transaction_isolation') AS isolation, transaction_timestamp()::text AS started
  `)).rows[0];
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const first = await inspect();
    assert.equal(first.mode, "on");
    assert.equal(first.isolation, "repeatable read");
    await client.query("SELECT 1");
    assert.deepEqual(await inspect(), first);
    await assert.rejects(() => client.query("SELECT 1/0"), { code: "22012" });
    await assert.rejects(inspect, { code: "25P02" });
    await client.query("ROLLBACK");
  } finally {
    await client.end();
  }
  await assert.rejects(inspect, /closed|queryable/i);
  const disconnected = await connect("postgres");
  disconnected.on("error", () => {});
  try {
    await disconnected.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [backend] } = await disconnected.query("SELECT pg_backend_pid() AS pid");
    await using("postgres", async (admin) => {
      const { rows: [result] } = await admin.query("SELECT pg_terminate_backend($1) AS terminated", [backend.pid]);
      assert.equal(result.terminated, true);
    });
    await assert.rejects(() => disconnected.query("SELECT 1"), /terminat|closed|queryable/i);
  } finally {
    await disconnected.end();
  }
  console.log("PASS LOCAL_TRANSACTION stable backend, read only, rollback, close and disconnect rejection");
}

async function main() {
  const root = await workerRoot();
  const bytes = await fs.readFile(caFile);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), caHash);
  assert(/^\s*-----BEGIN CERTIFICATE-----[\sA-Za-z0-9+/=]+-----END CERTIFICATE-----\s*$/.test(bytes.toString("ascii")));
  const ca = new X509Certificate(bytes);
  assert(ca.ca && Date.parse(ca.validFrom) <= Date.now() && Date.now() < Date.parse(ca.validTo));
  assert(ca.verify(ca.publicKey));
  const dir = await fs.mkdtemp(path.join(root, "strict-tls-"));
  const files = await fixtures(dir);
  // The supplied CA is loaded, while only synthetic keys can sign local leaves.
  const trust = [bytes, await files("trusted.crt")];
  const leaf = await files("leaf.crt");
  const intermediate = await files("intermediate.crt");
  await probe(files, trust, "leaf", leaf + intermediate);
  await probe(files, trust, "foreign", await files("foreign.crt"), ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY"]);
  await probe(files, trust, "wrong", await files("wrong.crt"), ["ERR_TLS_CERT_ALTNAME_INVALID"]);
  await probe(files, trust, "expired", await files("expired.crt"), ["CERT_HAS_EXPIRED"]);
  await probe(files, trust, "no-san", await files("no-san.crt"), ["ERR_TLS_CERT_ALTNAME_INVALID"]);
  await probe(files, trust, "leaf", leaf, ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY"]);
  await withCluster(transaction);
  console.log("STRICT_TLS_HARNESS_COMPLETE");
}

module.exports = { strictTls, caFile, caHash };

if (require.main === module) {
  main().catch((error) => { console.error(error.stack); process.exitCode = 1; });
}
