// A migração da v1.4, aplicada sobre o banco da v1.3.1 (o que está no ar), precisa deixar o banco
// igual ao de uma instalação nova com o schema.sql atual: tabelas, colunas, regras, funções e permissões.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const ler = (c) => readFileSync(new URL(c, import.meta.url), 'utf8');
const SCHEMA_ATUAL = ler('../supabase/schema.sql');
const SCHEMA_131 = ler('./base/schema-1.3.1.sql');
const MIGRACAO = ler('../supabase/migracao-1.4.sql');

async function bancoVazio() {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb,
      encrypted_password text, updated_at timestamptz);
    create schema extensions;
    create function extensions.gen_salt(text, int) returns text language sql as $$ select '$2a$' || $2 || '$' $$;
    create function extensions.crypt(text, text) returns text language sql as $$ select $2 || md5($1) $$;
    create function extensions.gen_random_bytes(int) returns bytea language sql as $$ select decode(repeat('ab', $1), 'hex') $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role authenticated nologin;
    create role anon nologin;
    grant usage on schema auth to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
  `);
  return db;
}

const CONSULTAS = {
  colunas: `select table_name, column_name, data_type, udt_name, is_nullable, column_default
            from information_schema.columns where table_schema = 'public' order by 1, 2`,
  restricoes: `select conrelid::regclass::text t, conname, pg_get_constraintdef(oid) d
               from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`,
  indices: `select indexname, indexdef from pg_indexes where schemaname = 'public' order by 1`,
  regras: `select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`,
  rls: `select relname, relrowsecurity, relreplident from pg_class
        where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`,
  funcoes: `select proname, pg_get_function_identity_arguments(oid) args, prosecdef, provolatile, proconfig::text, md5(prosrc) corpo,
                   coalesce(proacl::text, '(padrão)') acl
            from pg_proc where pronamespace = 'public'::regnamespace order by 1, 2`,
  gatilhos: `select tgrelid::regclass::text t, tgname, pg_get_triggerdef(oid) d from pg_trigger where not tgisinternal order by 1, 2`,
  permissoes: `select table_name, grantee, privilege_type from information_schema.role_table_grants
               where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3`,
};

async function catalogo(db) {
  const r = {};
  for (const [k, sql] of Object.entries(CONSULTAS)) r[k] = (await db.query(sql)).rows;
  return r;
}

test('migração 1.4 sobre o banco da 1.3.1 = instalação nova com o schema atual', async () => {
  const antigo = await bancoVazio();
  await antigo.exec(SCHEMA_131);
  await antigo.exec(MIGRACAO);
  await antigo.exec(MIGRACAO); // rodar duas vezes não muda nada
  const novo = await bancoVazio();
  await novo.exec(SCHEMA_ATUAL);
  const [a, b] = [await catalogo(antigo), await catalogo(novo)];
  for (const k of Object.keys(CONSULTAS)) assert.deepEqual(a[k], b[k], `diferença em: ${k}`);
  assert.ok(a.colunas.some((c) => c.table_name === 'mensagens' && c.column_name === 'mencoes'));
  assert.ok(a.regras.some((p) => p.policyname === 'chamada_ver'));
});

test('migração preserva os dados que já existem', async () => {
  const db = await bancoVazio();
  await db.exec(SCHEMA_131);
  const u = '00000000-0000-4000-8000-000000000001';
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${u}', 'lucas@exemplo.com', '{"nome":"Lucas","area":"Elétrica"}');
    insert into public.mensagens (canal_id, texto, autor_id) values (1, 'mensagem antiga', '${u}');`);
  await db.exec(MIGRACAO);
  const m = (await db.query(`select texto, mencoes from public.mensagens`)).rows;
  assert.deepEqual(m, [{ texto: 'mensagem antiga', mencoes: [] }]);
  assert.equal((await db.query(`select papel from public.perfis where id = '${u}'`)).rows[0].papel, 'admin');
});
