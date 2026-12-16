import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";

// Database tests: runs every migration in supabase/migrations against an
// in-memory Postgres (PGlite), then checks Row Level Security as two
// different users. Run with: npm run test:db

const dir = new URL("../supabase/migrations/", import.meta.url);
const migration = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(new URL(f, dir), "utf8"))
  .join("\n");
const db = new PGlite();

// Minimal stand-ins for what Supabase provides.
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`);
await db.exec(migration);
await db.exec(`
  grant usage on schema public to anon, authenticated;
  grant all on all tables in schema public to anon, authenticated;
  grant all on all sequences in schema public to anon, authenticated;
`);

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
await db.exec(`insert into auth.users (id, email) values ('${A}', 'alice@example.com'), ('${B}', 'bob@example.com')`);

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  (" + extra + ")" : ""}`);
};
async function as(user, sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${user ? "authenticated" : "anon"};`);
  try { return { rows: (await db.query(sql)).rows }; }
  catch (e) { return { error: e.message }; }
  finally { await db.exec("reset role"); }
}

// Profiles created by trigger
const prof = await db.query("select id, display_name from public.profiles order by display_name");
check("sign-up trigger creates profiles", prof.rows.length === 2 && prof.rows[0].display_name === "alice");

// Projects
const pA = await as(A, `insert into projects (name) values ('Alice app') returning id, user_id`);
check("user can create a project (user_id defaults to self)", pA.rows?.[0]?.user_id === A, pA.error);
const projA = pA.rows[0].id;
check("other user cannot see it", (await as(B, `select * from projects`)).rows.length === 0);
check("anon cannot see it", (await as(null, `select * from projects`)).rows.length === 0);
const spoof = await as(B, `insert into projects (name, user_id) values ('x', '${A}')`);
check("cannot create a project owned by someone else", !!spoof.error, spoof.error);
const upd = await as(B, `update projects set name = 'hacked' where id = '${projA}' returning id`);
check("other user cannot update it", (upd.rows ?? []).length === 0);
const del = await as(B, `delete from projects where id = '${projA}' returning id`);
check("other user cannot delete it", (del.rows ?? []).length === 0);
const badName = await as(A, `insert into projects (name) values ('')`);
check("empty project name rejected", !!badName.error);

// Files
const fA = await as(A, `insert into project_files (project_id, path, content) values ('${projA}', 'src/app/page.tsx', 'hello') returning size_bytes`);
check("owner can add a file; size computed", fA.rows?.[0]?.size_bytes === 5, fA.error);
const fB = await as(B, `insert into project_files (project_id, path) values ('${projA}', 'evil.ts')`);
check("other user cannot add a file to someone else's project", !!fB.error);
for (const bad of ["../etc/passwd", "/abs.ts", "a//b.ts", "a\\\\b.ts", "dir/", "a/../b"]) {
  const r = await as(A, `insert into project_files (project_id, path) values ('${projA}', E'${bad}')`);
  check(`bad path rejected: ${bad}`, !!r.error);
}
const okPath = await as(A, `insert into project_files (project_id, path) values ('${projA}', 'a/..b/.env.example')`);
check("odd-but-safe path allowed", !okPath.error, okPath.error);
const dup = await as(A, `insert into project_files (project_id, path) values ('${projA}', 'src/app/page.tsx')`);
check("duplicate path rejected", !!dup.error);

// Conversations and messages
const cB = await as(B, `insert into conversations (project_id) values ('${projA}')`);
check("cannot attach a chat to someone else's project", !!cB.error);
const cA = await as(A, `insert into conversations (project_id, title) values ('${projA}', 'First') returning id, last_message_at`);
check("owner can create a chat in their project", !!cA.rows?.[0], cA.error);
const convA = cA.rows[0].id;
await new Promise((r) => setTimeout(r, 20));
const mA = await as(A, `insert into messages (conversation_id, role, content) values ('${convA}', 'user', 'hi') returning id`);
check("owner can add a message", !!mA.rows?.[0], mA.error);
const touched = await as(A, `select last_message_at > created_at as moved from conversations where id = '${convA}'`);
check("message insert updates last_message_at", touched.rows?.[0]?.moved === true, touched.error);
const mB = await as(B, `insert into messages (conversation_id, role, content) values ('${convA}', 'user', 'spam')`);
check("other user cannot post into someone else's chat", !!mB.error);
const badRole = await as(A, `insert into messages (conversation_id, role) values ('${convA}', 'admin')`);
check("unknown role rejected", !!badRole.error);
const badProv = await as(A, `insert into messages (conversation_id, role, provider_id) values ('${convA}', 'assistant', 'nope')`);
check("unknown provider rejected", !!badProv.error);
const goodProv = await as(A, `insert into messages (conversation_id, role, provider_id, model, status) values ('${convA}', 'assistant', 'groq', 'llama', 'interrupted')`);
check("assistant message with known provider accepted", !goodProv.error, goodProv.error);

// Catalogue
const cat = await as(B, `select id from model_providers order by default_priority`);
check("providers catalogue readable, built-ins in order, then custom", cat.rows?.map((r) => r.id).join() === "nvidia,groq,gemini,openrouter,custom");
const catW = await as(B, `insert into model_providers (id, name, default_priority) values ('evil', 'Evil', 0)`);
check("users cannot add providers", !!catW.error);

// Settings, usage, memory
const ps = await as(A, `insert into provider_settings (provider_id, priority) values ('gemini', 1) returning id`);
check("provider settings insert", !!ps.rows?.[0], ps.error);
check("provider settings private", (await as(B, `select * from provider_settings`)).rows.length === 0);
const us = await as(A, `insert into model_usage (conversation_id, provider_id, model, status, latency_ms) values ('${convA}', 'groq', 'llama', 'rate_limited', 120) returning id`);
check("usage insert", !!us.rows?.[0], us.error);
const usB = await as(B, `insert into model_usage (conversation_id, provider_id, model, status) values ('${convA}', 'groq', 'x', 'success')`);
check("cannot log usage against someone else's chat", !!usB.error);
const usUpd = await as(A, `update model_usage set status = 'success' returning id`);
check("usage history cannot be edited", (usUpd.rows ?? []).length === 0);
const mem = await as(A, `insert into project_memory (project_id, kind, content) values ('${projA}', 'decision', 'We use Tailwind for styling') returning id`);
check("memory insert", !!mem.rows?.[0], mem.error);
const memSearch = await as(A, `select id from project_memory where search @@ websearch_to_tsquery('english', 'tailwind styles')`);
check("memory keyword search finds it", memSearch.rows?.length === 1, memSearch.error);
const memB = await as(B, `insert into project_memory (project_id, kind, content) values ('${projA}', 'fact', 'x')`);
check("cannot write memory into someone else's project", !!memB.error);

// Profiles
const pu = await as(B, `update profiles set display_name = 'x' where id = '${A}' returning id`);
check("cannot edit another profile", (pu.rows ?? []).length === 0);
const own = await as(A, `update profiles set display_name = 'Alice' where id = '${A}' returning updated_at > created_at as bumped`);
check("can edit own profile; updated_at bumps", own.rows?.[0]?.bumped === true, own.error);

// Cascade
await as(A, `delete from projects where id = '${projA}'`);
const after = await db.query(`select (select count(*) from project_files)::int files, (select project_id from conversations where id = '${convA}') proj`);
check("deleting a project removes files, keeps chat detached", after.rows[0].files === 0 && after.rows[0].proj === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
