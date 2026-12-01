// Função "push" do Supabase (Edge Function). As chaves são injetadas pelo próprio Supabase:
// SUPABASE_SECRET_KEYS (chaves novas, JSON por nome) e, nos projetos antigos, SUPABASE_SERVICE_ROLE_KEY.
import { criarHandler } from './handler.js';

function chaveServico(): string {
  try {
    const novas = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, unknown>;
    const escolhida = typeof novas.default === 'string' ? novas.default : Object.values(novas).find((v) => typeof v === 'string');
    if (typeof escolhida === 'string' && escolhida) return escolhida;
  } catch (_) { /* formato inesperado: tenta a chave antiga */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

Deno.serve(criarHandler({ url: Deno.env.get('SUPABASE_URL') ?? '', chave: chaveServico() }));
