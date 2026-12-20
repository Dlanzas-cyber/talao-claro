/* app.js — interface do Talão Claro. Sem rede: os dados ficam em localStorage neste dispositivo. */
(function () {
  'use strict';
  const R = window.REGRAS, M = window.MOTOR;
  const CHAVE = 'talaoClaro.v1';
  const pad = (n) => String(n).padStart(2, '0');
  const eur = (v) => (v == null || isNaN(v)) ? '—' : Number(v).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' });
  const num = (v, d = 2) => Number(v).toLocaleString('pt-PT', { minimumFractionDigits: 0, maximumFractionDigits: d });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, el = document) => el.querySelector(sel);

  // ---------- Estado ----------
  function estadoPadrao() {
    const h = new Date();
    return {
      perfil: {
        tabela: 'AE', categoria: 'Enfermeiro Especialista', escalao: 5, valorHoraManual: '',
        irsTabela: 'I', irsDependentes: 0, ssPct: 11, adse: true, adsePct: 3.5, sindicato: false, sindicatoPct: 1,
        subsidioDia: 6.15, municipal: { data: '', nome: '' }, diaPagamento: '', diaFecho: '',
        turnos: R.TURNOS_PADRAO.map((t) => ({ ...t })), configurado: false
      },
      meses: {}, talao: {}, talaoLinhas: {}, atual: { ano: h.getFullYear(), mes: h.getMonth() + 1 }
    };
  }
  // ---------- Validação do estado (localStorage e cópias importadas) ----------
  // Tudo o que entra é reconstruído campo a campo: tipos, limites e listas fechadas. Nada é copiado às cegas,
  // para que um ficheiro de cópia manipulado não consiga injetar HTML nem estragar a app.
  const RE_COD = /^[A-Za-z0-9À-ÿ+._-]{1,10}$/, RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/, RE_MES = /^20\d\d-(0[1-9]|1[0-2])$/, RE_DIA = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const proprio = (o, k) => o != null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const numEntre = (v, a, b, def) => { const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) && n >= a && n <= b ? n : def; };
  const txt = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);
  const objetos = (o, max) => (o && typeof o === 'object' && !Array.isArray(o)) ? Object.keys(o).slice(0, max) : [];
  function limparSlot(x) {
    if (!x || typeof x !== 'object' || !RE_COD.test(x.codigo || '')) return undefined;
    return { codigo: x.codigo, extra: x.extra === true };
  }
  function limparEstado(s) {
    const p = estadoPadrao(), e = p.perfil, i = (s && typeof s === 'object') ? s : {}, q = (i.perfil && typeof i.perfil === 'object') ? i.perfil : {};
    if (proprio(R.TABELAS, q.tabela)) e.tabela = q.tabela;
    const cats = R.TABELAS[e.tabela].categorias;
    if (proprio(cats, q.categoria)) e.categoria = q.categoria; else if (!proprio(cats, e.categoria)) e.categoria = Object.keys(cats)[0];
    const esc_ = numEntre(q.escalao, 1, 20, e.escalao); if (proprio(cats[e.categoria].escaloes, String(esc_))) e.escalao = esc_;
    const vhm = numEntre(q.valorHoraManual, 0.01, 500, null); e.valorHoraManual = vhm == null ? '' : String(vhm);
    if (proprio(R.IRS_TABELAS, q.irsTabela)) e.irsTabela = q.irsTabela;
    e.irsDependentes = Math.round(numEntre(q.irsDependentes, 0, 15, 0));
    e.ssPct = numEntre(q.ssPct, 0, 30, e.ssPct); e.adsePct = numEntre(q.adsePct, 0, 10, e.adsePct); e.sindicatoPct = numEntre(q.sindicatoPct, 0, 5, e.sindicatoPct);
    e.subsidioDia = numEntre(q.subsidioDia, 0, 50, e.subsidioDia);
    ['adse', 'sindicato', 'configurado', 'regime40'].forEach((k) => { if (typeof q[k] === 'boolean') e[k] = q[k]; });
    e.base30 = q.base30 === 'rb' ? 'rb' : 'rbmrc';
    const m = q.municipal || {}; e.municipal = { data: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(m.data || '') ? m.data : '', nome: txt(m.nome, 40) };
    ['diaPagamento', 'diaFecho'].forEach((k) => { const n = numEntre(q[k], 1, 28, null); e[k] = n == null ? '' : Math.round(n); });
    if (Array.isArray(q.turnos)) e.turnos = q.turnos.slice(0, 40).filter((t) => t && typeof t === 'object').map((t) => {
      const o = { codigo: RE_COD.test(t.codigo || '') ? t.codigo : '', inicio: RE_HORA.test(t.inicio || '') ? t.inicio : '', fim: RE_HORA.test(t.fim || '') ? t.fim : '' };
      if (t.exemplo === true) o.exemplo = true; return o;
    });
    objetos(i.meses, 240).filter((k) => RE_MES.test(k)).forEach((k) => {
      const mi = i.meses[k] || {}, dias = {};
      objetos(mi.dias, 31).filter((d) => RE_DIA.test(d) && d.startsWith(k)).forEach((d) => {
        const r = mi.dias[d] || {}, o = {};
        let t1 = limparSlot(r.t1), t2 = limparSlot(r.t2);
        if (!t1 && !t2) { // formato antigo
          const l = [r.normal && { codigo: r.normal, extra: false }, r.normal2 && { codigo: r.normal2, extra: false }, r.extra && { codigo: r.extra, extra: true }].map(limparSlot).filter(Boolean);
          t1 = l[0]; t2 = l[2] || l[1];
        }
        if (t1) o.t1 = t1; if (t2) o.t2 = t2; if (r.dds === true) o.dds = true;
        if (o.t1 || o.t2) dias[d] = o;
      });
      p.meses[k] = { dias }; const out = numEntre(mi.outros, 0, 100000, 0); if (out) p.meses[k].outros = out;
    });
    objetos(i.talao, 240).filter((k) => RE_MES.test(k)).forEach((k) => {
      const t = {}; objetos(i.talao[k], 60).filter((id) => id.length <= 80).forEach((id) => {
        const v = i.talao[k][id] || {}, o = {};
        ['horas', 'valor'].forEach((c) => { const n = numEntre(v[c], 0, 100000, null); if (n != null) o[c] = String(n); });
        t[id] = o;
      }); p.talao[k] = t;
    });
    objetos(i.talaoLinhas, 240).filter((k) => RE_MES.test(k) && Array.isArray(i.talaoLinhas[k])).forEach((k) => {
      p.talaoLinhas[k] = i.talaoLinhas[k].slice(0, 60).filter((l) => l && typeof l === 'object').map((l) => ({
        codigo: txt(l.codigo, 80), tipo: l.tipo === 'extra' ? 'extra' : 'acresc', horas: numEntre(l.horas, 0, 1000, 0), valor: numEntre(l.valor, 0, 100000, 0) }));
    });
    const a = i.atual || {}; p.atual = { ano: Math.round(numEntre(a.ano, 2020, 2099, p.atual.ano)), mes: Math.round(numEntre(a.mes, 1, 12, p.atual.mes)) };
    return p;
  }
  function carregar() {
    try { const raw = localStorage.getItem(CHAVE); return raw ? limparEstado(JSON.parse(raw)) : estadoPadrao(); }
    catch (e) { return estadoPadrao(); }
  }
  let S = carregar();
  function guardar() {
    try { localStorage.setItem(CHAVE, JSON.stringify(S)); }
    catch (e) { aviso('Não foi possível guardar neste dispositivo.'); }
  }
  const chaveMes = () => S.atual.ano + '-' + pad(S.atual.mes);
  function mesAtual() {
    const k = chaveMes();
    if (!S.meses[k]) S.meses[k] = { dias: {} };
    return { ano: S.atual.ano, mes: S.atual.mes, dias: S.meses[k].dias, outros: S.meses[k].outros || 0 };
  }
  // Cálculo do mês atual; o IRS do suplementar usa os outros abonos do mês em que é pago (mês seguinte)
  function calc() {
    const a = S.atual.mes === 12 ? S.atual.ano + 1 : S.atual.ano, m = S.atual.mes === 12 ? 1 : S.atual.mes + 1;
    const seg = S.meses[a + '-' + pad(m)];
    return M.calcular(S.perfil, mesAtual(), { outrosSeg: (seg && seg.outros) || 0 });
  }
  function aviso(txt) {
    const t = $('#toast'); t.textContent = txt; t.classList.add('on');
    clearTimeout(aviso._t); aviso._t = setTimeout(() => t.classList.remove('on'), 2200);
  }

  // ---------- Separadores ----------
  let tabAtual = 'mes';
  function irPara(tab) {
    tabAtual = tab;
    document.querySelectorAll('nav.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    document.querySelectorAll('main section').forEach((s) => { s.hidden = s.id !== 'tab-' + tab; });
    ({ mes: renderMes, resultado: renderResultado, comparar: renderComparar, perfil: renderPerfil, regras: renderRegras })[tab]();
    window.scrollTo({ top: 0 });
  }
  document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.tab)));

  const nomeMes = () => { const t = new Date(S.atual.ano, S.atual.mes - 1, 1).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
  // Calendário: o trabalho de um mês paga-se no dia de pagamento do mês seguinte,
  // desde que a realização esteja fechada até ao dia de fecho desse mês.
  function calendario() {
    const p = S.perfil, a = S.atual.mes === 12 ? S.atual.ano + 1 : S.atual.ano, m = S.atual.mes === 12 ? 1 : S.atual.mes + 1;
    const dp = parseInt(p.diaPagamento, 10), df = parseInt(p.diaFecho, 10);
    const f = (d) => new Date(a, m - 1, d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' });
    const mesSeg = new Date(a, m - 1, 1).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' });
    return { pagamento: dp ? f(dp) : null, email: dp > 1 ? f(dp - 1) : null, fecho: df ? f(df) : null, mesSeg };
  }
  function notaCalendario() {
    const c = calendario();
    if (!c.pagamento) return `<div class="card info small"><strong>Quando recebe estas horas:</strong> no talão de ${esc(c.mesSeg)}. Pode indicar o dia de pagamento e de fecho no perfil para ver as datas exatas.</div>`;
    return `<div class="card info small"><strong>Quando recebe estas horas:</strong> no vencimento de ${esc(c.pagamento)}.${c.fecho ? ` Entra o que estiver registado na realização até ${esc(c.fecho)}; correções feitas depois passam para o talão seguinte.` : ''}</div>`;
  }
  function mudarMes(delta) {
    let m = S.atual.mes + delta, a = S.atual.ano;
    if (m < 1) { m = 12; a--; } if (m > 12) { m = 1; a++; }
    S.atual = { ano: a, mes: m }; guardar(); irPara(tabAtual);
  }
  function barraMes() {
    return `<div class="mesbar">
      <button class="btn sec" data-acao="mes-ant" aria-label="Mês anterior">‹</button>
      <h2>${esc(nomeMes())}</h2>
      <button class="btn sec" data-acao="mes-seg" aria-label="Mês seguinte">›</button></div>`;
  }

  // ---------- Régua de 24 h ----------
  const COR = { 0: 'var(--base)', 50: 'var(--p50)', 100: 'var(--p100)', E: 'var(--extra)' };
  function regua(dataISO, reg) {
    const turnos = Object.create(null); S.perfil.turnos.forEach((t) => { if (t.codigo) turnos[t.codigo] = t; });
    const [a, m, d] = dataISO.split('-').map(Number);
    const base = Date.UTC(a, m - 1, d), TOTAL = 33 * 60, cache = {};
    const ivs = M.turnosDoDia(reg).filter((x) => turnos[x.codigo]).map((x) => ({ extra: x.extra, ...M.intervalo(dataISO, turnos[x.codigo]) }));
    const segs = []; let atual = null;
    for (let min = 0; min < TOTAL; min += 30) {
      const t = base + min * 60000; let cor = null;
      // na sobreposição conta o turno que começou primeiro
      const iv = ivs.filter((x) => t >= x.ini && t < x.fim).sort((x, y) => x.ini - y.ini)[0];
      if (iv && iv.extra) cor = 'E';
      else if (iv) {
        const dt = new Date(t); const ac = R.acrescimo(M.tipoDia(dt, cache, S.perfil.municipal), dt.getUTCHours());
        cor = ac ? ac.pct : 0;
      }
      if (cor === null) { atual = null; continue; }
      if (atual && atual.cor === cor && atual.fim === min) atual.fim = min + 30;
      else { atual = { cor, ini: min, fim: min + 30 }; segs.push(atual); }
    }
    const pct = (x) => (x / TOTAL * 100).toFixed(3) + '%';
    return `<div class="regua" aria-hidden="true">${segs.map((s) => `<span class="seg" style="left:${pct(s.ini)};width:${pct(s.fim - s.ini)};background:${COR[s.cor]}"></span>`).join('')}<span class="meia" style="left:${pct(24 * 60)}"></span></div>
      <div class="escala" aria-hidden="true" style="position:relative;height:14px">${[0, 6, 12, 18, 24, 30].map((h) => `<span style="position:absolute;left:${pct(h * 60)};transform:translateX(${h === 0 ? '0' : '-50%'})">${h < 24 ? h + 'h' : (h === 24 ? '0h' : '6h')}</span>`).join('')}</div>`;
  }

  // ---------- Mês ----------
  const turnoValido = (t) => t && t.codigo && /^\d{2}:\d{2}$/.test(t.inicio) && /^\d{2}:\d{2}$/.test(t.fim);
  function opcoesTurno(sel, comAusencias) {
    const t = S.perfil.turnos.filter(turnoValido).map((x) => `<option value="${esc(x.codigo)}" ${sel === x.codigo ? 'selected' : ''}>${esc(x.codigo)} · ${esc(x.inicio)}–${esc(x.fim)}</option>`).join('');
    const a = comAusencias ? `<optgroup label="Sem trabalho">${R.AUSENCIAS.map((x) => `<option value="${esc(x.codigo)}" ${sel === x.codigo ? 'selected' : ''}>${esc(x.codigo)} · ${esc(x.nome)}</option>`).join('')}</optgroup>` : '';
    return `<option value="">—</option><optgroup label="Turnos">${t}</optgroup>${a}`;
  }
  // Converte um dia guardado no formato antigo para { t1, t2 }
  function normalizarDia(reg) {
    if (!reg || reg.t1 || reg.t2) return reg;
    const l = M.turnosDoDia(reg);
    const novo = { dds: reg.dds };
    if (l[0]) novo.t1 = l[0]; if (l[1]) novo.t2 = l[1];
    if (l[2]) novo.t2 = l[2]; // caso raro: três turnos no formato antigo
    return novo;
  }
  function campoTurno(dataISO, n, slot, eAusencia) {
    const ausencia = slot && R.AUSENCIAS.some((x) => x.codigo === slot.codigo);
    return `<div><label for="t${n}-${dataISO}">Turno ${n}</label>
      <select id="t${n}-${dataISO}" data-campo="t${n}">${opcoesTurno(slot ? slot.codigo : '', eAusencia)}</select>
      ${slot && slot.codigo && !ausencia ? `<label class="check"><input type="checkbox" id="x${n}-${dataISO}" data-campo="x${n}" ${slot.extra ? 'checked' : ''}> Extra</label>` : ''}</div>`;
  }
  function linhaDia(dataISO, fer, sob) {
    const reg = normalizarDia(mesAtual().dias[dataISO]) || {};
    const [a, m, d] = dataISO.split('-').map(Number);
    const dt = new Date(a, m - 1, d), dow = dt.getDay();
    const cls = fer ? 'feriado' : (dow === 0 || dow === 6 ? 'fimsemana' : '');
    const semana = dt.toLocaleDateString('pt-PT', { weekday: 'short' }).replace('.', '');
    const temExtra = [reg.t1, reg.t2].some((x) => x && x.extra), eDS = reg.t1 && reg.t1.codigo === 'DS';
    const dds = (temExtra && dow !== 0 && !fer && !eDS) ? `<label class="check"><input type="checkbox" id="d-${dataISO}" data-campo="dds" ${reg.dds ? 'checked' : ''}> O extra foi num dia de descanso semanal</label>` : '';
    return `<div class="dia ${cls}" data-dia="${dataISO}">
      <div class="cab"><span class="data">${d}<small>${esc(semana)}</small></span>${fer ? `<span class="tag fer">${esc(fer)}</span>` : ''}</div>
      <div class="campos">${campoTurno(dataISO, 1, reg.t1, true)}${campoTurno(dataISO, 2, reg.t2, false)}</div>
      ${dds}${sob ? `<p class="small" style="margin:6px 0 0;color:var(--extra)">Sobreposição de ${sob} min com o turno anterior: só contam uma vez.</p>` : ''}${regua(dataISO, reg)}</div>`;
  }
  function listaDias() {
    const mes = mesAtual(), fer = R.feriados(mes.ano, S.perfil.municipal);
    const n = new Date(mes.ano, mes.mes, 0).getDate();
    const sob = {}; calc().detalhe.forEach((l) => { if (l.sobreposicao) sob[l.data] = l.sobreposicao; });
    let html = '';
    for (let d = 1; d <= n; d++) { const k = mes.ano + '-' + pad(mes.mes) + '-' + pad(d); html += linhaDia(k, fer[k], sob[k]); }
    return html;
  }
  function renderMes() {
    const el = $('#tab-mes'), mes = mesAtual();
    const fer = R.feriados(mes.ano, S.perfil.municipal);
    const n = new Date(mes.ano, mes.mes, 0).getDate();
    const dias = listaDias();
    el.innerHTML = `${S.perfil.configurado ? '' : `<div class="card info"><strong>Bem-vindo.</strong> Comece por preencher o seu perfil (categoria, escalão e situação para o IRS) para que os cálculos saiam certos. <div class="acoes"><button class="btn" data-acao="ir-perfil">Preencher perfil</button></div></div>`}
      ${barraMes()}
      <details class="imp-det" ${Object.keys(mes.dias).length ? '' : 'open'}><summary>Preencher a partir do horário ou do talão</summary>${cartaoImportar('mes')}</details>
      <p class="small muted">Marque os turnos que fez em cada dia (até dois). Se um turno for extraordinário, marque "Extra". Um turno que passa da meia-noite marca-se só no dia em que começa.</p>
      ${S.perfil.turnos.some(turnoValido) ? '' : `<div class="card aviso small">Ainda não definiu os turnos do seu serviço. <div class="acoes"><button class="btn" data-acao="ir-perfil">Definir turnos</button></div></div>`}
      <div class="legenda"><span><i style="background:var(--base)"></i>Hora normal</span><span><i style="background:var(--p50)"></i>Acréscimo 50 %</span><span><i style="background:var(--p100)"></i>Acréscimo 100 %</span><span><i style="background:var(--extra)"></i>Extraordinário</span></div>
      <div class="card small"><label for="m-outros" style="margin-top:0">Outros abonos no talão deste mês (opcional)</label>
        <input id="m-outros" data-mes="outros" inputmode="decimal" value="${esc(S.meses[chaveMes()] && S.meses[chaveMes()].outros ? String(S.meses[chaveMes()].outros).replace('.', ',') : '')}" placeholder="ex.: ações de formação, 0 €">
        <p class="muted" style="margin:6px 0 0">Valores pagos neste mês além do salário e das horas do mês anterior (por exemplo, ações de formação). Afinam o cálculo do IRS.</p></div>
      <div id="lista-dias">${dias}</div>
      <div class="acoes"><button class="btn" data-acao="ver-resultado">Ver resultado</button><button class="btn perigo" data-acao="limpar-mes">Limpar este mês</button></div>`;
  }
  $('#tab-mes').addEventListener('change', (e) => {
    if (e.target.dataset.mes === 'outros') {
      const v = parseFloat(String(e.target.value).replace(/\./g, '').replace(',', '.')) || 0;
      mesAtual(); S.meses[chaveMes()].outros = v; guardar(); aviso('Guardado'); return;
    }
    const campo = e.target.dataset.campo; if (!campo) return;
    const caixa = e.target.closest('.dia'), k = caixa.dataset.dia, dias = mesAtual().dias;
    const reg = dias[k] = normalizarDia(dias[k]) || {};
    if (campo === 'dds') reg.dds = e.target.checked;
    else if (campo === 't1' || campo === 't2') {
      const v = e.target.value;
      if (!v) delete reg[campo]; else reg[campo] = { codigo: v, extra: !!(reg[campo] && reg[campo].extra && !R.AUSENCIAS.some((x) => x.codigo === v)) };
    } else if (campo === 'x1' || campo === 'x2') {
      const slot = reg['t' + campo[1]]; if (slot) slot.extra = e.target.checked;
    }
    if (!reg.t1 && !reg.t2) delete dias[k];
    guardar();
    $('#lista-dias').innerHTML = listaDias();
    const novo = document.getElementById(({ t1: 't1-', t2: 't2-', x1: 'x1-', x2: 'x2-' }[campo] || 'd-') + k); if (novo) novo.focus();
  });

  // ---------- Resultado ----------
  function tabelaLinhas(linhas, cor) {
    if (!linhas.length) return '<p class="muted small">Sem horas neste mês.</p>';
    const tot = linhas.reduce((s, l) => s + l.valor, 0), th = linhas.reduce((s, l) => s + l.horas, 0);
    return `<div class="tabwrap"><table><thead><tr><th>Código</th><th class="n">Horas</th><th class="n">%</th><th class="n">Valor</th></tr></thead><tbody>
      ${linhas.map((l) => `<tr><td><span class="pill" style="background:${cor(l)}"></span>${esc(l.codigo)}</td><td class="n">${num(l.horas)}</td><td class="n">${l.pct} %</td><td class="n">${eur(l.valor)}</td></tr>`).join('')}
      <tr class="total"><td>Total</td><td class="n">${num(th)}</td><td></td><td class="n">${eur(tot)}</td></tr></tbody></table></div>`;
  }
  function renderResultado() {
    const el = $('#tab-resultado'), p = S.perfil, r = calc(), vh = r.valorHora;
    if (!vh) { el.innerHTML = barraMes() + `<div class="vazio">Escolha a sua categoria e escalão no perfil para calcular.</div>`; return; }
    const pc = (x) => num(x * 100, 2) + ' %';
    const descontos = r.descontos.ss + r.descontos.irsAcresc + r.descontos.irsExtra;
    const corA = (l) => l.pct >= 100 ? 'var(--p100)' : 'var(--p50)';
    const detalhe = r.detalhe.filter((l) => l.partes.length).map((l) => {
      const [a, m, d] = l.data.split('-').map(Number);
      const lab = new Date(a, m - 1, d).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric' });
      return `<details><summary><span>${esc(lab)}: ${l.partes.map((x) => esc(x.turno.codigo) + (x.tipo === 'extra' ? ' (extra)' : '')).join(' + ')}</span></summary>
        ${l.partes.map((x) => `<p class="small"><strong>${esc(x.turno.codigo)}</strong> ${esc(x.turno.inicio)}–${esc(x.turno.fim)} · ${x.tipo === 'extra' ? 'trabalho extraordinário' + (x.dds ? ' (dia de descanso semanal)' : '') : 'turno normal'}${x.inicioEfetivo ? ` · conta a partir das ${esc(x.inicioEfetivo)} (sobreposição)` : ''}</p>
          ${x.itens.length ? `<ul class="small">${x.itens.map((i) => `<li>${esc(i.codigo)}: ${num(i.horas)} h × ${num(vh.valor, 4)} € × ${i.pct} % = <strong>${eur(i.valor)}</strong></li>`).join('')}</ul>` : '<p class="small muted">Sem acréscimo: horas em período normal.</p>'}`).join('')}</details>`;
    }).join('');

    el.innerHTML = `${barraMes()}
      <div class="conta" aria-label="Resumo do mês">
        <div class="lin"><span class="op"></span><span class="nome">Acréscimos</span><span class="val">${eur(r.totalAcresc)}</span></div>
        <div class="lin"><span class="op">+</span><span class="nome">Trabalho extraordinário</span><span class="val">${eur(r.totalExtra)}</span></div>
        <div class="lin desc"><span class="op">−</span><span class="nome">Segurança Social e IRS</span><span class="val">${eur(descontos)}</span></div>
        <div class="lin soma"><span class="op"></span><span class="nome">Líquido destas horas</span><span class="val">${eur(r.liquido)}</span></div>
        ${r.bruto > 0 ? `<div class="barra" aria-hidden="true"><span style="width:${Math.max(0, r.liquido / r.bruto * 100).toFixed(1)}%;background:var(--accent)"></span><span style="width:${Math.min(100, descontos / r.bruto * 100).toFixed(1)}%;background:var(--warn);opacity:.55"></span></div>
        <p class="nota">Fica com ${num(Math.max(0, r.liquido / r.bruto * 100), 0)} % do bruto. Não inclui a parte fixa do salário.</p>` : '<p class="nota">Ainda sem horas com acréscimo neste mês.</p>'}
      </div>
      ${notaCalendario()}

      <div class="card"><h3 class="passo" style="margin-top:0"><span class="n">1</span>O seu valor/hora</h3>
        ${vh.manual ? `<p>Valor introduzido manualmente: <strong>${num(vh.valor, 4)} €</strong>.</p>` :
        `<p>${esc(p.categoria)}, escalão ${esc(p.escalao)} (${esc(R.TABELAS[p.tabela].nome)})${vh.regime40 ? ', regime de 40 horas' : ''}.</p>
         ${vh.regime40 ? `<div class="formula">${eur(vh.regime40.rb)}${vh.regime40.mrc ? ' + ' + eur(vh.regime40.mrc) + ' (MRC)' : ''} + ${eur(vh.regime40.sup)} (30 %) = ${eur(vh.total)}</div>` : ''}
         <div class="formula">(${eur(vh.total)} × 12) ÷ (52 × ${vh.horas} h) = ${num(vh.valor, 4)} €/hora</div>
         <p class="small muted">É a fórmula legal: remuneração mensal × 12 meses ÷ (52 semanas × horas semanais). Todas as percentagens se aplicam sobre este valor.</p>`}
      </div>

      <div class="card"><h3 class="passo" style="margin-top:0"><span class="n">2</span>Acréscimos: as suas "horas de qualidade"</h3>
        <p class="small">Horas do seu horário normal feitas à noite, ao sábado à tarde, ao domingo ou em feriado. Cada hora vale mais 50 % ou 100 % do valor/hora. No talão podem aparecer com nomes como <em>TN DUNot</em> (noites em dia útil).</p>
        ${tabelaLinhas(r.linhasAcresc, corA)}</div>

      <div class="card"><h3 class="passo" style="margin-top:0"><span class="n">3</span>Trabalho extraordinário</h3>
        <p class="small">Turnos feitos além do seu horário. A primeira hora de cada turno extra paga uma percentagem e as seguintes outra, conforme o dia e a hora. No talão costumam aparecer separadas em 1.ª hora e horas seguintes.</p>
        ${tabelaLinhas(r.linhasExtra, () => 'var(--extra)')}</div>

      ${r.sobreposicoes.length ? `<div class="card aviso"><h3 style="margin-top:0">Sobreposições entre turnos seguidos</h3>
        <p class="small">Quando faz dois turnos seguidos que se sobrepõem (por exemplo T até às 22:30 e N a partir das 22:00), os minutos em comum só contam uma vez, como costuma fazer o processamento de vencimentos. Normalmente esses minutos não são pagos.</p>
        <div class="tabwrap"><table><thead><tr><th>Dia</th><th>Turnos</th><th class="n">Minutos</th><th class="n">Valeriam</th></tr></thead><tbody>
        ${r.sobreposicoes.map((x) => `<tr><td>${esc(Number(x.data.slice(8)))}</td><td>${esc(x.de)} → ${esc(x.para)}</td><td class="n">${x.minutos}</td><td class="n">${eur(x.valorEstimado)}</td></tr>`).join('')}
        <tr class="total"><td colspan="2">Total</td><td class="n">${r.sobreposicoes.reduce((a, x) => a + x.minutos, 0)}</td><td class="n">${eur(r.sobreposicoes.reduce((a, x) => a + x.valorEstimado, 0))}</td></tr></tbody></table></div>
        <p class="small muted">"Valeriam" é uma estimativa do que esses minutos pagariam se fossem contados. Se achar que devem ser pagos, fale com o sindicato ou com os recursos humanos.</p></div>` : ''}

      <div class="card"><h3 class="passo" style="margin-top:0"><span class="n">4</span>Descontos sobre estas horas</h3>
        <div class="tabwrap"><table><tbody>
          <tr><td>Segurança Social (${num(p.ssPct)} % sobre acréscimos e extraordinário)</td><td class="n">${eur(r.descontos.ss)}</td></tr>
          <tr><td>IRS sobre acréscimos</td><td class="n">${eur(r.descontos.irsAcresc)}</td></tr>
          <tr><td>IRS sobre trabalho suplementar</td><td class="n">${eur(r.descontos.irsExtra)}</td></tr>
          <tr class="total"><td>Líquido</td><td class="n">${eur(r.liquido)}</td></tr></tbody></table></div>
        <p class="small muted">A ADSE e a quota sindical não incidem sobre estas horas.</p>
        ${r.irs ? blocoIRS(r) : ''}
      </div>

      <div class="card"><h3 class="passo" style="margin-top:0"><span class="n">5</span>Subsídio de refeição</h3>
        <p>${r.subsidio.dias} dias com turno × ${eur(r.subsidio.valorDia)} = <strong>${eur(r.subsidio.total)}</strong></p>
        <p class="small muted">Normalmente é pago adiantado no próprio mês e acertado no mês seguinte (por exemplo, descontando dias de férias).</p></div>

      ${r.base ? `<div class="card"><h3 class="passo" style="margin-top:0"><span class="n">6</span>A sua remuneração mensal fixa</h3>
        <div class="tabwrap"><table><tbody>
          ${vh.regime40 ? `<tr><td>Remuneração base</td><td class="n">${eur(vh.regime40.rb)}</td></tr>${vh.regime40.mrc ? `<tr><td>MRC</td><td class="n">${eur(vh.regime40.mrc)}</td></tr>` : ''}<tr><td>Suplemento do regime de 40 h (30 %)</td><td class="n">${eur(vh.regime40.sup)}</td></tr><tr><td><strong>Total mensal</strong></td><td class="n"><strong>${eur(r.base.total)}</strong></td></tr>` :
          `<tr><td>Remuneração base + MRC${p.categoria.includes('IHT') ? ' + IHT' : ''}</td><td class="n">${eur(r.base.total)}</td></tr>`}
          <tr><td>Segurança Social (${num(p.ssPct)} %)</td><td class="n">− ${eur(r.base.ss)}</td></tr>
          ${p.adse ? `<tr><td>ADSE (${num(p.adsePct)} %)</td><td class="n">− ${eur(r.base.adse)}</td></tr>` : ''}
          ${p.sindicato ? `<tr><td>Sindicato (${num(p.sindicatoPct)} %)</td><td class="n">− ${eur(r.base.sindicato)}</td></tr>` : ''}
          <tr><td>IRS (${pc(r.base.irsTaxa)}${r.irs && r.irs.mes.reducao < 1 ? ', reduzido a metade neste mês' : ''})</td><td class="n">− ${eur(r.base.irs)}</td></tr>
          <tr class="total"><td>Líquido da parte fixa (estimado)</td><td class="n">${eur(r.base.total - r.base.ss - r.base.adse - r.base.sindicato - r.base.irs)}</td></tr></tbody></table></div></div>` : ''}

      <div class="card"><h3 style="margin-top:0">Detalhe dia a dia</h3>${detalhe || '<p class="muted small">Ainda não marcou turnos neste mês.</p>'}</div>`;
  }

  // Explicação passo a passo do IRS, com base legal
  function blocoIRS(r) {
    const i = r.irs, pc = (x) => num(x * 100, 2) + ' %';
    const mesNome = nomeMes().toLowerCase();
    const pag = new Date(i.pagamento.ano, i.pagamento.mes - 1, 1).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' });
    const red = (x) => x < 1 ? ` × ${num(x * 100)} % (redução temporária)` : '';
    return `<details open><summary>Como é calculado o IRS destas horas</summary>
      ${r.totalAcresc > 0 ? `<h3>Acréscimos: contam como rendimento de ${esc(mesNome)}</h3>
      <ol class="small">
        <li>O seu rendimento de ${esc(mesNome)} sem os acréscimos: ${eur(i.mes.R)}${i.mes.outros ? ` (inclui ${eur(i.mes.outros)} de outros abonos)` : ''} → retenção pela tabela: <strong>${eur(i.mes.retencao)}</strong> (${pc(i.mes.taxa)}).${i.mes.reducao < 1 ? ` Nesse mês só foi retida metade: <strong>${eur(i.mes.retido)}</strong>.` : ''}</li>
        <li>O mesmo mês com os acréscimos: ${eur(i.mes.R)} + ${eur(r.totalAcresc)} = ${eur(i.acresc.R)} → retenção pela tabela: <strong>${eur(i.acresc.retencao)}</strong> (${pc(i.acresc.taxa)}).</li>
        <li>IRS dos acréscimos, retido em ${esc(pag)}: ${eur(i.acresc.retencao)} − ${eur(i.mes.retido)}${red(i.acresc.reducao)} = <strong>${eur(i.acresc.valor)}</strong>.</li>
      </ol>
      ${i.mes.reducao < 1 && i.acresc.reducao === 1 ? (() => {
        const proprio = i.acresc.retencao - i.mes.retencao, recuperado = i.mes.retencao - i.mes.retido;
        return `<p class="small"><strong>Porque é tão alto:</strong> em ${esc(mesNome)} só se reteve metade do IRS do salário. Dos ${eur(i.acresc.valor)}, <strong>${eur(recuperado)}</strong> são essa metade que ficou por reter e é recuperada agora; o IRS dos acréscimos propriamente dito é <strong>${eur(proprio)}</strong> (${pc(proprio / r.totalAcresc)} dos acréscimos).</p>`;
      })() : ''}
      <p class="small">Os acréscimos pagam mais IRS do que a sua taxa mensal porque se somam ao salário e caem na taxa marginal (${pc(i.acresc.taxaMarginal)}): cada euro a mais é tributado ao escalão mais alto que atinge.</p>` : ''}
      ${r.totalExtra > 0 ? `<h3>Trabalho suplementar: retenção autónoma</h3>
      <p class="small">Não se soma ao salário: aplica-se metade da taxa do mês em que é pago (${esc(pag)}: ${pc(i.extra.taxaMes)}${i.extra.outros ? `, com ${eur(i.extra.outros)} de outros abonos` : ''}).<br>
      ${eur(r.totalExtra)} × ${pc(i.extra.taxa)}${red(i.extra.reducao)} = <strong>${eur(i.extra.valor)}</strong> (${pc(i.extra.efetiva)} efetivos).</p>` : ''}
      <p class="small muted">Valores arredondados ao euro, como no talão. Base legal: tabelas de retenção de 2026 (Despacho n.º 233-A/2026), artigo 99.º-C do Código do IRS (trabalho suplementar com retenção autónoma a 50 % da taxa) e, em novembro de 2026, a redução de 50 % das retenções anunciada pelo Governo. A retenção é um adiantamento: o imposto final acerta-se na declaração anual de IRS.</p>
    </details>`;
  }

  // ---------- Comparar ----------
  const ponte = () => `<div class="ponte" aria-label="Que talão comparar"><div><small>Horas de</small><strong>${esc(nomeMes())}</strong></div><span aria-hidden="true">→</span><div><small>pagas no talão de</small><strong>${esc(calendario().mesSeg.charAt(0).toUpperCase() + calendario().mesSeg.slice(1))}</strong></div></div>`;
  function renderComparar() {
    const el = $('#tab-comparar'), r = calc(), k = chaveMes();
    const t = S.talao[k] || {};
    const linhas = [...r.linhasAcresc, ...r.linhasExtra];
    const doPDF = (S.talaoLinhas || {})[k] || [];
    const vh = r.valorHora && (r.valorHora.valor || r.valorHora);
    const cas = I.casar(linhas, doPDF, typeof vh === 'number' ? vh : 0);
    if (!linhas.length) {
      el.innerHTML = barraMes() + ponte() + (doPDF.length ? `<div class="card aviso small"><strong>Já carregou o talão que paga estas horas</strong> (${doPDF.length} linha(s)), mas ainda não marcou os turnos de ${esc(nomeMes())}. Marque-os no separador "Mês" ou carregue o horário para comparar.</div>` : '<div class="vazio">Marque primeiro os turnos deste mês no separador "Mês".</div>' + cartaoImportar('talao'));
      return;
    }
    let verif = 0, dif = 0;
    const rows = linhas.map((l) => {
      const id = l.codigo + '|' + l.pct, manual = t[id] || {};
      const auto = cas.mapa[id], usaAuto = (manual.valor === undefined || manual.valor === '') && auto;
      const v = usaAuto ? { horas: auto.horas, valor: auto.valor } : manual;
      let res = '<span class="muted small">—</span>';
      if (v.valor !== undefined && v.valor !== '') {
        verif++; const d = Number(v.valor) - l.valor;
        if (Math.abs(d) <= 0.05) res = '<span class="dif ok">Certo</span>';
        else { dif++; res = `<span class="dif ko">${d > 0 ? '+' : ''}${eur(d)}</span>`; }
      }
      return `<tr data-id="${esc(id)}"><td>${esc(l.codigo)} <span class="muted small">${l.pct} %</span>${usaAuto ? '<br><span class="tag">do PDF</span>' : ''}</td>
        <td class="n">${num(l.horas)} h<br><strong>${eur(l.valor)}</strong></td>
        <td class="cmp"><input inputmode="decimal" aria-label="Horas no talão" data-c="horas" value="${esc(v.horas ?? '')}" placeholder="horas"></td>
        <td class="cmp"><input inputmode="decimal" aria-label="Valor no talão" data-c="valor" value="${esc(v.valor ?? '')}" placeholder="€"></td>
        <td class="n">${res}</td></tr>`;
    }).join('');
    const sobra = cas.sobra.length ? `<div class="card aviso small"><strong>Linhas do talão sem correspondência nos turnos que marcou:</strong>
      <ul>${cas.sobra.map((x) => `<li>${esc(x.codigo)}: ${num(x.horas)} h, ${eur(x.valor)}</li>`).join('')}</ul>
      Pode faltar marcar um turno ou um "Extra", ou ser uma correção de outro mês.</div>` : '';
    el.innerHTML = `${barraMes()}
      ${ponte()}
      <p class="small">Carregue o PDF desse talão ou copie à mão as horas e os valores dos acréscimos e do extraordinário. Diferenças até 5 cêntimos são arredondamentos.</p>
      <p class="small muted">Se faltar alguma linha, confirme se a correção ao horário foi feita depois da data de fecho: nesse caso aparece no talão seguinte.</p>
      ${verif ? `<div class="card ${dif ? 'aviso' : 'info'}">${dif ? `<strong>${dif} linha(s) com diferenças.</strong> Confirme os turnos marcados e, se se mantiver, fale com os recursos humanos.` : `<strong>Tudo certo</strong> nas ${verif} linha(s) verificadas.`}</div>` : ''}
      <div class="card tabwrap"><table><thead><tr><th>Linha</th><th class="n">Calculado</th><th>Talão: horas</th><th>Talão: valor</th><th class="n">Resultado</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${sobra}
      ${doPDF.length ? '' : cartaoImportar('talao')}
      ${doPDF.length ? '<div class="acoes"><button class="btn sec" data-acao="esquecer-talao">Esquecer o talão carregado</button></div>' : ''}`;
  }
  $('#tab-comparar').addEventListener('change', (e) => {
    const c = e.target.dataset.c; if (!c) return;
    const id = e.target.closest('tr').dataset.id, k = chaveMes();
    S.talao[k] = S.talao[k] || {}; S.talao[k][id] = S.talao[k][id] || {};
    const raw = e.target.value.trim(); S.talao[k][id][c] = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    guardar(); renderComparar();
  });

  // ---------- Perfil ----------
  function renderPerfil() {
    const el = $('#tab-perfil'), p = S.perfil, tab = R.TABELAS[p.tabela];
    const cats = Object.keys(tab.categorias);
    if (!tab.categorias[p.categoria]) p.categoria = cats[0];
    const escs = Object.keys(tab.categorias[p.categoria].escaloes);
    if (!escs.includes(String(p.escalao))) p.escalao = Number(escs[0]);
    const vh = M.valorHora(p), inicio = !p.configurado, iht = tab.categorias[p.categoria].horas === 41;
    if (iht && p.regime40) p.regime40 = false;
    el.innerHTML = `${inicio ? `<div class="card info"><h2 style="margin-top:0">Vamos configurar o seu perfil</h2>
        <p class="small">A app precisa da sua categoria, do escalão e da situação para o IRS. Está tudo no talão de vencimento.</p></div>${cartaoImportar('inicio')}` :
        `<h2>O seu perfil</h2><p class="small muted">Fica guardado só neste dispositivo. Os dados estão no seu talão.</p>`}
      <div class="card">
        <label for="p-tabela">Tabela salarial</label>
        <select id="p-tabela" data-p="tabela">${Object.entries(R.TABELAS).map(([k, t]) => `<option value="${k}" ${k === p.tabela ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select>
        <div class="grid2">
          <div><label for="p-cat">Categoria</label><select id="p-cat" data-p="categoria">${cats.map((c) => `<option ${c === p.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div><label for="p-esc">${p.tabela === 'SRAP' ? 'Posição' : 'Escalão'}</label><select id="p-esc" data-p="escalao">${escs.map((e) => `<option value="${e}" ${String(p.escalao) === e ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
        </div>
        <label class="check"><input type="checkbox" data-p="regime40" ${p.regime40 ? 'checked' : ''} ${iht ? 'disabled' : ''}> Regime de 40 horas semanais (+30 %)</label>
        ${iht ? '<p class="small muted">Não se aplica a categorias com IHT.</p>' : ''}
        ${p.regime40 ? `<label for="p-b30">Os 30 % calculam-se sobre</label>
          <select id="p-b30" data-p="base30"><option value="rbmrc" ${p.base30 !== 'rb' ? 'selected' : ''}>Remuneração base + MRC</option><option value="rb" ${p.base30 === 'rb' ? 'selected' : ''}>Só a remuneração base</option></select>
          <p class="small muted">O suplemento conta para o valor/hora (40 h). Se o seu valor/hora no talão for diferente, use o campo manual.</p>` : ''}
        <p class="small" style="margin-top:10px">Valor/hora: <strong>${vh ? num(vh.valor, 4) + ' €' : '—'}</strong>${vh && !vh.manual ? ` <span class="muted">(${eur(vh.total)} × 12 ÷ (52 × ${vh.horas} h))</span>` : ''}</p>
        <label for="p-vhm">Valor/hora manual (opcional, se o seu for diferente)</label>
        <input id="p-vhm" data-p="valorHoraManual" inputmode="decimal" value="${esc(p.valorHoraManual)}" placeholder="ex.: 15,00">
      </div>
      <div class="card">
        <div class="grid2">
          <div><label for="p-irst">Situação para o IRS</label><select id="p-irst" data-p="irsTabela">${Object.entries(R.IRS_TABELAS).map(([k, t]) => `<option value="${k}" ${p.irsTabela === k ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></div>
          <div><label for="p-dep">N.º de dependentes</label><input id="p-dep" data-p="irsDependentes" inputmode="numeric" value="${esc(p.irsDependentes)}"></div>
        </div>
        ${vh && vh.total ? (() => { const rr = R.retencaoIRS(vh.total, p.irsTabela, p.irsDependentes), v = Math.floor(rr.valor); return `<p class="small" style="margin-top:8px">Taxa de IRS mensal calculada: <strong>${num(v / vh.total * 100, 2)} %</strong> (${eur(v)} sobre ${eur(vh.total)}). <span class="muted">Confirme com a "Taxa IRS Mensal" do seu talão; se for diferente, reveja a situação e os dependentes.</span></p>`; })() : ''}
        <p class="small muted">Está no fundo do talão: "SITUAÇÃO: Casado/Não casado · N.D. (dependentes) · TIT. (titulares)". Casado com 2 titulares usa a primeira opção. Situações de deficiência ainda não estão incluídas.</p>
        <label for="p-ss">Segurança Social (%)</label><input id="p-ss" data-p="ssPct" inputmode="decimal" value="${esc(p.ssPct)}">
        <label class="check"><input type="checkbox" data-p="adse" ${p.adse ? 'checked' : ''}> Desconto para a ADSE (${num(p.adsePct)} %)</label>
        <label class="check"><input type="checkbox" data-p="sindicato" ${p.sindicato ? 'checked' : ''}> Quota sindical</label>
        ${p.sindicato ? `<label for="p-sind">Quota sindical (%)</label><input id="p-sind" data-p="sindicatoPct" inputmode="decimal" value="${esc(p.sindicatoPct)}">` : ''}
        <label for="p-sub">Subsídio de refeição por dia (€)</label>
        <input id="p-sub" data-p="subsidioDia" inputmode="decimal" value="${esc(p.subsidioDia)}">
      </div>
      <div class="card">
        <h3 style="margin-top:0">Calendário de pagamento</h3>
        <div class="grid2">
          <div><label for="p-pag">Dia de pagamento</label><input id="p-pag" data-p="diaPagamento" inputmode="numeric" value="${esc(p.diaPagamento)}" placeholder="ex.: 21"></div>
          <div><label for="p-fec">Fecho da realização (dia)</label><input id="p-fec" data-p="diaFecho" inputmode="numeric" value="${esc(p.diaFecho)}" placeholder="ex.: 15"></div>
        </div>
        <p class="small muted">Opcional. Pergunte aos recursos humanos o dia em que recebe e até que dia tem de estar fechada a realização do mês anterior. O trabalho de um mês é pago no mês seguinte.</p>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Feriado municipal</h3>
        <div class="grid2">
          <div><label for="p-mund">Dia (DD-MM)</label><input id="p-mund" data-m="data" value="${esc(p.municipal.data ? p.municipal.data.split('-').reverse().join('-') : '')}" placeholder="ex.: 13-06"></div>
          <div><label for="p-munn">Concelho</label><input id="p-munn" data-m="nome" value="${esc(p.municipal.nome)}" placeholder="ex.: Lisboa"></div>
        </div>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Turnos do seu serviço</h3>
        <p class="small muted">Indique os turnos que faz, com o código que usa no seu horário e as horas de início e fim. Se o fim for antes do início (uma noite), a app percebe que termina no dia seguinte.</p>
        ${p.turnos.length ? '' : '<p class="small dif ko">Ainda não tem turnos. Adicione pelo menos um.</p>'}
        ${p.turnos.some((t) => t.exemplo) ? '<p class="small exemplo-nota">Os turnos marcados como <span class="tag ex">exemplo</span> são só um ponto de partida. Ajuste-os aos do seu serviço, apague os que não usa ou carregue o seu horário para os preencher.</p>' : ''}
        <div class="tabwrap"><table><thead><tr><th>Código</th><th>Início</th><th>Fim</th><th></th></tr></thead><tbody>
          ${p.turnos.map((t, i) => `<tr data-i="${i}"><td><input data-t="codigo" value="${esc(t.codigo)}" aria-label="Código" placeholder="ex.: M">${t.exemplo ? ' <span class="tag ex">exemplo</span>' : ''}</td><td><input type="time" data-t="inicio" value="${esc(t.inicio)}" aria-label="Início"></td><td><input type="time" data-t="fim" value="${esc(t.fim)}" aria-label="Fim"></td><td><button class="btn perigo" data-acao="rm-turno" aria-label="Remover turno">×</button></td></tr>`).join('')}
        </tbody></table></div>
        <div class="acoes"><button class="btn sec" data-acao="add-turno">Adicionar turno</button></div>
      </div>
      ${inicio ? `<div class="acoes"><button class="btn" data-acao="comecar">Guardar e começar</button></div>
        <p class="small muted">Pode alterar estes dados mais tarde no separador Perfil.</p>` : ''}
      <div class="card">
        <h3 style="margin-top:0">Os seus dados</h3>
        <p class="small muted">Nada sai deste dispositivo. Pode guardar uma cópia num ficheiro para mudar de telemóvel.</p>
        <div class="acoes">
          <button class="btn sec" data-acao="exportar">Exportar cópia</button>
          <label class="btn sec" style="margin:0;display:inline-flex;align-items:center">Importar cópia<input type="file" accept="application/json" data-acao="importar" hidden></label>
          <button class="btn perigo" data-acao="apagar">Apagar todos os dados</button>
        </div>
      </div>`;
  }
  $('#tab-perfil').addEventListener('change', (e) => {
    const p = S.perfil, t = e.target;
    const dec = (v) => String(v).replace(',', '.').trim();
    if (t.dataset.p) {
      const k = t.dataset.p;
      if (t.type === 'checkbox') p[k] = t.checked;
      else if (k === 'escalao') p[k] = Number(t.value);
      else if (['ssPct', 'sindicatoPct', 'subsidioDia', 'valorHoraManual'].includes(k)) p[k] = dec(t.value);
      else if (k === 'irsDependentes') { const n = parseInt(t.value, 10); p[k] = n >= 0 && n <= 15 ? n : 0; }
      else if (k === 'diaPagamento' || k === 'diaFecho') { if (!t.value.trim()) p[k] = ''; else { const n = parseInt(t.value, 10); if (!(n >= 1 && n <= 28)) { aviso('Indique um dia entre 1 e 28'); return; } p[k] = n; } }
      else p[k] = t.value;
      guardar(); renderPerfil(); if (p.configurado) aviso('Perfil guardado');
    } else if (t.dataset.m) {
      if (t.dataset.m === 'data') {
        const m = t.value.trim().match(/^(\d{1,2})[-\/](\d{1,2})$/);
        if (!t.value.trim()) p.municipal.data = ''; else if (m) p.municipal.data = pad(m[2]) + '-' + pad(m[1]); else { aviso('Use o formato DD-MM'); return; }
      } else p.municipal.nome = t.value;
      guardar(); aviso('Feriado guardado');
    } else if (t.dataset.t) {
      const i = Number(t.closest('tr').dataset.i), k = t.dataset.t, v = t.value.trim();
      if (!p.turnos[i] || !['codigo', 'inicio', 'fim'].includes(k)) return;
      if (k === 'codigo' && v && !RE_COD.test(v)) { aviso('Use só letras, números e + . _ - (até 10 caracteres)'); t.value = p.turnos[i].codigo; return; }
      if (k !== 'codigo' && v && !RE_HORA.test(v)) { aviso('Hora inválida'); return; }
      p.turnos[i][k] = v; delete p.turnos[i].exemplo;
      guardar(); aviso('Turno guardado');
    } else if (t.dataset.acao === 'importar' && t.files[0]) {
      const f = t.files[0]; t.value = '';
      if (f.size > 2 * 1024 * 1024) { aviso('Ficheiro demasiado grande para ser uma cópia da app'); return; }
      const fr = new FileReader();
      fr.onload = () => { try { const s = JSON.parse(fr.result); if (!s || typeof s !== 'object' || !s.perfil) throw 0; S = limparEstado(s); guardar(); arrancar(); aviso('Cópia importada'); } catch (_) { aviso('Ficheiro inválido'); } };
      fr.readAsText(f);
    }
  });

  // ---------- Importar talão (PDF) e horário (Excel/PDF) ----------
  // Os ficheiros são lidos em memória neste dispositivo e descartados. Só fica o que a pessoa confirmar.
  const I = window.IMPORTAR;
  const nomeMesN = (a, m) => { const t = new Date(a, m - 1, 1).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
  function cartaoImportar(qual) {
    const ic = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    const talao = `<label class="imp-tile">${ic}<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg><span><strong>Talão</strong><small>PDF do recibo</small></span><input type="file" accept="application/pdf,.pdf" data-imp="talao"></label>`;
    const horario = `<label class="imp-tile">${ic}<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg><span><strong>Horário</strong><small>Excel ou PDF</small></span><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/pdf,.pdf" data-imp="horario"></label>`;
    const priv = `<p class="small muted priv">Os ficheiros são lidos só neste dispositivo e não ficam guardados. A app fica apenas com os números que confirmar; nome, NIF, NISS e IBAN são ignorados.</p>`;
    const ajuda = `<details class="ajuda"><summary class="small">Que ficheiros servem?</summary>
      <p class="small"><strong>Talão:</strong> o PDF original que recebe por email. Uma fotografia ou digitalização não serve.</p>
      <p class="small"><strong>Horário:</strong> o Excel (.xlsx) exportado do programa de horários é a melhor opção; um PDF com texto também serve. Se tiver o horário de toda a equipa, a app pede-lhe para escolher o seu nome e ignora as outras linhas. Se preferir, apague-as no Excel antes de carregar.</p></details>`;
    if (qual === 'talao') return `<div class="card importar"><div class="imp-tiles um">${talao}</div><p class="small muted" style="margin:10px 0 0">Carregue o PDF do talão e a app preenche as horas e os valores para comparar.</p>${priv}</div>`;
    return `<div class="card importar">
      ${qual === 'inicio' ? '<h3>Preencha a partir dos seus ficheiros</h3><p class="small muted">O talão preenche o perfil; o horário, os turnos e os dias do mês. Depois só tem de confirmar.</p>' : ''}
      <div class="imp-tiles">${talao}${qual === 'talao' ? '' : horario}</div>
      ${ajuda}${priv}</div>`;
  }
  let rev = null; // revisão em curso
  function fecharRevisao() { rev = null; const r = $('#revisao'); r.hidden = true; r.innerHTML = ''; document.body.classList.remove('com-revisao'); }
  function abrirRevisao(html) {
    const r = $('#revisao'); r.innerHTML = `<div class="painel">${html}</div>`; r.hidden = false; document.body.classList.add('com-revisao');
    const t = $('#rev-titulo'); if (t) t.focus();
  }
  async function lerFicheiro(f, tipo) {
    if (f.size > 15 * 1024 * 1024) return { erro: 'O ficheiro tem mais de 15 MB. Um talão ou um horário costuma ter menos de 1 MB: confirme que escolheu o ficheiro certo.' };
    const buf = await f.arrayBuffer();
    const pdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
    if (tipo === 'talao') {
      if (!pdf) return { erro: 'O talão tem de ser um ficheiro PDF.' };
      return I.analisarTalao(await I.lerPDF(buf));
    }
    if (/\.xls$/i.test(f.name)) return { erro: 'Este é o formato antigo do Excel (.xls). Abra-o no Excel e guarde como .xlsx.' };
    if (/\.(jpe?g|png|heic)$/i.test(f.name)) return { erro: 'Fotografias ainda não são suportadas. Exporte o horário em Excel ou PDF.' };
    const linhas = pdf ? (await I.lerPDF(buf)).flat() : await I.lerXLSX(buf);
    if (pdf && !linhas.length) return { erro: 'Este PDF não tem texto (parece uma imagem). Exporte o horário em Excel ou PDF a partir do programa de horários.' };
    return I.analisarHorario(linhas, R.AUSENCIAS, pdf ? 'pdf' : 'xlsx');
  }
  document.addEventListener('change', async (e) => {
    const tipo = e.target.dataset && e.target.dataset.imp; if (!tipo || !e.target.files[0]) return;
    const f = e.target.files[0]; e.target.value = '';
    aviso('A ler o ficheiro…');
    let d;
    try { d = await lerFicheiro(f, tipo); }
    catch (err) { d = { erro: /nao-zip|sem-folha/.test(err.message) ? 'Não consegui abrir este Excel. Confirme que é um ficheiro .xlsx.' : /grande-demais/.test(err.message) ? 'Este Excel é invulgarmente grande por dentro e não foi aberto, por segurança.' : 'Não consegui ler este ficheiro.' }; }
    if (d.erro) { abrirRevisao(`<h2 id="rev-titulo" tabindex="-1">Não foi possível importar</h2><p>${esc(d.erro)}</p><div class="acoes"><button class="btn" data-rev="cancelar">Fechar</button></div>`); return; }
    if (tipo === 'talao') { rev = { tipo, d, perfil: true, horas: true }; renderRevTalao(); }
    else { rev = { tipo, d, pessoa: d.pessoas.length > 1 ? -1 : 0, ano: d.ano || S.atual.ano, mes: d.mes || S.atual.mes, turnos: d.turnos.map((t) => ({ ...t, usar: true })) }; renderRevHorario(); }
  });

  // Categoria e escalão a partir da remuneração base (+ MRC) do talão
  function detetarCategoria(rb, mrc) {
    if (!rb) return null;
    const alvo = { AE: rb + (mrc || 0), SRAP: rb };
    for (const [tab, t] of Object.entries(R.TABELAS)) for (const [cat, c] of Object.entries(t.categorias)) for (const [esc_, v] of Object.entries(c.escaloes)) {
      if (Math.abs(v - alvo[tab]) < 0.02 && (tab !== 'SRAP' || !mrc)) return { tabela: tab, categoria: cat, escalao: Number(esc_), total: v };
    }
    return null;
  }
  const tabelaIRS = (irs) => !irs ? null : irs.casado ? (irs.titulares === 1 ? 'III' : 'I') : (irs.dependentes > 0 ? 'II' : 'I');
  function renderRevTalao() {
    const d = rev.d, cat = detetarCategoria(d.remBase, d.mrc), ti = tabelaIRS(d.irs);
    let taxa = '';
    if (cat && ti) {
      const pf = { ...S.perfil, ...cat, irsTabela: ti, irsDependentes: d.irs.dependentes, valorHoraManual: '' }, vh = M.valorHora(pf);
      const v = Math.floor(R.retencaoIRS(vh.total, ti, d.irs.dependentes).valor), app = v / vh.total * 100;
      if (d.taxaIRS) taxa = `<p class="small">Taxa de IRS mensal: talão <strong>${num(d.taxaIRS)} %</strong>, app <strong>${num(app)} %</strong> ${Math.abs(app - d.taxaIRS) < 0.06 ? '<span class="dif ok">Certo</span>' : '<span class="dif ko">diferente: confira a situação para o IRS</span>'}</p>`;
    }
    const grupos = {};
    d.horas.forEach((l) => { const k = l.ano + '-' + pad(l.mes); (grupos[k] = grupos[k] || []).push(l); });
    const tabelaHoras = Object.entries(grupos).map(([k, ls]) => { const [a, m] = k.split('-').map(Number); return `<p class="small" style="margin:10px 0 4px"><strong>Trabalho de ${esc(nomeMesN(a, m))}</strong></p>
      <div class="tabwrap"><table><thead><tr><th>Linha do talão</th><th class="n">Horas</th><th class="n">Valor</th></tr></thead><tbody>${ls.map((l) => `<tr><td>${esc(l.codigo)}</td><td class="n">${num(l.horas)}</td><td class="n">${eur(l.valor)}</td></tr>`).join('')}</tbody></table></div>`; }).join('');
    abrirRevisao(`<h2 id="rev-titulo" tabindex="-1">Confirme o que encontrei no talão</h2>
      <p class="small muted">Talão de ${d.ano && d.mes ? esc(nomeMesN(d.ano, d.mes)) : 'mês não identificado'}. Nada foi guardado ainda.</p>
      ${d.ano && d.mes ? (() => { const ks = Object.keys(grupos).sort(); const meses = ks.map((k) => { const [a, m] = k.split('-').map(Number); return nomeMesN(a, m).toLowerCase(); }); const atual = nomeMesN(d.ano, d.mes).toLowerCase();
        return `<div class="card info small"><strong>Este talão paga dois meses diferentes.</strong> O salário base é de ${esc(atual)}; ${meses.length ? `as horas (acréscimos e extraordinário) são de <strong>${meses.map(esc).join(' e ')}</strong>, e é aí que vão ficar guardadas para comparar.` : 'não tem horas de acréscimo nem extraordinário.'}</div>`; })() : ''}
      <div class="card">
        <h3 style="margin-top:0">Perfil</h3>
        ${d.remBase ? `<p class="small">Remuneração base ${eur(d.remBase)}${d.mrc ? ` + MRC ${eur(d.mrc)}` : ''}${cat ? ` → <strong>${esc(R.TABELAS[cat.tabela].nome)}, ${esc(cat.categoria)}, ${cat.tabela === 'SRAP' ? 'posição' : 'escalão'} ${cat.escalao}</strong>` : ''}</p>` : '<p class="small">Não encontrei a remuneração base.</p>'}
        ${d.remBase && !cat ? '<p class="small dif ko">Este valor não está na tabela salarial da app. Escolha a categoria à mão ou use o valor/hora manual no perfil.</p>' : ''}
        ${d.irs ? `<p class="small">IRS: ${d.irs.casado ? 'casado' : 'não casado'}, ${d.irs.titulares} titular(es), ${d.irs.dependentes} dependente(s) → <strong>${esc(R.IRS_TABELAS[ti].nome)}</strong></p>` : '<p class="small">Não encontrei a situação para o IRS.</p>'}
        ${taxa}
        ${cat || ti ? `<label class="check"><input type="checkbox" data-rev-op="perfil" ${rev.perfil ? 'checked' : ''}> Atualizar o meu perfil com estes dados</label>` : ''}
      </div>
      <div class="card">
        <h3 style="margin-top:0">Acréscimos e trabalho extraordinário</h3>
        ${d.horas.length ? tabelaHoras + `<label class="check"><input type="checkbox" data-rev-op="horas" ${rev.horas ? 'checked' : ''}> Guardar para comparar com os turnos que marquei</label>
          <p class="small muted">Ficam no separador Comparar do mês a que respeitam. Se ainda não marcou os turnos desse mês, marque-os ou carregue o horário.</p>` : '<p class="small">Este talão não tem linhas de acréscimos nem de trabalho extraordinário.</p>'}
      </div>
      <div class="acoes"><button class="btn" data-rev="confirmar">Confirmar</button><button class="btn sec" data-rev="cancelar">Cancelar</button></div>`);
  }
  function renderRevHorario() {
    const d = rev.d, pessoa = d.pessoas[rev.pessoa] || { dias: {} }, escolher = rev.pessoa < 0;
    const tp = Object.create(null); rev.turnos.filter((t) => t.usar).forEach((t) => { tp[t.codigo] = t; });
    S.perfil.turnos.filter(turnoValido).forEach((t) => { if (!tp[t.codigo] && !t.exemplo) tp[t.codigo] = t; });
    const tr = d.traduzir(pessoa.dias, tp);
    const k = rev.ano + '-' + pad(rev.mes), jaTem = S.meses[k] && Object.keys(S.meses[k].dias || {}).length;
    const nDias = new Date(rev.ano, rev.mes, 0).getDate();
    const existente = (t) => S.perfil.turnos.find((x) => x.codigo === t.codigo && !x.exemplo);
    const dias = []; for (let n = 1; n <= nDias; n++) { const r = tr.dias[n]; dias.push(`<span class="d${r && R.AUSENCIAS.some((a) => a.codigo === r.t1.codigo) ? ' aus' : ''}"><b>${n}</b>${r ? esc(r.t1.codigo) + (r.t2 ? ' + ' + esc(r.t2.codigo) : '') : '—'}</span>`); }
    abrirRevisao(`<h2 id="rev-titulo" tabindex="-1">Confirme o horário</h2>
      ${d.pessoas.length > 1 ? `<div class="card aviso small"><strong>Este ficheiro tem o horário de ${d.pessoas.length} pessoas.</strong> Escolha o seu nome: a app usa só essa linha e ignora as outras, sem guardar nenhum nome.
        <label for="rev-pessoa">O seu nome</label><select id="rev-pessoa" data-rev-op="pessoa">${escolher ? '<option value="-1" selected>— Escolha —</option>' : ''}${d.pessoas.map((p, i) => `<option value="${i}" ${i === rev.pessoa ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select>
        <p class="muted" style="margin:8px 0 0">Para mais privacidade, pode apagar as linhas dos colegas no Excel antes de carregar.</p></div>` : ''}
      <div class="grid2"><div><label for="rev-mes">Mês</label><select id="rev-mes" data-rev-op="mes">${I.MESES.map((m, i) => `<option value="${i + 1}" ${i + 1 === rev.mes ? 'selected' : ''}>${m.charAt(0).toUpperCase() + m.slice(1)}</option>`).join('')}</select></div>
        <div><label for="rev-ano">Ano</label><input id="rev-ano" data-rev-op="ano" inputmode="numeric" value="${rev.ano}"></div></div>
      ${d.mes ? '' : '<p class="small dif ko">Não encontrei o mês no ficheiro. Confirme-o acima.</p>'}
      <div class="card">
        <h3 style="margin-top:0">Turnos do serviço encontrados na legenda</h3>
        ${rev.turnos.length ? `<div class="tabwrap"><table><thead><tr><th>Usar</th><th>Código</th><th>Início</th><th>Fim</th></tr></thead><tbody>
          ${rev.turnos.map((t, i) => `<tr data-ti="${i}"><td><input type="checkbox" data-rev-t="usar" ${t.usar ? 'checked' : ''} aria-label="Usar ${esc(t.codigo)}"></td><td>${esc(t.codigo)}${t.juntou ? `<br><span class="muted small">noite + ${esc(t.juntou)}</span>` : ''}${existente(t) ? '<br><span class="muted small">já no perfil</span>' : ''}</td>
            <td><input type="time" data-rev-t="inicio" value="${esc(t.inicio)}" aria-label="Início"></td><td><input type="time" data-rev-t="fim" value="${esc(t.fim)}" aria-label="Fim"></td></tr>`).join('')}
        </tbody></table></div>
        <p class="small muted">Confirme as horas. Uma noite que no horário aparece partida na meia-noite (por exemplo N até às 24:00 e "D" a partir das 00:00) fica num só turno, marcado no dia em que começa.</p>` : '<p class="small">O ficheiro não traz a legenda dos turnos. A app usa os turnos do seu perfil.</p>'}
      </div>
      <div class="card">
        <h3 style="margin-top:0">${esc(nomeMesN(rev.ano, rev.mes))}</h3>
        ${escolher ? '<p class="small">Escolha o seu nome acima para ver os seus turnos.</p>' : `<div class="diasimp">${dias.join('')}</div>`}
        ${tr.desconhecidos.length ? `<p class="small dif ko">Códigos que a app não reconheceu: ${tr.desconhecidos.map(esc).join(', ')}. Esses dias ficam por marcar: acrescente o turno no perfil ou marque-os à mão.</p>` : ''}
        <p class="small"><strong>O horário não diz quais turnos foram extraordinários.</strong> Depois de confirmar, marque "Extra" nesses dias.</p>
        ${jaTem ? '<p class="small dif ko">Este mês já tem turnos marcados na app: vão ser substituídos.</p>' : ''}
      </div>
      <div class="acoes"><button class="btn" data-rev="confirmar" ${escolher ? 'disabled' : ''}>Confirmar e preencher o mês</button><button class="btn sec" data-rev="cancelar">Cancelar</button></div>`);
    rev.traduzido = tr;
  }
  $('#revisao').addEventListener('change', (e) => {
    if (!rev) return;
    const t = e.target, op = t.dataset.revOp, rt = t.dataset.revT;
    if (op === 'perfil' || op === 'horas') { rev[op] = t.checked; return; }
    if (op === 'pessoa') rev.pessoa = Number(t.value);
    else if (op === 'mes') rev.mes = Number(t.value);
    else if (op === 'ano') { const n = parseInt(t.value, 10); if (n >= 2020 && n <= 2099) rev.ano = n; }
    else if (rt) { const tt = rev.turnos[Number(t.closest('tr').dataset.ti)]; tt[rt] = rt === 'usar' ? t.checked : t.value; }
    else return;
    renderRevHorario();
  });
  $('#revisao').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rev]'); if (!b) return;
    if (b.dataset.rev === 'cancelar' || !rev) { fecharRevisao(); return; }
    if (rev.tipo === 'talao') confirmarTalao(); else if (rev.pessoa >= 0) confirmarHorario();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#revisao').hidden) fecharRevisao(); });
  function confirmarTalao() {
    const d = rev.d, cat = detetarCategoria(d.remBase, d.mrc), ti = tabelaIRS(d.irs);
    if (rev.perfil) {
      if (cat) Object.assign(S.perfil, { tabela: cat.tabela, categoria: cat.categoria, escalao: cat.escalao });
      if (ti) Object.assign(S.perfil, { irsTabela: ti, irsDependentes: d.irs.dependentes });
    }
    let destino = null;
    if (rev.horas && d.horas.length) {
      S.talaoLinhas = S.talaoLinhas || {};
      const grupos = {};
      d.horas.forEach((l) => { const k = l.ano + '-' + pad(l.mes); (grupos[k] = grupos[k] || []).push({ codigo: l.codigo, tipo: l.tipo, horas: l.horas, valor: l.valor }); });
      Object.entries(grupos).forEach(([k, ls]) => { S.talaoLinhas[k] = ls; });
      destino = Object.keys(grupos).sort()[0];
    }
    guardar(); fecharRevisao();
    if (!S.perfil.configurado) { renderPerfil(); aviso('Talão importado. Confirme o perfil e carregue em "Guardar e começar".'); return; }
    if (destino) { const [a, m] = destino.split('-').map(Number); S.atual = { ano: a, mes: m }; guardar(); irPara('comparar'); aviso('Talão importado: horas guardadas em ' + nomeMesN(a, m).toLowerCase()); }
    else { irPara(tabAtual); aviso('Perfil atualizado'); }
  }
  function confirmarHorario() {
    const usar = rev.turnos.filter((t) => t.usar && RE_COD.test(t.codigo) && RE_HORA.test(t.inicio) && RE_HORA.test(t.fim));
    if (usar.length) {
      const so = S.perfil.turnos.every((t) => t.exemplo || !turnoValido(t));
      if (so) S.perfil.turnos = [];
      usar.forEach((t) => {
        const novo = { codigo: t.codigo, inicio: t.inicio, fim: t.fim };
        const i = S.perfil.turnos.findIndex((x) => x.codigo === t.codigo);
        if (i >= 0) S.perfil.turnos[i] = novo; else S.perfil.turnos.push(novo);
      });
    }
    const tp = Object.create(null); S.perfil.turnos.filter(turnoValido).forEach((t) => { tp[t.codigo] = t; });
    const tr = rev.d.traduzir(rev.d.pessoas[rev.pessoa].dias, tp);
    const k = rev.ano + '-' + pad(rev.mes), dias = {};
    Object.entries(tr.dias).forEach(([n, reg]) => { dias[k + '-' + pad(n)] = reg; });
    S.meses[k] = { ...(S.meses[k] || {}), dias };
    S.atual = { ano: rev.ano, mes: rev.mes };
    guardar(); fecharRevisao();
    if (!S.perfil.configurado) { renderPerfil(); aviso('Horário importado. Termine o perfil e carregue em "Guardar e começar".'); return; }
    irPara('mes'); aviso('Horário importado. Marque agora os turnos extra.');
  }

  // ---------- Regras ----------
  function renderRegras() {
    const pf = S.perfil, fe = Number(pf.diaFecho) || 15, pg = Number(pf.diaPagamento) || 21, ex = !(pf.diaFecho && pf.diaPagamento);
    $('#tab-regras').innerHTML = `<h2>Como se calcula</h2>
      <div class="card"><h3>Que mês paga cada talão</h3>
        <ol class="linha-tempo">
          <li><strong>Trabalha durante o mês</strong><span>Por exemplo, novembro: noites, fins de semana, extras.</span></li>
          <li><strong>A realização fecha no dia ${fe} do mês seguinte</strong><span>O que estiver registado até ${fe} de dezembro entra; correções depois passam para o talão seguinte.</span></li>
          <li><strong>Recebe no dia ${pg}, no talão de dezembro</strong><span>Esse talão traz o salário base de dezembro e as horas de novembro.</span></li>
        </ol>
        <p class="small muted">${ex ? 'Dias de exemplo. Indique os do seu serviço no perfil (calendário de pagamento).' : 'Dias do seu perfil.'} Na coluna do período do talão, as horas aparecem com o mês a que respeitam (ex.: 26/11).</p></div>
      <div class="card"><h3 style="margin-top:0">Valor/hora</h3>
        <div class="formula">Valor/hora = (Remuneração mensal × 12) ÷ (52 × horas semanais)</div>
        <p class="small muted">No AE, a remuneração mensal é a base + MRC (36 h). Para chefes e supervisores inclui a IHT (41 h). No SRAP é a remuneração base (35 h). No regime de 40 horas soma-se o suplemento de 30 % e divide-se por 40 h.</p></div>
      <div class="card tabwrap"><h3 style="margin-top:0">Acréscimos por trabalho normal (DL 62/79)</h3>
        <table><thead><tr><th>Dia</th><th>Horas</th><th class="n">Acréscimo</th></tr></thead><tbody>
          <tr><td>2.ª a 6.ª feira</td><td>20h–7h</td><td class="n">50 %</td></tr>
          <tr><td>Sábado</td><td>0h–7h e 13h–20h</td><td class="n">50 %</td></tr>
          <tr><td>Domingo e feriado</td><td>7h–20h</td><td class="n">50 %</td></tr>
          <tr><td>Sábado</td><td>20h–24h</td><td class="n">100 %</td></tr>
          <tr><td>Domingo e feriado</td><td>0h–7h e 20h–24h</td><td class="n">100 %</td></tr></tbody></table>
        <p class="small muted">Trabalho noturno é o prestado entre as 20h de um dia e as 7h do dia seguinte.</p></div>
      <div class="card tabwrap"><h3 style="margin-top:0">Trabalho extraordinário (DL 62/79)</h3>
        <table><thead><tr><th>Dia</th><th>Horas</th><th class="n">1.ª hora</th><th class="n">Seguintes</th></tr></thead><tbody>
          <tr><td>2.ª a 6.ª feira</td><td>7h–20h</td><td class="n">125 %</td><td class="n">150 %</td></tr>
          <tr><td>2.ª a 6.ª feira</td><td>20h–7h</td><td class="n">175 %</td><td class="n">200 %</td></tr>
          <tr><td>Sábado</td><td>0h–7h</td><td class="n">175 %</td><td class="n">200 %</td></tr>
          <tr><td>Sábado</td><td>7h–13h</td><td class="n">125 %</td><td class="n">150 %</td></tr>
          <tr><td>Sábado</td><td>13h–20h</td><td class="n">175 %</td><td class="n">200 %</td></tr>
          <tr><td>Sábado depois das 20h, domingo, feriado, descanso semanal</td><td>0h–7h e 20h–24h</td><td class="n">225 %</td><td class="n">250 %</td></tr>
          <tr><td>Domingo, feriado, descanso semanal</td><td>7h–20h</td><td class="n">175 %</td><td class="n">200 %</td></tr></tbody></table></div>
      <div class="card"><h3 style="margin-top:0">No talão (os nomes variam conforme a instituição)</h3>
        <ul class="small">
          <li><strong>TN DUNot</strong>: noites em dia útil (50 %).</li>
          <li><strong>TN Sáb>13 DomFer Diu</strong>: sábado à tarde, domingo e feriado de dia (50 %).</li>
          <li><strong>TN SábDomFer Not</strong>: noites de sábado, domingo e feriado (100 %).</li>
          <li><strong>E …</strong>: trabalho extraordinário, separado em 1.ª hora e horas seguintes.</li>
          <li>Acréscimos e extraordinário de um mês são pagos no vencimento do mês seguinte (no dia de pagamento habitual), desde que a realização esteja fechada até à data de fecho. A remuneração base é paga no próprio mês.</li>
          <li>O subsídio de refeição é pago adiantado no próprio mês; no mês seguinte descontam-se as faltas e as férias do mês anterior.</li>
          <li>Turnos seguidos que se sobrepõem (ex.: T + N) contam os minutos em comum uma só vez: perde-os o turno que começa depois.</li>
        </ul></div>
      <div class="card"><h3 style="margin-top:0">IRS: como é retido</h3>
        <ul class="small">
          <li><strong>Salário:</strong> retenção mensal pela tabela de 2026 (Despacho n.º 233-A/2026): (rendimento × taxa marginal) − parcela a abater − parcela por dependente. Com 3 ou mais dependentes, a taxa marginal desce 1 ponto.</li>
          <li><strong>Acréscimos de um mês pago no seguinte:</strong> contam como rendimento do mês a que respeitam. Retém-se a diferença entre a retenção do mês com e sem os acréscimos. Por isso pagam a taxa marginal, que é mais alta do que a sua taxa mensal.</li>
          <li><strong>Trabalho suplementar:</strong> retenção autónoma a 50 % da taxa do mês em que é pago (art.º 99.º-C do Código do IRS).</li>
          <li><strong>Subsídios de férias e de Natal:</strong> retenção autónoma, separada do salário.</li>
          <li><strong>Novembro de 2026:</strong> retenções reduzidas em 50 %. Em dezembro voltam as taxas normais, e a retenção sobre os acréscimos de novembro desconta só o que foi retido nesse mês, recuperando parte da redução.</li>
          <li>A retenção é um adiantamento do imposto: o valor final acerta-se na declaração anual.</li>
        </ul></div>
      <div class="card info small"><strong>Ferramenta de apoio.</strong> O Talão Claro ajuda a perceber e verificar o talão, mas não é um documento oficial. Em caso de diferença, confirme com os recursos humanos. Os seus dados nunca saem deste dispositivo.</div>`;
  }

  // ---------- Ações globais ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao]'); if (!b) return;
    const a = b.dataset.acao;
    if (a === 'mes-ant') mudarMes(-1);
    else if (a === 'mes-seg') mudarMes(1);
    else if (a === 'ir-perfil') irPara('perfil');
    else if (a === 'comecar') {
      if (!M.valorHora(S.perfil)) { aviso('Escolha a categoria e o escalão'); return; }
      if (!S.perfil.turnos.some(turnoValido)) { aviso('Defina pelo menos um turno do seu serviço'); return; }
      S.perfil.configurado = true; guardar(); document.body.classList.remove('inicio'); irPara('mes'); aviso('Perfil guardado. Já pode marcar os turnos.');
    }
    else if (a === 'ver-resultado') irPara('resultado');
    else if (a === 'esquecer-talao') { if (S.talaoLinhas) delete S.talaoLinhas[chaveMes()]; guardar(); renderComparar(); }
    else if (a === 'limpar-mes') { if (confirm('Apagar os turnos marcados em ' + nomeMes() + '?')) { delete S.meses[chaveMes()]; guardar(); renderMes(); } }
    else if (a === 'add-turno') { S.perfil.turnos.push({ codigo: '', inicio: '', fim: '', nome: '' }); guardar(); renderPerfil(); }
    else if (a === 'rm-turno') { S.perfil.turnos.splice(Number(b.closest('tr').dataset.i), 1); guardar(); renderPerfil(); }
    else if (a === 'exportar') {
      const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      const u = URL.createObjectURL(blob), l = document.createElement('a');
      l.href = u; l.download = 'talao-claro-copia.json'; document.body.appendChild(l); l.click(); l.remove(); URL.revokeObjectURL(u);
    }
    else if (a === 'apagar') { if (confirm('Apagar perfil, turnos e comparações deste dispositivo? Não é possível desfazer.')) { try { localStorage.removeItem(CHAVE); } catch (_) {} S = estadoPadrao(); arrancar(); aviso('Dados apagados'); } }
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  function arrancar() {
    document.body.classList.toggle('inicio', !S.perfil.configurado);
    irPara(S.perfil.configurado ? 'mes' : 'perfil');
  }
  arrancar();
})();
