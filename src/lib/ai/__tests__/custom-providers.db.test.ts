import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Checks supabase/migrations/20261215100000_custom_providers.sql with every
 * migration applied to an in-memory Postgres (PGlite), acting as two users.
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

const add = (user: string, name: string) =>
  as<{ id: string }>(
    user,
    "insert into custom_providers (name, base_url, model_id) values ($1, 'https://api.example.com/v1', 'm1') returning id",
    [name],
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

describe("custom_providers", () => {
  it("adds the shared 'custom' catalogue row once", async () => {
    const r = await as<{ n: number }>(A, "select count(*)::int as n from model_providers where id = 'custom'");
    expect(r.rows[0].n).toBe(1);
  });
  it("lets a user add several custom APIs, owned by them", async () => {
    const one = await add(A, "First");
    const two = await add(A, "Second");
    expect(one.error).toBeNull();
    expect(two.error).toBeNull();
    expect((await as(A, "select count(*)::int as n from custom_providers")).rows[0]).toEqual({ n: 2 });
  });
  it("other users and anon cannot see, change or delete them", async () => {
    expect((await as(B, "select * from custom_providers")).rows).toHaveLength(0);
    expect((await as(null, "select * from custom_providers")).rows).toHaveLength(0);
    await as(B, "update custom_providers set name = 'hacked'");
    await as(B, "delete from custom_providers");
    expect((await as(A, "select name from custom_providers order by name")).rows).toEqual([{ name: "First" }, { name: "Second" }]);
  });
  it("cannot create one for someone else", async () => {
    const r = await as(A, "insert into custom_providers (user_id, name, base_url, model_id) values ($1, 'x', 'https://a.example.com', 'm')", [B]);
    expect(r.error).toMatch(/row-level security/i);
  });
  it("refuses non-https base URLs", async () => {
    const r = await as(A, "insert into custom_providers (name, base_url, model_id) values ('x', 'http://a.example.com', 'm')");
    expect(r.error).not.toBeNull();
  });
  it("keeps the key columns all-or-nothing", async () => {
    const half = await as(A, "insert into custom_providers (name, base_url, model_id, ciphertext) values ('x', 'https://a.example.com', 'm', 'c')");
    expect(half.error).toMatch(/custom_providers_key_all_or_none/);
    const full = await as(A, "insert into custom_providers (name, base_url, model_id, ciphertext, iv, auth_tag, key_hint) values ('y', 'https://a.example.com', 'm', 'c', 'i', 't', '1234')");
    expect(full.error).toBeNull();
  });
  it("rejects a priority outside 1..100 and an over-long key hint", async () => {
    expect((await as(A, "insert into custom_providers (name, base_url, model_id, priority) values ('p', 'https://a.example.com', 'm', 0)")).error).not.toBeNull();
    expect((await as(A, "insert into custom_providers (name, base_url, model_id, ciphertext, iv, auth_tag, key_hint) values ('k', 'https://a.example.com', 'm', 'c', 'i', 't', '12345')")).error).not.toBeNull();
  });
  it("usage rows can name a custom API, and removing it keeps the row", async () => {
    const api = await as<{ id: string }>(A, "select id from custom_providers where name = 'First'");
    const id = api.rows[0].id;
    const ins = await as(A, "insert into model_usage (provider_id, model, status, custom_provider_id) values ('custom', 'm1', 'success', $1)", [id]);
    expect(ins.error).toBeNull();
    await as(A, "delete from custom_providers where id = $1", [id]);
    const left = await as<{ custom_provider_id: string | null }>(A, "select custom_provider_id from model_usage where provider_id = 'custom'");
    expect(left.rows.every((r) => r.custom_provider_id === null)).toBe(true);
  });
});
