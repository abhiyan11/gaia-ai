import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Tests the rename_project_path() SQL function from
 * supabase/migrations/20261214200000_workspace_rename_path.sql against an
 * in-memory Postgres (PGlite) with every migration applied, acting as two
 * different signed-in users so Row Level Security is exercised too.
 */

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
let db: PGlite;
let project: string;

async function as<T>(user: string, sql: string, params: unknown[] = []) {
  await db.exec(
    `reset role; select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated;`,
  );
  try {
    return { rows: (await db.query<T>(sql, params)).rows, error: null as string | null };
  } catch (e) {
    return { rows: [] as T[], error: (e as Error).message };
  } finally {
    await db.exec("reset role");
  }
}

const paths = async () =>
  (await as<{ path: string }>(A, "select path from project_files order by path")).rows.map((r) => r.path);

async function seed(list: string[]) {
  await db.exec("reset role; delete from public.project_files");
  for (const path of list) {
    const r = await as(A, "insert into project_files (project_id, path) values ($1, $2)", [project, path]);
    if (r.error) throw new Error(r.error);
  }
}

const rename = (user: string, from: string, to: string) =>
  as<{ moved: number }>(user, "select public.rename_project_path($1, $2, $3) as moved", [project, from, to]);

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
    grant all on all sequences in schema public to anon, authenticated;
    insert into auth.users (id, email) values ('${A}', 'a@example.com'), ('${B}', 'b@example.com');
  `);
  const created = await as<{ id: string }>(A, "insert into projects (name) values ('p') returning id");
  project = created.rows[0].id;
}, 60_000);

describe("rename_project_path", () => {
  it("renames a single file", async () => {
    await seed(["a.ts", "b.ts"]);
    expect((await rename(A, "a.ts", "c.ts")).rows[0].moved).toBe(1);
    expect(await paths()).toEqual(["b.ts", "c.ts"]);
  });

  it("renames a whole folder but not look-alike siblings", async () => {
    await seed(["src/a.ts", "src/ui/b.ts", "srcx/c.ts"]);
    expect((await rename(A, "src", "lib")).rows[0].moved).toBe(2);
    expect(await paths()).toEqual(["lib/a.ts", "lib/ui/b.ts", "srcx/c.ts"]);
  });

  it("treats _ and % in names literally", async () => {
    await seed(["a_b/x.ts", "aXb/y.ts"]);
    await rename(A, "a_b", "z");
    expect(await paths()).toEqual(["aXb/y.ts", "z/x.ts"]);
  });

  it("refuses to overwrite an existing path and changes nothing", async () => {
    await seed(["a/x.ts", "b/x.ts"]);
    const r = await rename(A, "a", "b");
    expect(r.error).toMatch(/already exists/);
    expect(await paths()).toEqual(["a/x.ts", "b/x.ts"]);
  });

  it("refuses to move a folder inside itself", async () => {
    await seed(["a/x.ts"]);
    expect((await rename(A, "a", "a/old")).error).toMatch(/inside itself/);
  });

  it("rejects new paths that break the path rules", async () => {
    await seed(["a.ts"]);
    expect((await rename(A, "a.ts", "../a.ts")).error).toBeTruthy();
    expect(await paths()).toEqual(["a.ts"]);
  });

  it("cannot touch another user's files (Row Level Security)", async () => {
    await seed(["a.ts"]);
    expect((await rename(B, "a.ts", "hacked.ts")).rows[0]?.moved ?? 0).toBe(0);
    expect(await paths()).toEqual(["a.ts"]);
  });
});
