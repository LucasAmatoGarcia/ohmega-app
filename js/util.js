/* Utilidades gerais do app da OHMEGA UFMT. */
window.Omega = window.Omega || {};
(function (O) {
  'use strict';

  const MAPA = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => MAPA[c]);
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const pad = (n) => String(n).padStart(2, '0');
  const dataLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  function fmtHora(iso) {
    const d = new Date(iso);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fmtDia(iso) {
    const d = new Date(iso);
    const hoje = dataLocal();
    const ontem = dataLocal(new Date(Date.now() - 864e5));
    const k = dataLocal(d);
    if (k === hoje) return 'Hoje';
    if (k === ontem) return 'Ontem';
    return `${SEMANA[d.getDay()]}, ${pad(d.getDate())} ${MESES[d.getMonth()]}`;
  }
  // "2026-12-08" -> "08/12" (datas sem hora: não passam por fuso)
  function fmtPrazo(ymd) {
    if (!ymd) return '';
    const [a, m, d] = ymd.split('-');
    return `${d}/${m}${a !== String(new Date().getFullYear()) ? '/' + a.slice(2) : ''}`;
  }
  function quando(iso) {
    const seg = (Date.now() - new Date(iso).getTime()) / 1000;
    if (seg < 60) return 'agora';
    if (seg < 3600) return `${Math.floor(seg / 60)} min`;
    if (seg < 86400) return fmtHora(iso);
    return fmtDia(iso);
  }
  function linkify(txt) {
    return esc(txt).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
      .replace(/\n/g, '<br>');
  }
  function iniciais(nome) {
    const p = String(nome || '?').replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  O.u = { esc, $, $$, pad, dataLocal, fmtHora, fmtDia, fmtPrazo, quando, linkify, iniciais, debounce, MESES, SEMANA };
})(window.Omega);
