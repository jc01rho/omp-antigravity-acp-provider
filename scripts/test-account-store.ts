import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AccountStore, accountIdForEmail } from "../extension/account-store.ts";
import { inspectAccountEmail } from "../extension/runtime/acp/antigravity.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-account-store-"));
let clock = 1_000;
const store = new AccountStore(dir, { now: () => clock });

[["acct-a", "a@example.com"], ["acct-b", "b@example.com"]].forEach(([id, label]) => store.register(id, label));
assert.equal(store.list().length, 2);
assert.equal(store.homeOf("acct-a").endsWith(path.join("accounts", "acct-a")), true);
assert.equal(store.selectAccount(), "acct-a", "first selection is the oldest account");

store.markUsed("acct-a");
assert.equal(store.selectAccount(), "acct-b", "round-robin/LRU moves to the least recently used");

store.markQuotaExhausted("acct-b", 60_000);
assert.equal(store.isCoolingDown("acct-b"), true);
assert.equal(store.selectAccount(), "acct-a", "cooling account is skipped");
assert.equal(store.selectAccount(["acct-a"]), undefined, "no usable account when all are excluded or cooling");

clock += 61_000;
assert.equal(store.isCoolingDown("acct-b"), false, "cooldown expires");
store.clearQuotaExhaustion("acct-b");

const cfg = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8")) as { accounts?: unknown[]; permissions?: string };
assert.ok(Array.isArray(cfg.accounts) && cfg.accounts.length === 2, "registry persisted in config.json");

fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ permissions: "auto_edit" }));
const preserve = new AccountStore(dir, { now: () => clock });
preserve.register("acct-c");
const after = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8")) as { permissions?: string; accounts?: { id: string }[] };
assert.equal(after.permissions, "auto_edit", "existing config keys are preserved");
assert.deepEqual(after.accounts?.map(a => a.id), ["acct-c"]);

const b64url = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const email = "someone@example.com";
const token = JSON.stringify({ id_token: b64url({ alg: "RS256" }) + "." + b64url({ email }) + ".sig" });
assert.equal(inspectAccountEmail(dir), undefined);
const home = path.join(dir, "accounts", "acct-x", "antigravity-acp");
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(path.join(home, "acp_token.json"), token);
assert.equal(inspectAccountEmail(path.join(dir, "accounts", "acct-x")), email);
const reg = store.registerFromHome(path.join(dir, "accounts", "acct-x"));
assert.equal(reg?.id, accountIdForEmail(email));
assert.equal(reg?.label, email);

console.log("Account store selection, cooldown and registry persistence: PASS");

