import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Row Level Security for supabase/migrations/20261214100000_user_provider_keys.sql,
 * run against an in-memory Postgres (PGlite) with every migration applied.
 */

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
let db: PGlite;

async function as<T>(user: string | null, sql: string, params: unknown[] = []) {
  await db.exec(
    `reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${user ? "authenticated" : "anon"};`,
  );
  try {
    return { rows: (await db.query<T>(sql, params)).rows, error: null as string | null };
  } catch (e) {
    return { rows: [] as T[], error: (e as Error).message };
  } finally {
    await db.exec("reset role");
  }
}

const insert = (user: string, provider: string, owner?: string) =>
  as(
    user,
    `insert into user_provider_keys (${owner ? "user_id, " : ""}provider_id, ciphertext, iv, auth_tag, key_hint)
     values (${owner ? `'${owner}', ` : ""}$1, 'c', 'i', 't', '1234') returning user_id`,
    [provider],
  );

beforeAll(async () => {
  const dir = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
  const sql = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(`${dir}/${f}`, "utf8"))
    .join("\n");
  db = new PGlite();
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
  await db.exec(sql);
  await db.exec(`
    grant usage on schema public to anon, authenticated;
    grant all on all tables in schema public to anon, authenticated;
    insert into auth.users (id, email) values ('${A}', 'a@example.com'), ('${B}', 'b@example.com');
  `);
});

describe("user_provider_keys RLS", () => {
  it("a user can save a key, owned by them by default", async () => {
    const r = await insert(A, "groq");
    expect(r.error).toBeNull();
    expect((r.rows[0] as { user_id: string }).user_id).toBe(A);
  });
  it("only one key per user and provider", async () => {
    expect((await insert(A, "groq")).error).toMatch(/duplicate|unique/i);
  });
  it("a user cannot save a key as someone else", async () => {
    expect((await insert(A, "gemini", B)).error).toMatch(/row-level security/i);
  });
  it("other users and anon see nothing", async () => {
    expect((await as(B, "select * from user_provider_keys")).rows).toHaveLength(0);
    expect((await as(null, "select * from user_provider_keys")).rows).toHaveLength(0);
    expect((await as(A, "select * from user_provider_keys")).rows).toHaveLength(1);
  });
  it("other users cannot change or delete it", async () => {
    await as(B, "update user_provider_keys set key_hint = 'xxxx'");
    await as(B, "delete from user_provider_keys");
    const rows = (await as<{ key_hint: string }>(A, "select key_hint from user_provider_keys")).rows;
    expect(rows).toEqual([{ key_hint: "1234" }]);
  });
  it("rejects an unknown provider and a long hint", async () => {
    expect((await insert(A, "nope")).error).not.toBeNull();
    const r = await as(A, `insert into user_provider_keys (provider_id, ciphertext, iv, auth_tag, key_hint) values ('nvidia', 'c', 'i', 't', '12345')`);
    expect(r.error).not.toBeNull();
  });
  it("the owner can delete it", async () => {
    await as(A, "delete from user_provider_keys where provider_id = 'groq'");
    expect((await as(A, "select * from user_provider_keys")).rows).toHaveLength(0);
  });
});
