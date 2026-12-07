import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mantenerActivo } from '../src/mantener.ts';

test('mantenerActivo hace una sola consulta mínima con la clave pública', async () => {
  const llamadas: { url: string; init?: RequestInit }[] = [];
  const falso = (async (url: string, init?: RequestInit) => {
    llamadas.push({ url, init });
    return new Response('[]', { status: 200 });
  }) as typeof fetch;
  assert.equal(await mantenerActivo('https://x.supabase.co', 'anon', falso), 200);
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].url, 'https://x.supabase.co/rest/v1/medicamento?select=id&limit=1');
  assert.equal((llamadas[0].init?.headers as Record<string, string>).apikey, 'anon');
  assert.equal(llamadas[0].init?.method ?? 'GET', 'GET');
});

test('mantenerActivo avisa si Supabase no responde bien (queda en los registros del Worker)', async () => {
  const falso = (async () => new Response('', { status: 503 })) as typeof fetch;
  await assert.rejects(mantenerActivo('https://x.supabase.co', 'anon', falso), /503/);
});
