// Quem recebe cada notificação e com que texto. Sem banco nem rede aqui: tudo entra por "dados" e "enviar",
// o que permite testar as regras isoladamente.
const MIN = 60e3;
export const JANELA_ITEM = 10 * MIN; // só notifica o que acabou de ser criado
export const LEMBRETE_DE = 45 * MIN; // lembrete de reunião: entre 45 e 75 min antes (o agendador roda a cada 10 min)
export const LEMBRETE_ATE = 75 * MIN;

const corta = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** @param {{ dados: any, enviar: Function, agora?: () => number, fuso?: string, hostValido?: (url: string) => boolean }} cfg */
export function criarNucleo({ dados, enviar, agora = () => Date.now(), fuso = 'America/Cuiaba', hostValido = () => true }) {
  const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' });
  const dia = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: fuso, weekday: 'short', day: '2-digit', month: '2-digit' });

  async function distribuir(ids, msg, opcoes = {}) {
    const total = { enviados: 0, falhas: 0, removidas: 0 };
    if (!ids.length) return total;
    const inscricoes = (await dados.inscricoes(ids)).filter((i) => hostValido(i.endpoint));
    const res = await Promise.allSettled(inscricoes.map((i) => enviar(i, msg, opcoes)));
    const expiradas = [];
    res.forEach((r, k) => {
      if (r.status === 'fulfilled' && r.value.ok) total.enviados++;
      else {
        total.falhas++;
        if (r.status === 'fulfilled' && r.value.expirada) expiradas.push(inscricoes[k].endpoint);
      }
    });
    if (expiradas.length) { await dados.removerInscricoes(expiradas); total.removidas = expiradas.length; }
    return total;
  }

  async function lembretes() {
    const t = agora();
    const reunioes = await dados.reunioesEntre(new Date(t + LEMBRETE_DE).toISOString(), new Date(t + LEMBRETE_ATE).toISOString());
    const total = { enviados: 0, falhas: 0, removidas: 0, reunioes: 0 };
    if (!reunioes.length) return { status: 200, ...total };
    const membros = await dados.aprovados();
    for (const r of reunioes) {
      if (!(await dados.marcarEnviado('lembrete', r.id))) continue;
      const naoVao = new Set((await dados.presencas(r.id)).filter((p) => p.resposta === 'nao_vou').map((p) => p.membro_id));
      const res = await distribuir(membros.filter((m) => !naoVao.has(m.id)).map((m) => m.id), {
        titulo: `Reunião às ${hora(r.inicio)} · ${corta(r.titulo, 70)}`,
        corpo: r.local ? `Local: ${corta(r.local, 90)}` : r.link ? 'Reunião online: o link está no app.' : 'Começa em cerca de 1 hora.',
        url: './#reunioes', tag: `lembrete-${r.id}`,
      }, { urgencia: 'high', ttl: 3600 });
      total.enviados += res.enviados; total.falhas += res.falhas; total.removidas += res.removidas; total.reunioes++;
    }
    return { status: 200, ...total };
  }

  /** pedido = { acao, id }; usuario = id de quem chamou (token válido); agendador = chamada do pg_cron. */
  async function processar(pedido, { usuario = null, agendador = false } = {}) {
    const acao = pedido && pedido.acao;
    if (acao === 'lembretes') return agendador ? lembretes() : { status: 403, erro: 'Só o agendador.' };
    if (!usuario) return { status: 401, erro: 'Entre no app.' };
    const eu = await dados.perfil(usuario);
    if (!eu || !eu.aprovado) return { status: 403, erro: 'Sem permissão.' };
    if (acao === 'chave') return { status: 200, chave: await dados.chavePublica() };
    if (acao === 'teste') {
      return { status: 200, ...(await distribuir([usuario], {
        titulo: 'Notificações ativadas', corpo: 'É assim que chegam os avisos, reuniões e mensagens da equipe.', url: './#equipe', tag: 'teste',
      }, { ttl: 600 })) };
    }
    const id = Number(pedido.id);
    if (!['aviso', 'reuniao', 'mensagem'].includes(acao) || !Number.isInteger(id) || id <= 0) return { status: 400, erro: 'Pedido inválido.' };
    const item = await dados.item(acao, id);
    if (!item) return { status: 404, erro: 'Não encontrado.' };
    const autor = acao === 'reuniao' ? item.criado_por : item.autor_id;
    if (autor !== usuario) return { status: 403, erro: 'Só quem criou pode notificar.' };
    if (agora() - new Date(item.criado_em).getTime() > JANELA_ITEM) return { status: 200, enviados: 0, motivo: 'antigo' };
    if (!(await dados.marcarEnviado(acao, id))) return { status: 200, enviados: 0, motivo: 'repetido' };
    const outros = (await dados.aprovados()).filter((m) => m.id !== usuario);
    const nome = corta(String(eu.nome).split(' ')[0], 30);

    if (acao === 'aviso') {
      return { status: 200, ...(await distribuir(outros.map((m) => m.id), {
        titulo: `${item.urgente ? 'URGENTE' : 'Aviso'} · ${corta(item.titulo, 80)}`,
        corpo: item.corpo ? corta(item.corpo, 160) : `Publicado por ${nome}.`,
        url: './#avisos', tag: `aviso-${id}`,
      }, { urgencia: item.urgente ? 'high' : 'normal', ttl: 3 * 86400 })) };
    }
    if (acao === 'reuniao') {
      return { status: 200, ...(await distribuir(outros.map((m) => m.id), {
        titulo: `Nova reunião · ${corta(item.titulo, 80)}`,
        corpo: `${dia(item.inicio)} às ${hora(item.inicio)}${item.local ? ' · ' + corta(item.local, 60) : ''}`,
        url: './#reunioes', tag: `reuniao-${id}`,
      }, { ttl: 2 * 86400 })) };
    }
    const canal = await dados.canal(item.canal_id);
    return { status: 200, ...(await distribuir(outros.filter((m) => m.notif_chat !== false).map((m) => m.id), {
      titulo: `#${canal ? canal.nome : 'chat'} · ${nome}`, corpo: corta(item.texto, 160),
      url: `./#chat/${item.canal_id}`, tag: `chat-${item.canal_id}`,
    }, { ttl: 6 * 3600, topico: `chat-${item.canal_id}` })) };
  }

  return { processar };
}
