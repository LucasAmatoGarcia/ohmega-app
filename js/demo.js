/* Dados de exemplo do modo demonstração (pessoas e conteúdo fictícios). */
window.Omega = window.Omega || {};
(function (O) {
  'use strict';
  O.sementeDemo = function () {
    const agora = Date.now();
    const h = (horas) => new Date(agora - horas * 3600e3).toISOString();
    const dia = (dias) => O.u.dataLocal(new Date(agora + dias * 864e5));
    const em = (dias, hora, min = 0) => { const d = new Date(agora + dias * 864e5); d.setHours(hora, min, 0, 0); return d.toISOString(); };
    // próxima quinta-feira às 19h
    const d0 = new Date(agora); const faltam = (4 - d0.getDay() + 7) % 7 || 7;

    const perfis = [
      { id: 'u-eu', nome: 'Você (demo)', area: 'Elétrica', papel: 'admin', aprovado: true, criado_em: h(2000) },
      { id: 'u-ana', nome: 'Ana Souza', area: 'Mecânica', papel: 'membro', aprovado: true, criado_em: h(1500) },
      { id: 'u-bruno', nome: 'Bruno Lima', area: 'Elétrica', papel: 'membro', aprovado: true, criado_em: h(1400) },
      { id: 'u-carla', nome: 'Carla Mendes', area: 'Gestão', papel: 'admin', aprovado: true, criado_em: h(1300) },
      { id: 'u-diego', nome: 'Diego Rocha', area: 'Marketing', papel: 'membro', aprovado: true, criado_em: h(900) },
      { id: 'u-gabi', nome: 'Gabriela Alves', area: 'Elétrica', papel: 'membro', aprovado: true, criado_em: h(700) },
      { id: 'u-eduarda', nome: 'Eduarda Pires', area: 'Elétrica', papel: 'membro', aprovado: false, criado_em: h(20) },
      { id: 'u-felipe', nome: 'Felipe Costa', area: 'Mecânica', papel: 'membro', aprovado: false, criado_em: h(5) },
    ];
    const canais = [
      { id: 1, nome: 'geral', descricao: 'Assuntos de toda a equipe', criado_em: h(2000) },
      { id: 2, nome: 'eletrica', descricao: 'Baterias, BMS, motor, inversor e chicote', criado_em: h(2000) },
      { id: 3, nome: 'mecanica', descricao: 'Chassi, suspensão, freios e carenagem', criado_em: h(2000) },
      { id: 4, nome: 'patrocinio', descricao: 'Empresas, editais e propostas', criado_em: h(2000) },
      { id: 5, nome: 'competicao', descricao: 'Regulamento, inscrições e viagem', criado_em: h(2000) },
    ];
    let id = 100;
    const m = (canal, autor, horas, texto, mencoes = []) => ({ id: ++id, canal_id: canal, autor_id: autor, texto, mencoes, criado_em: h(horas) });
    const mensagens = [
      m(1, 'u-carla', 30, 'Pessoal, a reunião semanal continua na quinta às 19h. Pauta no app, aba Reuniões.'),
      m(1, 'u-diego', 29, 'Postei o vídeo do protótipo no Instagram, já passou de 2 mil views.'),
      m(1, 'u-eu', 26, 'Ótimo! Vamos usar esses números no kit de patrocínio.'),
      m(2, 'u-gabi', 50, 'Terminei a planilha do pack: 96s, células LFP. Falta conferir a corrente de pico.'),
      m(2, 'u-eu', 48, 'Confere com o limite do inversor e manda aqui. Depois revisamos o BMS juntos.'),
      m(2, 'u-gabi', 3, '@Você (demo) conferi: a corrente de pico cabe no inversor com folga. Revisa a planilha quando puder?', ['u-eu']),
      m(3, 'u-ana', 20, 'Suspensão traseira soldada. Amanhã começo os furos da carenagem.'),
      m(4, 'u-carla', 10, 'Montei a lista de concessionárias de Cuiabá para visitar. Quem topa ir comigo sexta?'),
      m(4, 'u-diego', 9, 'Eu vou! Levo o banner e o folder.'),
      m(5, 'u-bruno', 70, 'Saiu o regulamento novo da competição; resumo os pontos de segurança elétrica até domingo.'),
    ];
    const leituras = [
      { canal_id: 1, membro_id: 'u-eu', lido_em: h(26) },
      { canal_id: 2, membro_id: 'u-eu', lido_em: h(48) },
      { canal_id: 3, membro_id: 'u-eu', lido_em: h(40) },
      { canal_id: 4, membro_id: 'u-eu', lido_em: h(12) },
      { canal_id: 5, membro_id: 'u-eu', lido_em: h(80) },
    ];
    const metas = [
      { id: 1, titulo: 'Protótipo rodando no campus', descricao: 'Primeira volta com o pack novo.', prazo: dia(120), criado_por: 'u-eu', criado_em: h(600) },
      { id: 2, titulo: 'Fechar 3 patrocinadores', descricao: 'Cotas de visibilidade e apoio técnico.', prazo: dia(75), criado_por: 'u-carla', criado_em: h(500) },
    ];
    let tid = 200;
    const t = (titulo, status, resp, prazoDias, area, meta, descricao = '') => ({
      id: ++tid, titulo, descricao, status, responsavel_id: resp, prazo: prazoDias == null ? null : dia(prazoDias),
      area, meta_id: meta, criado_por: 'u-eu', criado_em: h(300 - tid), atualizado_em: h(100),
    });
    const tarefas = [
      t('Dimensionar o pack de baterias', 'fazendo', 'u-gabi', 5, 'Elétrica', 1, 'Tensão, corrente de pico, massa e arrefecimento.'),
      t('Escolher BMS (comprar ou fazer)', 'a_fazer', 'u-eu', 12, 'Elétrica', 1),
      t('Testar células LFP recebidas', 'a_fazer', 'u-bruno', 2, 'Elétrica', 1),
      t('Soldar suspensão traseira', 'feito', 'u-ana', -3, 'Mecânica', 1),
      t('Desenhar carenagem', 'fazendo', 'u-ana', 20, 'Mecânica', 1),
      t('Kit de patrocínio (PDF + cotas)', 'fazendo', 'u-diego', 7, 'Marketing', 2),
      t('Visitar concessionárias de Cuiabá', 'a_fazer', 'u-carla', 10, 'Gestão', 2),
      t('Conferir registro do projeto na PROCEV', 'a_fazer', 'u-carla', -1, 'Gestão', null),
      t('Resumo do regulamento de segurança', 'feito', 'u-bruno', -5, 'Elétrica', null),
    ];
    const reunioes = [
      { id: 1, titulo: 'Reunião semanal', inicio: em(faltam, 19), duracao_min: 90, local: 'Sala do Depto. de Eng. Elétrica', link: '',
        pauta: '1. Status do pack\n2. Patrocínio: retorno das visitas\n3. Cronograma até março', ata: '', criado_por: 'u-carla', criado_em: h(50) },
      { id: 2, titulo: 'Revisão do projeto elétrico', inicio: em(faltam + 3, 15), duracao_min: 60, local: '', link: 'https://meet.google.com/demo-omega',
        pauta: 'Revisar esquemático do BMS e do chicote.', ata: '', criado_por: 'u-eu', criado_em: h(20) },
      { id: 3, titulo: 'Reunião semanal', inicio: em(faltam - 7, 19), duracao_min: 90, local: 'Sala do Depto. de Eng. Elétrica', link: '',
        pauta: '1. Suspensão\n2. Redes sociais', ata: 'Suspensão traseira concluída. Diego fecha o kit de patrocínio até a próxima semana.', criado_por: 'u-carla', criado_em: h(220) },
    ];
    const presencas = [
      { reuniao_id: 1, membro_id: 'u-ana', resposta: 'vou' }, { reuniao_id: 1, membro_id: 'u-bruno', resposta: 'vou' },
      { reuniao_id: 1, membro_id: 'u-carla', resposta: 'vou' }, { reuniao_id: 1, membro_id: 'u-diego', resposta: 'talvez' },
      { reuniao_id: 2, membro_id: 'u-gabi', resposta: 'vou' },
    ];
    // chamada da reunião passada (base do relatório de frequência)
    const chamada = ['u-eu', 'u-ana', 'u-bruno', 'u-carla', 'u-diego', 'u-gabi'].map((mid) => ({
      reuniao_id: 3, membro_id: mid, presente: mid !== 'u-diego', marcado_por: 'u-carla', marcado_em: h(160),
    }));
    const avisos = [
      { id: 1, titulo: 'Reunião geral na quinta, 19h — presença de todos', corpo: 'Vamos fechar o cronograma até março. Quem não puder ir, avise no #geral.', urgente: true, autor_id: 'u-carla', criado_em: h(6) },
      { id: 2, titulo: 'Doc de editais e parcerias disponível', corpo: 'Lista de editais, caminho do CNPJ e empresas para procurar. Leiam antes da reunião.', urgente: false, autor_id: 'u-eu', criado_em: h(30) },
      { id: 3, titulo: 'Uniforme novo', corpo: 'Tamanhos até sexta com o Diego.', urgente: false, autor_id: 'u-diego', criado_em: h(120) },
    ];
    const avisos_lidos = [{ aviso_id: 3, membro_id: 'u-eu', lido_em: h(100) }];
    return { __eu: 'u-eu', perfis, canais, mensagens, leituras, metas, tarefas, reunioes, presencas, chamada, avisos, avisos_lidos };
  };
})(window.Omega);
