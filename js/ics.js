/* Gera arquivo .ics (calendário) para a reunião: o celular cria o lembrete sozinho. */
window.Omega = window.Omega || {};
(function (O) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const utc = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  const escapa = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

  // linhas com mais de 75 caracteres são "dobradas" (RFC 5545)
  function dobra(linha) {
    const partes = [];
    let resto = linha;
    while (resto.length > 74) { partes.push(resto.slice(0, 74)); resto = ' ' + resto.slice(74); }
    partes.push(resto);
    return partes.join('\r\n');
  }

  O.gerarICS = function (r, nomeEquipe) {
    const ini = new Date(r.inicio);
    const fim = new Date(ini.getTime() + (r.duracao_min || 60) * 60000);
    const desc = [r.pauta, r.link ? `Link: ${r.link}` : ''].filter(Boolean).join('\n\n');
    const linhas = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OHMEGA UFMT//App da equipe//PT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:reuniao-${r.id}@omega-ufmt`,
      `DTSTAMP:${utc(new Date())}`,
      `DTSTART:${utc(ini)}`,
      `DTEND:${utc(fim)}`,
      `SUMMARY:${escapa(`${r.titulo} — ${nomeEquipe}`)}`,
      r.local ? `LOCATION:${escapa(r.local)}` : '',
      desc ? `DESCRIPTION:${escapa(desc)}` : '',
      r.link ? `URL:${escapa(r.link)}` : '',
      'BEGIN:VALARM', 'TRIGGER:-PT60M', 'ACTION:DISPLAY', `DESCRIPTION:${escapa(r.titulo)}`, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ].filter(Boolean).map(dobra);
    return linhas.join('\r\n') + '\r\n';
  };

  O.baixarICS = function (r, nomeEquipe) {
    const blob = new Blob([O.gerarICS(r, nomeEquipe)], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `reuniao-${r.id}.ics`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };
})(window.Omega);
