/* util.js — funções partilhadas (interface, importação e testes): parser numérico pt-PT,
   verificação de descontos do talão e saneamento do estado guardado/importado.
   Sem rede e sem acesso ao DOM: corre no navegador e em Node (node --test). */
(function (root) {
  'use strict';
  const R = (typeof module !== 'undefined' && module.exports) ? require('./rules.js') : root.REGRAS;
  const pad = (n) => String(n).padStart(2, '0');

  // ---------- Parser numérico pt-PT ----------
  // Aceita: "1234", "1234,56", "1.234,56", "1.234.567,89", com sinal opcional e espaços nas pontas.
  // Rejeita: "12.34" (ponto decimal ambíguo), "1.23,4", letras, vírgulas repetidas, etc.
  // Devolve { ok, vazio, valor } — nunca NaN nem 0 silencioso.
  const RE_NUM_PT = /^[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;
  function parseNumeroPT(v) {
    if (typeof v === 'number') return isFinite(v) ? { ok: true, vazio: false, valor: v } : { ok: false, vazio: false, valor: null };
    const s = String(v == null ? '' : v).trim().replace(/[\u00a0\u202f ]/g, '');
    if (!s) return { ok: true, vazio: true, valor: null };
    if (!RE_NUM_PT.test(s)) return { ok: false, vazio: false, valor: null };
    const n = Number(s.replace(/\./g, '').replace(',', '.'));
    return isFinite(n) ? { ok: true, vazio: false, valor: n } : { ok: false, vazio: false, valor: null };
  }
  // Formata como no talão: 3.168,77 (ponto nos milhares, vírgula decimal). Determinístico, sem depender do ICU.
  function fmtNumeroPT(v, dec) {
    if (v == null || !isFinite(Number(v))) return '—';
    const d = dec == null ? 2 : dec;
    const neg = Number(v) < 0, abs = Math.abs(Number(v));
    const fixo = abs.toFixed(d), partes = fixo.split('.');
    const inteiro = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-' : '') + inteiro + (d > 0 ? ',' + (partes[1] || '').padEnd(d, '0') : '');
  }
  const fmtEUR = (v) => (v == null || !isFinite(Number(v))) ? '—' : fmtNumeroPT(v, 2) + ' €';
  // Valor para mostrar num campo de edição (sem milhares, vírgula decimal, sem zeros à toa)
  function fmtCampo(v) {
    if (v === '' || v == null || !isFinite(Number(v))) return '';
    return String(Number(v)).replace('.', ',');
  }

  // ---------- Verificação de uma linha de desconto do talão ----------
  // Compara desconto ÷ incidência com a percentagem impressa. Marca "rever" se a percentagem real
  // diferir mais de 0,1 pontos percentuais OU o desconto diferir mais de 1 € do esperado.
  function verificarDesconto(linha) {
    const l = linha || {};
    const inc = l.incidencia === '' || l.incidencia == null ? null : Number(l.incidencia);
    const pct = l.pct === '' || l.pct == null ? null : Number(l.pct);
    const desc = l.desconto === '' || l.desconto == null ? null : Number(l.desconto);
    const tem = [inc, pct, desc].filter((x) => x != null && isFinite(x)).length;
    if (!tem) return { estado: 'vazio' };
    if (inc == null || pct == null || desc == null || !isFinite(inc) || !isFinite(pct) || !isFinite(desc) || inc <= 0) {
      return { estado: 'incompleto' };
    }
    const pctReal = desc / inc * 100;
    const esperado = Math.round(inc * pct) / 100; // incidência × pct/100, ao cêntimo
    const diferenca = Math.round((desc - esperado) * 100) / 100;
    const difPp = pctReal - pct;
    const rever = Math.abs(difPp) > 0.1 || Math.abs(diferenca) > 1;
    return { estado: rever ? 'rever' : 'certo', pctReal, esperado, diferenca, difPp };
  }

  // Duração de um turno em minutos; fim <= início termina no dia seguinte (início = fim → 24 h).
  function duracaoTurnoMin(inicio, fim) {
    const hm = (s) => { const p = String(s || '').split(':').map(Number); return p.length === 2 && p.every(isFinite) ? p[0] * 60 + p[1] : null; };
    const i = hm(inicio), f = hm(fim);
    if (i == null || f == null) return null;
    return f > i ? f - i : f - i + 24 * 60;
  }

  // ---------- Estado ----------
  // Perfil novo: campos por confirmar ficam vazios (''), nunca pré-preenchidos com valores de outra pessoa.
  // "confirmado" regista o que a pessoa já escolheu/escreveu; estados antigos com configurado=true
  // são migrados como totalmente confirmados (não se parte o estado existente).
  const CONFIRMAVEIS = ['tabela', 'categoria', 'escalao', 'irs', 'ss', 'adse', 'sindicato', 'subsidio', 'turnos'];
  function estadoPadrao(agora) {
    const h = agora || new Date();
    return {
      versao: 2,
      perfil: {
        tabela: '', categoria: '', escalao: '', valorHoraManual: '',
        irsTabela: '', irsDependentes: '', ssPct: '', adse: false, adsePct: '', sindicato: false, sindicatoPct: '',
        subsidioDia: '', municipal: { data: '', nome: '' }, diaPagamento: '', diaFecho: '',
        regime40: false, base30: 'rbmrc',
        turnos: R.TURNOS_PADRAO.map((t) => ({ ...t })), configurado: false,
        confirmado: {}
      },
      meses: {}, talao: {}, talaoLinhas: {}, descontos: {},
      meta: { ultimoBackupEm: '', adiarBackupAte: '', guiaPwaVisto: false },
      atual: { ano: h.getFullYear(), mes: h.getMonth() + 1 }
    };
  }
  const RE_COD = /^[A-Za-z0-9À-ÿ+._-]{1,10}$/, RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/,
    RE_MES = /^20\d\d-(0[1-9]|1[0-2])$/, RE_DIA = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const proprio = (o, k) => o != null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const numEntre = (v, a, b, def) => {
    if (typeof v === 'number') return isFinite(v) && v >= a && v <= b ? v : def;
    const p = parseNumeroPT(v);
    return p.ok && !p.vazio && p.valor >= a && p.valor <= b ? p.valor : def;
  };
  const txt = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);
  const objetos = (o, max) => (o && typeof o === 'object' && !Array.isArray(o)) ? Object.keys(o).slice(0, max) : [];
  function limparSlot(x) {
    if (!x || typeof x !== 'object' || !RE_COD.test(x.codigo || '')) return undefined;
    return { codigo: x.codigo, extra: x.extra === true };
  }
  const TIPOS_DESCONTO = ['irs-dependente', 'irs-suplementar', 'ss', 'adse', 'sindicato', 'outro'];
  function limparDesconto(l) {
    if (!l || typeof l !== 'object') return null;
    const campo = (v, max) => { const n = numEntre(v, 0, max, null); return n == null ? '' : n; };
    const o = {
      tipo: TIPOS_DESCONTO.includes(l.tipo) ? l.tipo : 'outro',
      descricao: txt(l.descricao, 80),
      periodo: /^\d{2}\/(0[1-9]|1[0-2])$/.test(l.periodo || '') ? l.periodo : '', // AA/MM, como impresso no talão
      incidencia: campo(l.incidencia, 1000000),
      pct: campo(l.pct, 100),
      desconto: campo(l.desconto, 1000000),
      origem: l.origem === 'pdf' ? 'pdf' : 'manual'
    };
    if (o.incidencia === '' && o.pct === '' && o.desconto === '' && !o.descricao) return null;
    return o;
  }
  // Reconstrói o estado campo a campo: tipos, limites e listas fechadas. Nada é copiado às cegas,
  // para que um ficheiro de cópia manipulado não consiga injetar HTML nem contaminar protótipos.
  function limparEstado(s, agora) {
    const p = estadoPadrao(agora), e = p.perfil, i = (s && typeof s === 'object' && !Array.isArray(s)) ? s : {},
      q = (i.perfil && typeof i.perfil === 'object') ? i.perfil : {};
    const configurado = q.configurado === true;
    if (proprio(R.TABELAS, q.tabela)) e.tabela = q.tabela;
    const cats = e.tabela ? R.TABELAS[e.tabela].categorias : null;
    if (cats && proprio(cats, q.categoria)) e.categoria = q.categoria;
    if (e.categoria) {
      const esc_ = numEntre(q.escalao, 1, 20, null);
      if (esc_ != null && proprio(cats[e.categoria].escaloes, String(Math.round(esc_)))) e.escalao = Math.round(esc_);
    }
    const vhm = numEntre(q.valorHoraManual, 0.01, 500, null); e.valorHoraManual = vhm == null ? '' : vhm;
    if (proprio(R.IRS_TABELAS, q.irsTabela)) e.irsTabela = q.irsTabela;
    const dep = numEntre(q.irsDependentes, 0, 15, null); e.irsDependentes = dep == null ? '' : Math.round(dep);
    const ss = numEntre(q.ssPct, 0, 30, null); e.ssPct = ss == null ? '' : ss;
    const adseP = numEntre(q.adsePct, 0, 10, null); e.adsePct = adseP == null ? '' : adseP;
    const sindP = numEntre(q.sindicatoPct, 0, 5, null); e.sindicatoPct = sindP == null ? '' : sindP;
    const sub = numEntre(q.subsidioDia, 0, 50, null); e.subsidioDia = sub == null ? '' : sub;
    ['adse', 'sindicato', 'regime40'].forEach((k) => { if (typeof q[k] === 'boolean') e[k] = q[k]; });
    e.configurado = configurado;
    e.base30 = q.base30 === 'rb' ? 'rb' : 'rbmrc';
    const m = (q.municipal && typeof q.municipal === 'object') ? q.municipal : {};
    e.municipal = { data: dataMunicipalValida(m.data) ? m.data : '', nome: txt(m.nome, 40) };
    ['diaPagamento', 'diaFecho'].forEach((k) => { const n = numEntre(q[k], 1, 28, null); e[k] = n == null ? '' : Math.round(n); });
    if (Array.isArray(q.turnos)) {
      const vistos = new Set();
      e.turnos = q.turnos.slice(0, 40).filter((t) => t && typeof t === 'object').map((t) => {
        const o = { codigo: RE_COD.test(t.codigo || '') ? t.codigo : '', inicio: RE_HORA.test(t.inicio || '') ? t.inicio : '', fim: RE_HORA.test(t.fim || '') ? t.fim : '' };
        if (t.exemplo === true) o.exemplo = true; return o;
      }).filter((t) => { // códigos duplicados: fica o primeiro, como na interface
        if (!t.codigo) return true;
        if (vistos.has(t.codigo)) return false;
        vistos.add(t.codigo); return true;
      });
    }
    const conf = (q.confirmado && typeof q.confirmado === 'object') ? q.confirmado : {};
    e.confirmado = {};
    CONFIRMAVEIS.forEach((k) => { e.confirmado[k] = configurado || conf[k] === true; });
    objetos(i.meses, 240).filter((k) => RE_MES.test(k)).forEach((k) => {
      const mi = (i.meses[k] && typeof i.meses[k] === 'object') ? i.meses[k] : {}, dias = {};
      objetos(mi.dias, 31).filter((d) => RE_DIA.test(d) && d.startsWith(k) && diaReal(d)).forEach((d) => {
        const r = (mi.dias[d] && typeof mi.dias[d] === 'object') ? mi.dias[d] : {}, o = {};
        let t1 = limparSlot(r.t1), t2 = limparSlot(r.t2);
        if (!t1 && !t2) { // formato antigo
          const l = [r.normal && { codigo: r.normal, extra: false }, r.normal2 && { codigo: r.normal2, extra: false }, r.extra && { codigo: r.extra, extra: true }].map(limparSlot).filter(Boolean);
          t1 = l[0]; t2 = l[2] || l[1];
        }
        if (t1) o.t1 = t1; if (t2) o.t2 = t2; if (r.dds === true) o.dds = true;
        if (o.t1 || o.t2) dias[d] = o;
      });
      p.meses[k] = { dias };
      const out = numEntre(mi.outros, -100000, 100000, 0); // negativos = correções/ajustes, permitidos
      if (out) p.meses[k].outros = out;
    });
    objetos(i.talao, 240).filter((k) => RE_MES.test(k)).forEach((k) => {
      const t = {}; objetos(i.talao[k], 60).filter((id) => id.length <= 80).forEach((id) => {
        const v = (i.talao[k][id] && typeof i.talao[k][id] === 'object') ? i.talao[k][id] : {}, o = {};
        ['horas', 'valor'].forEach((c) => { const n = numEntre(v[c], 0, 100000, null); if (n != null) o[c] = n; });
        t[id] = o;
      }); p.talao[k] = t;
    });
    objetos(i.talaoLinhas, 240).filter((k) => RE_MES.test(k) && Array.isArray(i.talaoLinhas[k])).forEach((k) => {
      p.talaoLinhas[k] = i.talaoLinhas[k].slice(0, 60).filter((l) => l && typeof l === 'object').map((l) => ({
        codigo: txt(l.codigo, 80), tipo: l.tipo === 'extra' ? 'extra' : 'acresc', horas: numEntre(l.horas, 0, 1000, 0), valor: numEntre(l.valor, 0, 100000, 0) }));
    });
    objetos(i.descontos, 240).filter((k) => RE_MES.test(k) && Array.isArray(i.descontos[k])).forEach((k) => {
      p.descontos[k] = i.descontos[k].slice(0, 60).map(limparDesconto).filter(Boolean);
    });
    const meta = (i.meta && typeof i.meta === 'object') ? i.meta : {};
    p.meta = {
      ultimoBackupEm: /^\d{4}-\d{2}-\d{2}/.test(meta.ultimoBackupEm || '') ? txt(meta.ultimoBackupEm, 30) : '',
      adiarBackupAte: /^\d{4}-\d{2}-\d{2}$/.test(meta.adiarBackupAte || '') ? meta.adiarBackupAte : '',
      guiaPwaVisto: meta.guiaPwaVisto === true
    };
    const a = (i.atual && typeof i.atual === 'object') ? i.atual : {};
    p.atual = { ano: Math.round(numEntre(a.ano, 2020, 2099, p.atual.ano)), mes: Math.round(numEntre(a.mes, 1, 12, p.atual.mes)) };
    return p;
  }
  function diaReal(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(a, m - 1, d));
    return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  // "MM-DD" com dia possível nesse mês (29-02 aceite: só cai em anos bissextos)
  function dataMunicipalValida(s) {
    const m = /^(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return false;
    const mes = Number(m[1]), dia = Number(m[2]);
    if (mes < 1 || mes > 12 || dia < 1) return false;
    return dia <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];
  }
  // Resumo de uma cópia/estado para a revisão de importação
  function resumoEstado(s) {
    const e = limparEstado(s);
    const meses = Object.keys(e.meses).filter((k) => Object.keys(e.meses[k].dias).length);
    const dias = meses.reduce((n, k) => n + Object.keys(e.meses[k].dias).length, 0);
    return {
      meses: meses.length, dias,
      taloes: Object.keys(e.talaoLinhas).length,
      descontos: Object.values(e.descontos).reduce((n, l) => n + l.length, 0),
      perfil: e.perfil.categoria ? e.perfil.categoria + (e.perfil.escalao ? ', escalão ' + e.perfil.escalao : '') : '(perfil por preencher)',
      configurado: e.perfil.configurado
    };
  }

  const api = { parseNumeroPT, fmtNumeroPT, fmtEUR, fmtCampo, verificarDesconto, duracaoTurnoMin,
    estadoPadrao, limparEstado, limparDesconto, resumoEstado, dataMunicipalValida, diaReal,
    CONFIRMAVEIS, TIPOS_DESCONTO, RE_COD, RE_HORA, RE_MES, pad };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TALAO_UTIL = api;
})(typeof window !== 'undefined' ? window : globalThis);
