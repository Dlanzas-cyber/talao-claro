/* app.js — interface do Talão Claro. Sem rede: os dados ficam em localStorage neste dispositivo. */
(function () {
  'use strict';
  const R = window.REGRAS, M = window.MOTOR, U = window.TALAO_UTIL;
  const CHAVE = 'talaoClaro.v1', CHAVE_BACKUP = 'talaoClaro.backup';
  const CHAVE_ACEITE = 'talaoClaro.aceiteTermos.v1', VERSAO_TERMOS = 1;
  const pad = U.pad;
  const eur = U.fmtEUR;
  const num = (v, d = 2) => { const t = U.fmtNumeroPT(v, d); return t.includes(',') ? t.replace(/0+$/, '').replace(/,$/, '') : t; };
  const pctFmt = (v, d = 2) => U.fmtNumeroPT(v, d) + ' %';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, el = document) => el.querySelector(sel);
  const estadoPadrao = () => U.estadoPadrao();
  const limparEstado = U.limparEstado;
  const RE_COD = U.RE_COD, RE_HORA = U.RE_HORA;


  // ---------- Aceitação dos termos: obrigatória antes de utilizar a app ----------
  function termosAceites() {
    try {
      const a = JSON.parse(localStorage.getItem(CHAVE_ACEITE) || 'null');
      return !!(a && a.versao === VERSAO_TERMOS && a.aceiteEm);
    } catch (_) { return false; }
  }
  function mostrarAceiteTermos() {
    const caixa = $('#aceite-termos'), confirmo = $('#aceite-confirmo'), sim = $('#aceite-sim'), nao = $('#aceite-nao'), recusa = $('#aceite-recusa');
    if (!caixa || termosAceites()) { if (caixa) caixa.hidden = true; document.body.classList.remove('aceite-pendente'); return; }
    caixa.hidden = false;
    document.body.classList.add('aceite-pendente');
    confirmo.checked = false; sim.disabled = true; recusa.hidden = true;
    confirmo.onchange = () => { sim.disabled = !confirmo.checked; if (confirmo.checked) recusa.hidden = true; };
    nao.onclick = () => { recusa.hidden = false; confirmo.focus(); };
    sim.onclick = () => {
      if (!confirmo.checked) return;
      try { localStorage.setItem(CHAVE_ACEITE, JSON.stringify({ versao: VERSAO_TERMOS, aceiteEm: new Date().toISOString() })); } catch (_) {}
      caixa.hidden = true;
      document.body.classList.remove('aceite-pendente');
      aviso('Termos aceites. Bem-vindo ao Talão Claro.');
    };
    // Manter o foco dentro do diálogo enquanto os termos não forem aceites.
    caixa.onkeydown = (e) => {
      if (e.key !== 'Tab') return;
      const focaveis = [confirmo, nao, sim].filter((el) => !el.disabled);
      const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    confirmo.focus();
  }

  // ---------- Estado guardado: corrupção, falha ao guardar, outra pestaña ----------
  let estadoCorrompido = null; // { chave, quando } se o estado guardado estava ilegível
  function carregar() {
    let raw = null;
    try { raw = localStorage.getItem(CHAVE); } catch (e) { return estadoPadrao(); }
    if (!raw) return estadoPadrao();
    try { return limparEstado(JSON.parse(raw)); }
    catch (e) {
      // Nunca apagar em silêncio: apartar o conteúdo ilegível para poder exportá-lo/recuperá-lo.
      const chave = 'talaoClaro.corrompido.' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      try { localStorage.setItem(chave, raw); } catch (_) {}
      estadoCorrompido = { chave };
      return estadoPadrao();
    }
  }
  let S = carregar();
  let guardarFalhou = false;
  function guardar() {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(S));
      if (guardarFalhou) { guardarFalhou = false; mostrarBanner(); }
      return true;
    } catch (e) {
      guardarFalhou = true; mostrarBanner();
      return false;
    }
  }
  // Banner persistente (falha ao guardar / estado corrompido / atualização da app)
  let atualizacaoPronta = false;
  function mostrarBanner() {
    let b = $('#banner');
    if (!b) { b = document.createElement('div'); b.id = 'banner'; b.className = 'banner'; b.setAttribute('role', 'alert'); document.querySelector('main').before(b); }
    const partes = [];
    if (guardarFalhou) partes.push(`<p><strong>Não foi possível guardar neste dispositivo</strong> (armazenamento cheio ou bloqueado). As alterações podem perder-se ao fechar. <button class="btn sec mini-btn" data-acao="exportar">Exportar cópia agora</button></p>`);
    if (estadoCorrompido) partes.push(`<p><strong>Os dados guardados estavam ilegíveis</strong> e foram apartados sem apagar. A app arrancou vazia. <button class="btn sec mini-btn" data-acao="exportar-corrompido">Exportar dados apartados</button> <button class="btn sec mini-btn" data-acao="descartar-corrompido">Descartar</button></p>`);
    if (atualizacaoPronta) partes.push(`<p><strong>Há uma versão nova da app.</strong> <button class="btn sec mini-btn" data-acao="recarregar-app">Recarregar para atualizar</button></p>`);
    b.innerHTML = partes.join('');
    b.hidden = !partes.length;
  }
  // Outra pestaña alterou os dados: recarregar o estado em vez de o pisar
  window.addEventListener('storage', (e) => {
    if (e.key !== CHAVE || e.newValue == null) return;
    try {
      const novo = limparEstado(JSON.parse(e.newValue));
      if (JSON.stringify(novo) === JSON.stringify(S)) return;
      S = novo; irPara(tabAtual); aviso('Dados atualizados noutra pestaña');
    } catch (_) {}
  });
  // Pedir armazenamento persistente (evita desalojamento pelo navegador) e saber o estado
  let armazenamentoPersistente = null;
  async function verificarPersistencia(pedir) {
    try {
      if (!navigator.storage || !navigator.storage.persisted) { armazenamentoPersistente = null; return; }
      armazenamentoPersistente = await navigator.storage.persisted();
      if (!armazenamentoPersistente && pedir && navigator.storage.persist) armazenamentoPersistente = await navigator.storage.persist();
    } catch (_) { armazenamentoPersistente = null; }
    if (tabAtual === 'perfil') { const el = $('#estado-armazenamento'); if (el) el.textContent = textoPersistencia(); }
  }
  const textoPersistencia = () => armazenamentoPersistente === true
    ? 'Armazenamento persistente: o navegador comprometeu-se a não apagar os dados da app.'
    : armazenamentoPersistente === false
      ? 'Armazenamento ainda não persistente: instalar a app e exportar cópias com regularidade protege os dados.'
      : 'Não foi possível confirmar se o armazenamento é persistente neste navegador.';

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
    clearTimeout(aviso._t); aviso._t = setTimeout(() => t.classList.remove('on'), 2600);
  }
  // Estilos dinâmicos (larguras/posições/cores calculadas) aplicados via CSSOM:
  // assim a CSP pode ser style-src 'self' sem 'unsafe-inline'.
  function aplicarEstilos(raiz) {
    (raiz || document).querySelectorAll('[data-estilo]').forEach((el) => {
      el.dataset.estilo.split(';').forEach((par) => {
        const i = par.indexOf(':'); if (i < 0) return;
        el.style.setProperty(par.slice(0, i).trim(), par.slice(i + 1).trim());
      });
    });
  }
  // Foco: guardar onde estava (id ou seletor estável) e restaurar depois de re-renderizar
  function guardarFoco() {
    const a = document.activeElement;
    if (!a || a === document.body) return null;
    if (a.id) return { id: a.id };
    const tr = a.closest && a.closest('tr[data-id], tr[data-i], tr[data-desc]');
    if (tr && a.dataset) {
      const chave = tr.dataset.id || tr.dataset.i || tr.dataset.desc;
      const attr = tr.dataset.id ? 'data-id' : tr.dataset.i ? 'data-i' : 'data-desc';
      const campo = a.dataset.c || a.dataset.t || a.dataset.d || '';
      const dattr = a.dataset.c ? 'data-c' : a.dataset.t ? 'data-t' : 'data-d';
      return { sel: `tr[${attr}="${CSS.escape(chave)}"] [${dattr}="${CSS.escape(campo)}"]` };
    }
    return null;
  }
  function restaurarFoco(f) {
    if (!f) return;
    const el = f.id ? document.getElementById(f.id) : document.querySelector(f.sel);
    if (el && !el.disabled) { el.focus(); if (el.setSelectionRange && el.value != null) { try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {} } }
  }
  // Erro junto ao campo (visível, ligado por aria-describedby), sem guardar o valor inválido
  function erroCampo(input, msg) {
    limparErroCampo(input);
    if (!msg) return;
    input.setAttribute('aria-invalid', 'true');
    const p = document.createElement('p');
    p.className = 'erro-campo'; p.id = 'erro-' + (input.id || Math.random().toString(36).slice(2));
    p.textContent = msg;
    input.setAttribute('aria-describedby', p.id);
    input.after(p);
    input.focus();
  }
  function limparErroCampo(input) {
    input.removeAttribute('aria-invalid');
    const id = input.getAttribute('aria-describedby');
    if (id) { const p = document.getElementById(id); if (p && p.classList.contains('erro-campo')) p.remove(); input.removeAttribute('aria-describedby'); }
  }
  document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('input, select')) limparErroCampo(e.target); });
  // Lê um campo numérico pt-PT com validação visível. Devolve {ok, vazio, valor} ou null se inválido (erro já mostrado).
  function lerNumero(input, { min = -Infinity, max = Infinity, inteiro = false, rotulo = 'Valor' } = {}) {
    const p = U.parseNumeroPT(input.value);
    if (!p.ok) { erroCampo(input, rotulo + ': use números com vírgula decimal, por exemplo 1.234,56.'); return null; }
    if (p.vazio) return p;
    if (inteiro && !Number.isInteger(p.valor)) { erroCampo(input, rotulo + ': indique um número inteiro.'); return null; }
    if (p.valor < min || p.valor > max) { erroCampo(input, rotulo + ': indique um valor entre ' + U.fmtNumeroPT(min, Number.isInteger(min) ? 0 : 2) + ' e ' + U.fmtNumeroPT(max, Number.isInteger(max) ? 0 : 2) + '.'); return null; }
    input.value = U.fmtCampo(p.valor);
    return p;
  }

  // ---------- Modal próprio (confirmações e pedidos), sem confirm()/prompt() nativos ----------
  // Devolve Promise<boolean> ou, com campos, Promise<objeto|null>.
  function abrirModal({ titulo, corpo = '', confirmar = 'Confirmar', cancelar = 'Cancelar', perigo = false, campos = null }) {
    return new Promise((resolve) => {
      rev = { tipo: 'modal', resolve, campos: !!campos || /data-campo-modal/.test(corpo) };
      abrirRevisao(`<h2 id="rev-titulo" tabindex="-1">${esc(titulo)}</h2>
        ${corpo}
        ${campos || ''}
        <div class="acoes"><button class="btn ${perigo ? 'perigo-solido' : ''}" data-rev="confirmar">${esc(confirmar)}</button>
        <button class="btn sec" data-rev="cancelar">${esc(cancelar)}</button></div>`);
    });
  }
  const confirmarModal = (titulo, corpo, opcoes = {}) => abrirModal({ titulo, corpo, ...opcoes });

  // ---------- Separadores ----------
  let tabAtual = 'mes';
  function irPara(tab) {
    tabAtual = tab;
    document.querySelectorAll('nav.tabs button').forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.tab === tab)); b.tabIndex = b.dataset.tab === tab ? 0 : -1; });
    document.querySelectorAll('main section').forEach((s) => { s.hidden = s.id !== 'tab-' + tab; });
    ({ mes: renderMes, resultado: renderResultado, comparar: renderComparar, perfil: renderPerfil, regras: renderRegras })[tab]();
    aplicarEstilos(document.querySelector('main'));
    window.scrollTo({ top: 0 });
  }
  document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.tab)));
  $('nav.tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const bs = Array.from(document.querySelectorAll('nav.tabs button')), i = bs.indexOf(document.activeElement); if (i < 0) return;
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + bs.length) % bs.length;
    e.preventDefault(); irPara(bs[j].dataset.tab); bs[j].focus();
  });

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
    const h = new Date(), eHoje = S.atual.ano === h.getFullYear() && S.atual.mes === h.getMonth() + 1;
    return `<div class="mesbar">
      <button class="btn sec" data-acao="mes-ant" aria-label="Mês anterior">‹</button>
      <h2>${esc(nomeMes())}</h2>
      <button class="btn sec" data-acao="mes-seg" aria-label="Mês seguinte">›</button></div>
      ${eHoje ? '' : '<div class="acoes centro-acoes"><button class="btn sec mini-btn" data-acao="ir-hoje">Ir para o mês atual</button></div>'}`;
  }
  // Recordatorio de cópia de segurança: mensal, ou quando um mês com turnos já fechou sem cópia recente
  function precisaBackup() {
    if (!S.perfil.configurado) return false;
    const hoje = new Date(), iso = hoje.toISOString().slice(0, 10);
    if (S.meta.adiarBackupAte && S.meta.adiarBackupAte >= iso) return false;
    const temDados = Object.values(S.meses).some((m) => Object.keys(m.dias || {}).length);
    if (!temDados) return false;
    if (!S.meta.ultimoBackupEm) return true;
    const dias = (hoje - new Date(S.meta.ultimoBackupEm)) / 86400000;
    return !(dias >= 0 && dias < 30);
  }
  function cartaoBackup() {
    if (!precisaBackup()) return '';
    return `<div class="card aviso small"><strong>Faça uma cópia de segurança.</strong> Os dados vivem só neste navegador: se limpar os dados do navegador ou mudar de telemóvel, perde os turnos marcados.
      <div class="acoes mini"><button class="btn mini-btn" data-acao="exportar">Exportar cópia</button>
      <button class="btn sec mini-btn" data-acao="adiar-backup">Lembrar daqui a um mês</button></div></div>`;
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
    return `<div class="regua" aria-hidden="true">${segs.map((s) => `<span class="seg" data-estilo="left:${pct(s.ini)};width:${pct(s.fim - s.ini)};background:${COR[s.cor]}"></span>`).join('')}<span class="meia" data-estilo="left:${pct(24 * 60)}"></span></div>
      <div class="escala" aria-hidden="true">${[0, 6, 12, 18, 24, 30].map((h) => `<span data-estilo="left:${pct(h * 60)};transform:translateX(${h === 0 ? '0' : '-50%'})">${h < 24 ? h + 'h' : (h === 24 ? '0h' : '6h')}</span>`).join('')}</div>`;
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
    const [a, m, d] = dataISO.split('-').map(Number);
    const diaTxt = new Date(a, m - 1, d).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' });
    return `<div><label for="t${n}-${dataISO}">Turno ${n}</label>
      <select id="t${n}-${dataISO}" data-campo="t${n}" aria-label="Turno ${n} de ${esc(diaTxt)}">${opcoesTurno(slot ? slot.codigo : '', eAusencia)}</select>
      ${slot && slot.codigo && !ausencia ? `<label class="check"><input type="checkbox" id="x${n}-${dataISO}" data-campo="x${n}" aria-label="Turno ${n} de ${esc(diaTxt)} foi extraordinário" ${slot.extra ? 'checked' : ''}> Extra</label>` : ''}</div>`;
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
      ${dds}${sob ? `<p class="small mt6 cor-extra">Sobreposição de ${sob} min com o turno anterior: só contam uma vez.</p>` : ''}${regua(dataISO, reg)}</div>`;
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
      ${cartaoBackup()}
      <details class="imp-det" ${Object.keys(mes.dias).length ? '' : 'open'}><summary>Preencher a partir do horário ou do talão</summary>${cartaoImportar('mes')}</details>
      <p class="small muted">Marque os turnos que fez em cada dia (até dois). Se um turno for extraordinário, marque "Extra". Um turno que passa da meia-noite marca-se só no dia em que começa.</p>
      ${S.perfil.turnos.some(turnoValido) ? '' : `<div class="card aviso small">Ainda não definiu os turnos do seu serviço. <div class="acoes"><button class="btn" data-acao="ir-perfil">Definir turnos</button></div></div>`}
      <div class="legenda"><span><i class="cor-base"></i>Hora normal</span><span><i class="cor-p50"></i>Acréscimo 50 %</span><span><i class="cor-p100"></i>Acréscimo 100 %</span><span><i class="cor-extra"></i>Extraordinário</span></div>
      <details class="card small outros" ${S.meses[chaveMes()] && S.meses[chaveMes()].outros ? 'open' : ''}><summary>Outros abonos no talão deste mês${S.meses[chaveMes()] && S.meses[chaveMes()].outros ? ': ' + eur(S.meses[chaveMes()].outros) : ''}</summary>
        <label for="m-outros">Valor (opcional)</label>
        <input id="m-outros" data-mes="outros" inputmode="decimal" value="${esc(S.meses[chaveMes()] && S.meses[chaveMes()].outros ? U.fmtCampo(S.meses[chaveMes()].outros) : '')}" placeholder="ex.: 160,00">
        <p class="muted mt6">Valores pagos neste mês além do salário e das horas (por exemplo, ações de formação). Preenche-se sozinho ao carregar o talão e afina o cálculo do IRS. Um valor <strong>negativo</strong> é uma correção ou desconto desse tipo (por exemplo, -50,00): também entra no cálculo do IRS, a reduzir o rendimento.</p></details>
      <div id="lista-dias">${dias}</div>
      <div class="acoes"><button class="btn" data-acao="ver-resultado">Ver resultado</button>
      <button class="btn sec" data-acao="copiar-anterior">Copiar mês anterior</button>
      <button class="btn perigo" data-acao="limpar-mes">Limpar este mês</button></div>`;
  }
  $('#tab-mes').addEventListener('change', (e) => {
    if (e.target.dataset.mes === 'outros') {
      const p = lerNumero(e.target, { min: -100000, max: 100000, rotulo: 'Outros abonos' });
      if (!p) return;
      mesAtual();
      if (p.vazio || p.valor === 0) delete S.meses[chaveMes()].outros; else S.meses[chaveMes()].outros = p.valor;
      guardar(); aviso('Guardado'); return;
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
    $('#lista-dias').innerHTML = listaDias(); aplicarEstilos($('#lista-dias'));
    const novo = document.getElementById(({ t1: 't1-', t2: 't2-', x1: 'x1-', x2: 'x2-' }[campo] || 'd-') + k); if (novo) novo.focus();
  });

  // ---------- Resultado ----------
  function tabelaLinhas(linhas, cor) {
    if (!linhas.length) return '<p class="muted small">Sem horas neste mês.</p>';
    const tot = linhas.reduce((s, l) => s + l.valor, 0), th = linhas.reduce((s, l) => s + l.horas, 0);
    return `<div class="tabwrap"><table><thead><tr><th>Código</th><th class="n">Horas</th><th class="n">%</th><th class="n">Valor</th></tr></thead><tbody>
      ${linhas.map((l) => `<tr><td><span class="pill" data-estilo="background:${cor(l)}"></span>${esc(l.codigo)}</td><td class="n">${num(l.horas)}</td><td class="n">${l.pct} %</td><td class="n">${eur(l.valor)}</td></tr>`).join('')}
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
        ${r.bruto > 0 ? `<div class="barra" aria-hidden="true"><span data-estilo="width:${Math.max(0, r.liquido / r.bruto * 100).toFixed(1)}%;background:var(--accent)"></span><span data-estilo="width:${Math.min(100, descontos / r.bruto * 100).toFixed(1)}%;background:var(--warn);opacity:.55"></span></div>
        <p class="nota">Fica com ${num(Math.max(0, r.liquido / r.bruto * 100), 0)} % do bruto. Não inclui a parte fixa do salário.</p>` : '<p class="nota">Ainda sem horas com acréscimo neste mês.</p>'}
      </div>
      ${notaCalendario()}
      ${blocoEstimativa(r)}

      <div class="card"><h3 class="passo mt0"><span class="n">1</span>O seu valor/hora</h3>
        ${vh.manual ? `<p>Valor introduzido manualmente: <strong>${num(vh.valor, 4)} €</strong>.</p>` :
        `<p>${esc(p.categoria)}, escalão ${esc(p.escalao)} (${esc(R.TABELAS[p.tabela].nome)})${vh.regime40 ? ', regime de 40 horas' : ''}.</p>
         ${vh.regime40 ? `<div class="formula">${eur(vh.regime40.rb)}${vh.regime40.mrc ? ' + ' + eur(vh.regime40.mrc) + ' (MRC)' : ''} + ${eur(vh.regime40.sup)} (30 %) = ${eur(vh.total)}</div>` : ''}
         <div class="formula">(${eur(vh.total)} × 12) ÷ (52 × ${vh.horas} h) = ${num(vh.valor, 4)} €/hora</div>
         <p class="small muted">É a fórmula legal: remuneração mensal × 12 meses ÷ (52 semanas × horas semanais). Todas as percentagens se aplicam sobre este valor.</p>`}
      </div>

      <div class="card"><h3 class="passo mt0"><span class="n">2</span>Acréscimos: as suas "horas de qualidade"</h3>
        <p class="small">Horas do seu horário normal feitas à noite, ao sábado à tarde, ao domingo ou em feriado. Cada hora vale mais 50 % ou 100 % do valor/hora. No talão podem aparecer com nomes como <em>TN DUNot</em> (noites em dia útil).</p>
        ${tabelaLinhas(r.linhasAcresc, corA)}</div>

      <div class="card"><h3 class="passo mt0"><span class="n">3</span>Trabalho extraordinário</h3>
        <p class="small">Turnos feitos além do seu horário. A primeira hora de cada turno extra paga uma percentagem e as seguintes outra, conforme o dia e a hora. No talão costumam aparecer separadas em 1.ª hora e horas seguintes.</p>
        ${tabelaLinhas(r.linhasExtra, () => 'var(--extra)')}</div>

      ${r.sobreposicoes.length ? `<div class="card aviso"><h3 class="mt0">Sobreposições entre turnos seguidos</h3>
        <p class="small">Quando faz dois turnos seguidos que se sobrepõem (por exemplo T até às 22:30 e N a partir das 22:00), os minutos em comum só contam uma vez, como costuma fazer o processamento de vencimentos. Normalmente esses minutos não são pagos.</p>
        <div class="tabwrap"><table><thead><tr><th>Dia</th><th>Turnos</th><th class="n">Minutos</th><th class="n">Valeriam</th></tr></thead><tbody>
        ${r.sobreposicoes.map((x) => `<tr><td>${esc(Number(x.data.slice(8)))}</td><td>${esc(x.de)} → ${esc(x.para)}</td><td class="n">${x.minutos}</td><td class="n">${eur(x.valorEstimado)}</td></tr>`).join('')}
        <tr class="total"><td colspan="2">Total</td><td class="n">${r.sobreposicoes.reduce((a, x) => a + x.minutos, 0)}</td><td class="n">${eur(r.sobreposicoes.reduce((a, x) => a + x.valorEstimado, 0))}</td></tr></tbody></table></div>
        <p class="small muted">"Valeriam" é uma estimativa do que esses minutos pagariam se fossem contados. Se achar que devem ser pagos, fale com o sindicato ou com os recursos humanos.</p></div>` : ''}

      <div class="card"><h3 class="passo mt0"><span class="n">4</span>Descontos sobre estas horas</h3>
        <div class="tabwrap"><table><tbody>
          <tr><td>Segurança Social (${num(p.ssPct)} % sobre acréscimos e extraordinário)</td><td class="n">${eur(r.descontos.ss)}</td></tr>
          <tr><td>IRS sobre acréscimos</td><td class="n">${eur(r.descontos.irsAcresc)}</td></tr>
          <tr><td>IRS sobre trabalho suplementar</td><td class="n">${eur(r.descontos.irsExtra)}</td></tr>
          <tr class="total"><td>Líquido</td><td class="n">${eur(r.liquido)}</td></tr></tbody></table></div>
        <p class="small muted">A ADSE e a quota sindical não incidem sobre estas horas.</p>
        ${r.irs ? blocoIRS(r) : ''}
      </div>

      <div class="card"><h3 class="passo mt0"><span class="n">5</span>Subsídio de refeição</h3>
        <p>${r.subsidio.dias} dias com turno normal × ${eur(r.subsidio.valorDia)} = <strong>${eur(r.subsidio.total)}</strong></p>
        <p class="small muted">Conta os dias com turno do seu horário normal. ${r.subsidio.diasExtraUnico ? `Teve ${r.subsidio.diasExtraUnico} dia(s) só com turno extra: esses não contam aqui, porque o subsídio desse dia costuma já estar pago no horário normal ou ser acertado à parte — confirme no talão. ` : 'Um dia só com turno extra não conta aqui. '}Normalmente é pago adiantado no próprio mês e acertado no mês seguinte (por exemplo, descontando dias de férias).</p></div>

      ${r.base ? `<div class="card"><h3 class="passo mt0"><span class="n">6</span>A sua remuneração mensal fixa</h3>
        <div class="tabwrap"><table><tbody>
          ${vh.regime40 ? `<tr><td>Remuneração base</td><td class="n">${eur(vh.regime40.rb)}</td></tr>${vh.regime40.mrc ? `<tr><td>MRC</td><td class="n">${eur(vh.regime40.mrc)}</td></tr>` : ''}<tr><td>Suplemento do regime de 40 h (30 %)</td><td class="n">${eur(vh.regime40.sup)}</td></tr><tr><td><strong>Total mensal</strong></td><td class="n"><strong>${eur(r.base.total)}</strong></td></tr>` :
          `<tr><td>Remuneração base + MRC${p.categoria.includes('IHT') ? ' + IHT' : ''}</td><td class="n">${eur(r.base.total)}</td></tr>`}
          <tr><td>Segurança Social (${num(p.ssPct)} %)</td><td class="n">− ${eur(r.base.ss)}</td></tr>
          ${p.adse ? `<tr><td>ADSE (${num(p.adsePct)} %)</td><td class="n">− ${eur(r.base.adse)}</td></tr>` : ''}
          ${p.sindicato ? `<tr><td>Sindicato (${num(p.sindicatoPct)} %)</td><td class="n">− ${eur(r.base.sindicato)}</td></tr>` : ''}
          <tr><td>IRS (${pc(r.base.irsTaxa)}${r.irs && r.irs.mes.reducao < 1 ? ', reduzido a metade neste mês' : ''})</td><td class="n">− ${eur(r.base.irs)}</td></tr>
          <tr class="total"><td>Líquido da parte fixa (estimado)</td><td class="n">${eur(r.base.total - r.base.ss - r.base.adse - r.base.sindicato - r.base.irs)}</td></tr></tbody></table></div></div>` : ''}

      <div class="card"><h3 class="mt0">Detalhe dia a dia</h3>${detalhe || '<p class="muted small">Ainda não marcou turnos neste mês.</p>'}</div>`;
  }

  // Estimativa do próximo talão numa só cifra: parte fixa + líquido destas horas + subsídio
  function blocoEstimativa(r) {
    if (!r.base) return '';
    const c = calendario();
    const fixa = r.base.total - r.base.ss - r.base.adse - r.base.sindicato - r.base.irs;
    const total = fixa + r.liquido + r.subsidio.total;
    const tabelasVelhas = S.atual.ano > R.TABELAS_INFO.irs.ano || (S.atual.mes === 12 && S.atual.ano + 1 > R.TABELAS_INFO.irs.ano);
    return `<div class="card estimativa"><h3 class="mt0">Estimativa do próximo talão</h3>
      <div class="tabwrap"><table><tbody>
        <tr><td>Parte fixa líquida estimada (salário de ${esc(c.mesSeg)})</td><td class="n">${eur(fixa)}</td></tr>
        <tr><td>Líquido das horas de ${esc(nomeMes().toLowerCase())}</td><td class="n">${eur(r.liquido)}</td></tr>
        <tr><td>Subsídio de refeição (${r.subsidio.dias} dias)</td><td class="n">${eur(r.subsidio.total)}</td></tr>
        <tr class="total"><td>Total estimado${c.pagamento ? ' a receber em ' + esc(c.pagamento) : ''}</td><td class="n">${eur(total)}</td></tr>
      </tbody></table></div>
      <p class="small muted">Estimativa: a parte fixa usa o seu perfil atual e o subsídio pode vir acertado (faltas e férias do mês anterior descontam).${c.fecho ? ` As horas entram se a realização estiver fechada até ${esc(c.fecho)}.` : ''}</p>
      ${tabelasVelhas ? `<p class="small dif ko">Atenção: as tabelas salariais e de IRS da app são de ${R.TABELAS_INFO.irs.ano} e este mês já é posterior. Os valores podem estar desatualizados até a app ser atualizada.</p>` : ''}
    </div>`;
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
        <li>O seu rendimento de ${esc(mesNome)} sem os acréscimos: ${eur(i.mes.R)}${i.mes.outros ? ` (inclui ${eur(i.mes.outros)} de outros abonos${i.mes.outros < 0 ? ', uma correção a reduzir o rendimento' : ''})` : ''} → retenção pela tabela: <strong>${eur(i.mes.retencao)}</strong> (${pc(i.mes.taxa)}).${i.mes.reducao < 1 ? ` Nesse mês só foi retida metade: <strong>${eur(i.mes.retido)}</strong>.` : ''}</li>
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

  // ---------- Verificar o talão (recorrido guiado) ----------
  const ponte = (nav) => {
    const a1 = S.atual.ano, m1 = S.atual.mes, a2 = m1 === 12 ? a1 + 1 : a1, m2 = m1 === 12 ? 1 : m1 + 1;
    const nm = (a, m) => { const t = new Date(a, m - 1, 1).toLocaleDateString('pt-PT', { month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1); };
    const meio = `<div class="ponte" aria-label="Horas de ${esc(nomeMesN(a1, m1))}, pagas no talão de ${esc(nomeMesN(a2, m2))}"><div><small>Horas de</small><strong>${esc(nm(a1, m1))}</strong><small>${a1}</small></div><span aria-hidden="true">→</span><div><small>no talão de</small><strong>${esc(nm(a2, m2))}</strong><small>${a2}</small></div></div>`;
    return nav ? `<div class="ponte-nav"><button class="btn sec" data-acao="mes-ant" aria-label="Mês anterior">‹</button>${meio}<button class="btn sec" data-acao="mes-seg" aria-label="Mês seguinte">›</button></div>` : meio;
  };
  // Procura que turnos marcados como normais explicam o extraordinário do talão (até 3 turnos).
  function proporExtras(k) {
    // Primeiro só por nome de linha (exato); se os nomes do talão forem de outra instituição, tenta pela percentagem.
    const r1 = proporExtrasCom(k, false);
    return (r1 && r1.estado === 'semsolucao') ? (proporExtrasCom(k, true) || r1) : r1;
  }
  function proporExtrasCom(k, porPct) {
    const tl = ((S.talaoLinhas || {})[k] || []).filter((l) => l.tipo === 'extra'); if (!tl.length) return null;
    const mes = S.meses[k]; if (!mes || !Object.keys(mes.dias).length) return { estado: 'semturnos' };
    const [a, m] = k.split('-').map(Number), vh = M.valorHora(S.perfil), vhv = porPct && vh ? vh.valor : 0;
    const confere = (linhas) => { const c = I.casar(linhas, tl, vhv); return !c.sobra.length && linhas.length > 0 && linhas.every((l) => { const t = c.mapa[l.codigo + '|' + l.pct]; return t && Math.abs(t.horas - l.horas) < 0.01; }); };
    const atual = M.calcular(S.perfil, { ano: a, mes: m, dias: mes.dias, outros: mes.outros || 0 });
    if (confere(atual.linhasExtra)) return { estado: 'confere' };
    const tp = Object.create(null); S.perfil.turnos.filter(turnoValido).forEach((t) => { tp[t.codigo] = t; });
    const fer = R.feriados(a, S.perfil.municipal), alvo = tl.reduce((x, l) => x + l.horas, 0), cands = [];
    Object.keys(mes.dias).sort().forEach((d) => {
      const r = mes.dias[d];
      ['t1', 't2'].forEach((sl) => {
        if (!r[sl] || !tp[r[sl].codigo]) return;
        const [ya, ym, yd] = d.split('-').map(Number), dow = new Date(ya, ym - 1, yd).getDay();
        const variantes = (dow !== 0 && !fer[d] && !(r.t1 && r.t1.codigo === 'DS')) ? [false, true] : [false];
        variantes.forEach((dds) => {
          const dia = {}; ['t1', 't2'].forEach((x) => { if (r[x]) dia[x] = { codigo: r[x].codigo, extra: x === sl }; }); if (dds) dia.dds = true;
          const linhas = M.calcular(S.perfil, { ano: a, mes: m, dias: { [d]: dia }, outros: 0 }).linhasExtra;
          const c = I.casar(linhas, tl, vhv), h = linhas.reduce((x, l) => x + l.horas, 0);
          if (linhas.length && linhas.every((l) => c.mapa[l.codigo + '|' + l.pct]) && h <= alvo + 0.01) cands.push({ d, sl, dds, linhas, h, codigo: r[sl].codigo });
        });
      });
    });
    const somar = (grupo) => { const mp = {}; grupo.forEach((c) => c.linhas.forEach((l) => { const id = l.codigo + '|' + l.pct; if (!mp[id]) mp[id] = { codigo: l.codigo, pct: l.pct, horas: 0, valor: 0 }; mp[id].horas += l.horas; mp[id].valor += l.valor; })); return Object.values(mp); };
    const sol = [];
    const procurar = (ini, grupo, h) => {
      if (sol.length >= 3) return;
      if (grupo.length && Math.abs(h - alvo) < 0.01) { if (confere(somar(grupo))) sol.push(grupo.slice()); return; }
      if (grupo.length >= 3) return;
      for (let i = ini; i < cands.length; i++) {
        const c = cands[i]; if (h + c.h > alvo + 0.01 || grupo.some((g) => g.d === c.d && g.sl === c.sl)) continue;
        grupo.push(c); procurar(i + 1, grupo, h + c.h); grupo.pop();
      }
    };
    procurar(0, [], 0);
    return { estado: sol.length ? 'proposta' : 'semsolucao', sol, alvo };
  }

  // ---------- Descontos do talão (incidência × % impressa vs desconto) ----------
  const ROTULOS_DESCONTO = { 'irs-dependente': 'IRS — dependente', 'irs-suplementar': 'IRS — trabalho suplementar', ss: 'Segurança Social', adse: 'ADSE', sindicato: 'Sindicato', outro: 'Outro desconto' };
  const DESCONTOS_PRESET = ['irs-dependente', 'irs-suplementar', 'ss', 'adse', 'sindicato'];
  function linhasDesconto(k) {
    const guardadas = (S.descontos && S.descontos[k]) || [];
    if (guardadas.length) return guardadas.map((l, i) => ({ ...l, _i: i }));
    return DESCONTOS_PRESET.map((tipo, i) => ({ tipo, descricao: '', periodo: '', incidencia: '', pct: '', desconto: '', origem: 'manual', _i: i, _preset: true }));
  }
  function celulaVerificacao(l) {
    const v = U.verificarDesconto(l);
    if (v.estado === 'vazio') return '<span class="muted small">—</span>';
    if (v.estado === 'incompleto') return '<span class="muted small">Preencha incidência, % e desconto</span>';
    if (v.estado === 'certo') return `<span class="dif ok">Certo</span><br><span class="small muted">${pctFmt(v.pctReal)} real</span>`;
    return `<span class="dif ko">A rever</span><br><span class="small">${pctFmt(v.pctReal, 1)} real, ${eur(Math.abs(v.diferenca))} ${v.diferenca > 0 ? 'acima' : 'abaixo'} dos ${pctFmt(Number(l.pct))} impressos (esperado ${eur(v.esperado)})</span>`;
  }
  function renderDescontos(k) {
    const linhas = linhasDesconto(k);
    const rever = linhas.filter((l) => U.verificarDesconto(l).estado === 'rever').length;
    const rows = linhas.map((l) => `<tr data-desc="${l._i}" class="${U.verificarDesconto(l).estado === 'rever' ? 'linha-rever' : ''}">
      <td><select data-d="tipo" aria-label="Tipo de desconto, linha ${l._i + 1}">${Object.entries(ROTULOS_DESCONTO).map(([t, r]) => `<option value="${t}" ${t === l.tipo ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
        ${l.descricao ? `<br><span class="small muted">${esc(l.descricao)}</span>` : ''}${l.origem === 'pdf' ? '<br><span class="tag">do PDF</span>' : ''}</td>
      <td class="cmp"><input data-d="periodo" aria-label="Período do desconto ${esc(ROTULOS_DESCONTO[l.tipo])} (ano/mês)" value="${esc(l.periodo)}" placeholder="26/11"></td>
      <td class="cmp"><input data-d="incidencia" inputmode="decimal" aria-label="Incidência de ${esc(ROTULOS_DESCONTO[l.tipo])}" value="${l.incidencia===''?'':esc(U.fmtNumeroPT(l.incidencia))}" placeholder="€"></td>
      <td class="cmp"><input data-d="pct" inputmode="decimal" aria-label="Percentagem impressa de ${esc(ROTULOS_DESCONTO[l.tipo])}" value="${esc(U.fmtCampo(l.pct))}" placeholder="%"></td>
      <td class="cmp"><input data-d="desconto" inputmode="decimal" aria-label="Desconto de ${esc(ROTULOS_DESCONTO[l.tipo])}" value="${l.desconto===''?'':esc(U.fmtNumeroPT(l.desconto))}" placeholder="€"></td>
      <td>${celulaVerificacao(l)}</td>
      <td><button class="btn perigo mini-btn" data-acao="rm-desconto" data-i="${l._i}" aria-label="Remover linha de desconto ${esc(ROTULOS_DESCONTO[l.tipo])}">×</button></td></tr>`).join('');
    return `<details class="linhas" ${rever ? 'open' : ''}><summary>Descontos do talão${rever ? ` — ${rever} a rever` : ''}</summary>
      <p class="small muted">Copie cada linha de desconto do talão: incidência, percentagem impressa e desconto. A app divide o desconto pela incidência e compara com a percentagem impressa. Se não bater, marca <strong>A rever</strong> — pode ser uma regularização de meses anteriores incluída na mesma linha, ou um erro. Veja a explicação em Regras.</p>
      <div class="tabwrap"><table class="descontos"><thead><tr><th>Desconto</th><th>Período</th><th>Incidência</th><th>% impressa</th><th>Desconto</th><th>Verificação</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <div class="acoes mini"><button class="btn sec mini-btn" data-acao="add-desconto">Adicionar linha</button>
      <button class="btn sec mini-btn" data-acao="resumo-rh">Resumo para recursos humanos</button></div>
    </details>`;
  }
  // Texto imprimível/copiável com diferenças e verificação de descontos, para levar a RR. HH.
  function textoResumoRH() {
    const r = calc(), k = chaveMes(), linhas = [...r.linhasAcresc, ...r.linhasExtra];
    const doPDF = (S.talaoLinhas || {})[k] || [];
    const vh = r.valorHora && r.valorHora.valor;
    const cas = I.casar(linhas, doPDF, typeof vh === 'number' ? vh : 0);
    const t = S.talao[k] || {};
    const out = ['Talão Claro — resumo para recursos humanos', 'Horas de ' + nomeMes().toLowerCase() + ', pagas no talão de ' + calendario().mesSeg.toLowerCase() + '.', ''];
    out.push('LINHAS DE HORAS (calculado a partir dos turnos vs talão)');
    if (!linhas.length) out.push('Sem linhas calculadas neste mês.');
    linhas.forEach((l) => {
      const id = l.codigo + '|' + l.pct, manual = t[id] || {}, auto = cas.mapa[id];
      const v = (manual.valor === undefined || manual.valor === '') && auto ? { horas: auto.horas, valor: auto.valor } : manual;
      let estado = 'por verificar';
      if (v.valor !== undefined && v.valor !== '') {
        const dv = Number(v.valor) - l.valor, dh = v.horas === undefined || v.horas === '' ? null : Number(v.horas) - l.horas;
        estado = Math.abs(dv) <= 0.05 && (dh == null || Math.abs(dh) <= 0.02) ? 'certo'
          : 'diferença: ' + [dh != null && Math.abs(dh) > 0.02 ? num(dh) + ' h' : '', Math.abs(dv) > 0.05 ? eur(dv) : ''].filter(Boolean).join(', ');
      }
      out.push('- ' + l.codigo + ' (' + l.pct + ' %): calculado ' + num(l.horas) + ' h, ' + eur(l.valor)
        + (v.valor !== undefined && v.valor !== '' ? '; talão ' + num(Number(v.horas || 0)) + ' h, ' + eur(Number(v.valor)) : '') + ' — ' + estado);
    });
    cas.sobra.forEach((x) => out.push('- ' + x.codigo + ': talão ' + num(x.horas) + ' h, ' + eur(x.valor) + ' — sem turno marcado que o explique'));
    out.push('', 'DESCONTOS (incidência, % impressa, % real, diferença)');
    const desc = linhasDesconto(k).filter((l) => U.verificarDesconto(l).estado !== 'vazio');
    if (!desc.length) out.push('Sem linhas de desconto registadas.');
    desc.forEach((l) => {
      const v = U.verificarDesconto(l);
      out.push('- ' + (l.descricao || ROTULOS_DESCONTO[l.tipo]) + (l.periodo ? ' (' + l.periodo + ')' : '')
        + ': incidência ' + eur(Number(l.incidencia) || 0) + ', % impressa ' + (l.pct === '' ? '—' : pctFmt(Number(l.pct)))
        + ', desconto ' + eur(Number(l.desconto) || 0)
        + (v.pctReal != null ? ', % real ' + pctFmt(v.pctReal, 1) + ', diferença ' + eur(v.diferenca) : '')
        + ' — ' + (v.estado === 'rever' ? 'A REVER: peço o desglose desta linha (inclui regularização de meses anteriores?)' : v.estado));
    });
    out.push('', 'Gerado pela app Talão Claro a partir dos turnos marcados. Ferramenta de apoio, não é documento oficial.');
    return out.join('\n');
  }
  let propostas = null;
  function renderComparar() {
    const el = $('#tab-comparar'), r = calc(), k = chaveMes();
    const t = S.talao[k] || {};
    const linhas = [...r.linhasAcresc, ...r.linhasExtra];
    const doPDF = (S.talaoLinhas || {})[k] || [];
    const vh = r.valorHora && (r.valorHora.valor || r.valorHora);
    const cas = I.casar(linhas, doPDF, typeof vh === 'number' ? vh : 0);
    const nDias = Object.keys(mesAtual().dias).filter((d) => { const x = mesAtual().dias[d]; return [x.t1, x.t2].some((s) => s && !R.AUSENCIAS.some((a) => a.codigo === s.codigo)); }).length;
    const ext = doPDF.length && nDias ? proporExtras(k) : null; propostas = ext;
    let verif = 0, dif = 0;
    const rows = linhas.map((l) => {
      const id = l.codigo + '|' + l.pct, manual = t[id] || {};
      const auto = cas.mapa[id], usaAuto = (manual.valor === undefined || manual.valor === '') && auto;
      const v = usaAuto ? { horas: auto.horas, valor: auto.valor } : manual;
      let res = '<span class="muted small">—</span>';
      if (v.valor !== undefined && v.valor !== '' && isFinite(Number(v.valor))) {
        verif++;
        const dv = Number(v.valor) - l.valor;
        const dh = v.horas === undefined || v.horas === '' || !isFinite(Number(v.horas)) ? null : Number(v.horas) - l.horas;
        const okValor = Math.abs(dv) <= 0.05, okHoras = dh == null || Math.abs(dh) <= 0.02;
        if (okValor && okHoras) res = '<span class="dif ok">Certo</span>';
        else {
          dif++;
          res = '<span class="dif ko">' + [!okHoras ? (dh > 0 ? '+' : '') + num(dh) + ' h' : '', !okValor ? (dv > 0 ? '+' : '') + eur(dv) : ''].filter(Boolean).join('<br>') + '</span>';
        }
      }
      return `<tr data-id="${esc(id)}"><td>${esc(l.codigo)} <span class="muted small">${l.pct} %</span>${usaAuto ? '<br><span class="tag">do PDF</span>' : ''}</td>
        <td class="n">${num(l.horas)} h<br><strong>${eur(l.valor)}</strong></td>
        <td class="cmp"><input inputmode="decimal" aria-label="Horas no talão: ${esc(l.codigo)}" data-c="horas" value="${esc(U.fmtCampo(v.horas))}" placeholder="horas"></td>
        <td class="cmp"><input inputmode="decimal" aria-label="Valor no talão: ${esc(l.codigo)}" data-c="valor" value="${esc(U.fmtCampo(v.valor))}" placeholder="€"></td>
        <td class="n">${res}</td></tr>`;
    }).join('');
    const sobra = cas.sobra.length ? `<div class="card aviso small"><strong>Linhas do talão que os seus turnos não explicam:</strong>
      <ul>${cas.sobra.map((x) => `<li>${esc(x.codigo)}: ${num(x.horas)} h, ${eur(x.valor)}</li>`).join('')}</ul>
      Pode faltar marcar um turno ou um "Extra", ou ser uma correção de outro mês.</div>` : '';
    const ok = '<span class="estado ok" aria-label="feito">✓</span>', pend = (n) => `<span class="estado">${n}</span>`;
    // Passo 1: talão
    const p1 = doPDF.length
      ? `<li class="feito">${ok}<div><strong>Talão de ${esc(calendario().mesSeg)}</strong><span>${doPDF.length} linha(s) de horas lidas do PDF.</span>
          <div class="acoes mini"><label class="btn sec mini-btn btn-ficheiro">Trocar talão<input type="file" accept="application/pdf,.pdf" data-imp="talao" aria-label="Trocar talão (PDF)"></label><button class="btn sec mini-btn" data-acao="esquecer-talao">Esquecer</button></div></div></li>`
      : `<li>${pend(1)}<div><strong>Carregue o talão de ${esc(calendario().mesSeg)}</strong><span>O PDF que recebe por email. A app lê as horas pagas.</span>${cartaoImportar('talao')}</div></li>`;
    // Passo 2: horário
    const p2 = nDias
      ? `<li class="feito">${ok}<div><strong>Horário de ${esc(nomeMes().toLowerCase())}</strong><span>${nDias} dia(s) com turnos marcados.</span>
          <div class="acoes mini"><button class="btn sec mini-btn" data-acao="ir-mes">Ver os dias</button><label class="btn sec mini-btn btn-ficheiro">Carregar outro<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/pdf,.pdf" data-imp="horario" aria-label="Carregar outro horário"></label></div></div></li>`
      : `<li>${pend(2)}<div><strong>Junte o horário de ${esc(nomeMes().toLowerCase())}</strong><span>Carregue o Excel ou PDF do programa de horários, ou marque os turnos à mão.</span>
          <div class="acoes mini"><label class="btn mini-btn btn-ficheiro">Carregar horário<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/pdf,.pdf" data-imp="horario" aria-label="Carregar horário"></label><button class="btn sec mini-btn" data-acao="ir-mes">Marcar à mão</button></div></div></li>`;
    // Passo 3: extraordinário
    let p3 = '';
    if (doPDF.length && nDias) {
      if (!ext) p3 = `<li class="feito">${ok}<div><strong>Trabalho extraordinário</strong><span>Este talão não tem horas extra.</span></div></li>`;
      else if (ext.estado === 'confere') p3 = `<li class="feito">${ok}<div><strong>Trabalho extraordinário</strong><span>Os turnos marcados como extra batem com o talão.</span></div></li>`;
      else if (ext.estado === 'proposta') p3 = `<li class="atencao">${pend(3)}<div><strong>Que turnos foram extra?</strong><span>O talão paga ${num(ext.alvo)} h de extraordinário. ${ext.sol.length === 1 ? 'Esta combinação bate certo:' : 'Estas combinações batem certo; escolha a sua:'}</span>
          ${ext.sol.map((g, i) => `<button class="btn ${i ? 'sec' : ''} proposta" data-acao="aplicar-extra" data-i="${i}">Marcar como extra: ${g.map((c) => { const [, mm, dd] = c.d.split('-').map(Number); const dia = new Date(Number(c.d.slice(0, 4)), mm - 1, dd).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric' }); return `${esc(c.codigo)} de ${esc(dia)}${c.dds ? ' (dia de descanso)' : ''}`; }).join(' e ')}</button>`).join('')}
          <span class="small muted">Confirme no seu horário. Pode sempre corrigir no separador Mês.</span></div></li>`;
      else p3 = `<li class="atencao">${pend(3)}<div><strong>Que turnos foram extra?</strong><span>O talão paga ${num(ext.alvo)} h de extraordinário, mas nenhuma combinação dos turnos marcados bate certo. Marque-os à mão no separador Mês ou confirme se falta algum turno.</span><div class="acoes mini"><button class="btn sec mini-btn" data-acao="ir-mes">Abrir o mês</button></div></div></li>`;
    }
    // Passo 4: veredicto
    let p4 = '';
    if (doPDF.length && nDias && linhas.length && !(ext && ext.estado === 'proposta')) {
      const tudo = verif && !dif && !cas.sobra.length;
      p4 = `<div class="veredicto ${tudo ? 'ok' : 'ko'}" role="status">${tudo
        ? `<strong>O seu talão está certo.</strong><span>As ${verif} linhas de horas batem com os turnos de ${esc(nomeMes().toLowerCase())}.</span>`
        : `<strong>${dif + cas.sobra.length} diferença(s) a confirmar.</strong><span>Veja abaixo linha a linha. Se depois de rever os turnos se mantiver, leve esta página aos recursos humanos.</span>`}</div>`;
    }
    const detalhe = linhas.length ? `<details class="linhas" ${dif || cas.sobra.length || !doPDF.length ? 'open' : ''}><summary>Linha a linha</summary>
        <p class="small muted">Valores do PDF preenchidos automaticamente; pode corrigi-los à mão. Diferenças até 5 cêntimos são arredondamentos.</p>
        <div class="tabwrap"><table><thead><tr><th>Linha</th><th class="n">Calculado</th><th>Talão: horas</th><th>Talão: valor</th><th class="n">Resultado</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${sobra}</details>` : '';
    el.innerHTML = `<h2 class="titulo-pag">Verificar o talão</h2>
      ${ponte(true)}
      ${p4}
      <ol class="passos">${p1}${p2}${p3}</ol>
      ${detalhe}
      ${renderDescontos(k)}
      <p class="small muted">Falta alguma linha? Se a correção ao horário foi feita depois da data de fecho, aparece no talão seguinte.</p>`;
  }
  $('#tab-comparar').addEventListener('change', (e) => {
    const k = chaveMes(), foco = guardarFoco();
    const c = e.target.dataset.c, d = e.target.dataset.d;
    if (c) {
      const p = lerNumero(e.target, { min: 0, max: 100000, rotulo: c === 'horas' ? 'Horas no talão' : 'Valor no talão' });
      if (!p) return;
      const id = e.target.closest('tr').dataset.id;
      S.talao[k] = S.talao[k] || {}; S.talao[k][id] = S.talao[k][id] || {};
      if (p.vazio) delete S.talao[k][id][c]; else S.talao[k][id][c] = p.valor;
      guardar(); renderComparar(); aplicarEstilos($('#tab-comparar')); restaurarFoco(foco); return;
    }
    if (d) {
      // materializar as linhas preset na primeira edição
      if (!S.descontos[k] || !S.descontos[k].length) {
        S.descontos[k] = DESCONTOS_PRESET.map((tipo) => ({ tipo, descricao: '', periodo: '', incidencia: '', pct: '', desconto: '', origem: 'manual' }));
      }
      const i = Number(e.target.closest('tr').dataset.desc), linha = S.descontos[k][i];
      if (!linha) return;
      if (d === 'tipo') linha.tipo = e.target.value;
      else if (d === 'periodo') {
        const v = e.target.value.trim();
        if (v && !/^\d{2}\/(0[1-9]|1[0-2])$/.test(v)) { erroCampo(e.target, 'Período: use ano/mês como no talão, por exemplo 26/11.'); return; }
        linha.periodo = v;
      } else {
        const p = lerNumero(e.target, { min: 0, max: d === 'pct' ? 100 : 1000000, rotulo: d === 'pct' ? 'Percentagem impressa' : d === 'incidencia' ? 'Incidência' : 'Desconto' });
        if (!p) return;
        linha[d] = p.vazio ? '' : p.valor;
      }
      guardar(); renderComparar(); aplicarEstilos($('#tab-comparar')); restaurarFoco(foco);
    }
  });

  // ---------- Perfil ----------
  function camposPorConfirmar() {
    const p = S.perfil, c = p.confirmado || {}, falta = [];
    if (!p.tabela || !c.tabela) falta.push(['p-tabela', 'a tabela salarial']);
    if (!p.categoria || !c.categoria) falta.push(['p-cat', 'a categoria']);
    if (p.escalao === '' || p.escalao == null || !c.escalao) falta.push(['p-esc', 'o escalão/posição']);
    if (!p.irsTabela || p.irsDependentes === '' || !c.irs) falta.push(['p-irst', 'a situação para o IRS e os dependentes']);
    if (p.ssPct === '' || !c.ss) falta.push(['p-ss', 'a percentagem da Segurança Social']);
    if (!c.adse || (p.adse && p.adsePct === '')) falta.push(['p-adse', 'se desconta para a ADSE (e a percentagem)']);
    if (!c.sindicato || (p.sindicato && p.sindicatoPct === '')) falta.push(['p-sind-op', 'se paga quota sindical (e a percentagem)']);
    if (p.subsidioDia === '' || !c.subsidio) falta.push(['p-sub', 'o subsídio de refeição por dia (pode ser 0)']);
    if (!p.turnos.some(turnoValido)) falta.push([null, 'pelo menos um turno do seu serviço']);
    else if (p.turnos.some((t) => t.exemplo) && !c.turnos) falta.push(['p-conf-turnos', 'confirmar ou ajustar os turnos de exemplo']);
    return falta;
  }
  function renderPerfil() {
    const foco = guardarFoco();
    const el = $('#tab-perfil'), p = S.perfil;
    const tab = p.tabela ? R.TABELAS[p.tabela] : null;
    const cats = tab ? Object.keys(tab.categorias) : [];
    const escs = p.categoria && tab && tab.categorias[p.categoria] ? Object.keys(tab.categorias[p.categoria].escaloes) : [];
    const vh = M.valorHora(p), inicio = !p.configurado;
    const iht = !!(tab && p.categoria && tab.categorias[p.categoria] && tab.categorias[p.categoria].horas === 41);
    const falta = camposPorConfirmar();
    const dupCodigos = p.turnos.map((t) => t.codigo).filter((c, i, a) => c && a.indexOf(c) !== i);
    const opcaoVazia = (sel) => `<option value="" ${sel ? '' : 'selected'}>— Escolha —</option>`;
    el.innerHTML = `${inicio ? `<div class="card info"><h2 class="mt0">Vamos configurar o seu perfil</h2>
        <p class="small">A app precisa da sua categoria, do escalão e da situação para o IRS. Está tudo no talão de vencimento. Os campos começam vazios de propósito: nada é assumido por si.</p></div>${cartaoImportar('inicio')}` :
        `<h2>O seu perfil</h2><p class="small muted">Fica guardado só neste dispositivo. Os dados estão no seu talão.</p>`}
      ${inicio && falta.length ? `<div class="card aviso small"><strong>Por confirmar:</strong> ${falta.map((f) => esc(f[1])).join('; ')}.</div>` : ''}
      <div class="card">
        <label for="p-tabela">Tabela salarial</label>
        <select id="p-tabela" data-p="tabela">${opcaoVazia(p.tabela)}${Object.entries(R.TABELAS).map(([k, t]) => `<option value="${k}" ${k === p.tabela ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select>
        <div class="grid2">
          <div><label for="p-cat">Categoria</label><select id="p-cat" data-p="categoria" ${tab ? '' : 'disabled'}>${opcaoVazia(p.categoria)}${cats.map((c) => `<option ${c === p.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div><label for="p-esc">${p.tabela === 'SRAP' ? 'Posição' : 'Escalão'}</label><select id="p-esc" data-p="escalao" ${escs.length ? '' : 'disabled'}>${opcaoVazia(p.escalao !== '')}${escs.map((e) => `<option value="${e}" ${String(p.escalao) === e ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
        </div>
        <label class="check"><input type="checkbox" data-p="regime40" ${p.regime40 ? 'checked' : ''} ${iht ? 'disabled' : ''}> Regime de 40 horas semanais (+30 %)</label>
        ${iht ? '<p class="small muted">Não se aplica a categorias com IHT.</p>' : ''}
        ${p.regime40 ? `<label for="p-b30">Os 30 % calculam-se sobre</label>
          <select id="p-b30" data-p="base30"><option value="rbmrc" ${p.base30 !== 'rb' ? 'selected' : ''}>Remuneração base + MRC</option><option value="rb" ${p.base30 === 'rb' ? 'selected' : ''}>Só a remuneração base</option></select>
          <p class="small muted">O suplemento conta para o valor/hora (40 h). Se o seu valor/hora no talão for diferente, use o campo manual.</p>` : ''}
        <p class="small mt10">Valor/hora: <strong>${vh ? num(vh.valor, 4) + ' €' : '—'}</strong>${vh && !vh.manual && vh.total ? ` <span class="muted">(${eur(vh.total)} × 12 ÷ (52 × ${vh.horas} h))</span>` : ''}</p>
        <label for="p-vhm">Valor/hora manual (opcional, se o seu for diferente)</label>
        <input id="p-vhm" data-p="valorHoraManual" inputmode="decimal" value="${esc(U.fmtCampo(p.valorHoraManual))}" placeholder="ex.: 15,00">
      </div>
      <div class="card">
        <div class="grid2">
          <div><label for="p-irst">Situação para o IRS</label><select id="p-irst" data-p="irsTabela">${opcaoVazia(p.irsTabela)}${Object.entries(R.IRS_TABELAS).map(([k, t]) => `<option value="${k}" ${p.irsTabela === k ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></div>
          <div><label for="p-dep">N.º de dependentes</label><input id="p-dep" data-p="irsDependentes" inputmode="numeric" value="${esc(p.irsDependentes)}" placeholder="ex.: 0"></div>
        </div>
        ${vh && vh.total && p.irsTabela ? (() => { const rr = R.retencaoIRS(vh.total, p.irsTabela, Number(p.irsDependentes) || 0), v = Math.floor(rr.valor); return `<p class="small mt8">Taxa de IRS mensal calculada: <strong>${pctFmt(v / vh.total * 100)}</strong> (${eur(v)} sobre ${eur(vh.total)}). <span class="muted">Confirme com a "Taxa IRS Mensal" do seu talão; se for diferente, reveja a situação e os dependentes.</span></p>`; })() : ''}
        <p class="small muted">Está no fundo do talão: "SITUAÇÃO: Casado/Não casado · N.D. (dependentes) · TIT. (titulares)". Casado com 2 titulares usa a primeira opção. Situações de deficiência ainda não estão incluídas.</p>
        <label for="p-ss">Segurança Social (%)</label><input id="p-ss" data-p="ssPct" inputmode="decimal" value="${esc(U.fmtCampo(p.ssPct))}" placeholder="ex.: 11">
        <div class="grid2">
          <div><label for="p-adse">Desconto para a ADSE</label><select id="p-adse" data-p="adseOp">${opcaoVazia(p.confirmado && p.confirmado.adse)}<option value="sim" ${p.confirmado && p.confirmado.adse && p.adse ? 'selected' : ''}>Sim</option><option value="nao" ${p.confirmado && p.confirmado.adse && !p.adse ? 'selected' : ''}>Não</option></select></div>
          <div>${p.adse ? `<label for="p-adsep">ADSE (%)</label><input id="p-adsep" data-p="adsePct" inputmode="decimal" value="${esc(U.fmtCampo(p.adsePct))}" placeholder="ex.: 3,5">` : ''}</div>
        </div>
        <div class="grid2">
          <div><label for="p-sind-op">Quota sindical</label><select id="p-sind-op" data-p="sindicatoOp">${opcaoVazia(p.confirmado && p.confirmado.sindicato)}<option value="sim" ${p.confirmado && p.confirmado.sindicato && p.sindicato ? 'selected' : ''}>Sim</option><option value="nao" ${p.confirmado && p.confirmado.sindicato && !p.sindicato ? 'selected' : ''}>Não</option></select></div>
          <div>${p.sindicato ? `<label for="p-sind">Quota sindical (%)</label><input id="p-sind" data-p="sindicatoPct" inputmode="decimal" value="${esc(U.fmtCampo(p.sindicatoPct))}" placeholder="ex.: 1">` : ''}</div>
        </div>
        <label for="p-sub">Subsídio de refeição por dia (€)</label>
        <input id="p-sub" data-p="subsidioDia" inputmode="decimal" value="${esc(U.fmtCampo(p.subsidioDia))}" placeholder="ex.: 6,15">
      </div>
      <div class="card">
        <h3 class="mt0">Calendário de pagamento</h3>
        <div class="grid2">
          <div><label for="p-pag">Dia de pagamento</label><input id="p-pag" data-p="diaPagamento" inputmode="numeric" value="${esc(p.diaPagamento)}" placeholder="ex.: 21"></div>
          <div><label for="p-fec">Fecho da realização (dia)</label><input id="p-fec" data-p="diaFecho" inputmode="numeric" value="${esc(p.diaFecho)}" placeholder="ex.: 15"></div>
        </div>
        <p class="small muted">Opcional. Pergunte aos recursos humanos o dia em que recebe e até que dia tem de estar fechada a realização do mês anterior. O trabalho de um mês é pago no mês seguinte.</p>
      </div>
      <div class="card">
        <h3 class="mt0">Feriado municipal</h3>
        <div class="grid2">
          <div><label for="p-mund">Dia (DD-MM)</label><input id="p-mund" data-m="data" value="${esc(p.municipal.data ? p.municipal.data.split('-').reverse().join('-') : '')}" placeholder="ex.: 13-06"></div>
          <div><label for="p-munn">Concelho</label><input id="p-munn" data-m="nome" value="${esc(p.municipal.nome)}" placeholder="ex.: Lisboa"></div>
        </div>
      </div>
      <div class="card">
        <h3 class="mt0">Turnos do seu serviço</h3>
        <p class="small muted">Indique os turnos que faz, com o código que usa no seu horário e as horas de início e fim. Se o fim for antes do início (uma noite), a app percebe que termina no dia seguinte.</p>
        ${p.turnos.length ? '' : '<p class="small dif ko">Ainda não tem turnos. Adicione pelo menos um.</p>'}
        ${dupCodigos.length ? `<p class="small dif ko">Códigos repetidos: ${dupCodigos.map(esc).join(', ')}. Cada código só pode aparecer uma vez; corrija ou apague o duplicado.</p>` : ''}
        ${p.turnos.some((t) => t.exemplo) ? `<p class="small exemplo-nota">Os turnos marcados como <span class="tag ex">exemplo</span> são só um ponto de partida. Ajuste-os aos do seu serviço, apague os que não usa ou carregue o seu horário para os preencher.</p>
        <label class="check"><input type="checkbox" id="p-conf-turnos" data-p="confirmarTurnos" ${p.confirmado && p.confirmado.turnos ? 'checked' : ''}> Confirmo que estes turnos correspondem ao meu serviço</label>` : ''}
        <div class="tabwrap"><table><thead><tr><th>Código</th><th>Início</th><th>Fim</th><th></th></tr></thead><tbody>
          ${p.turnos.map((t, i) => { const dur = U.duracaoTurnoMin(t.inicio, t.fim); return `<tr data-i="${i}"><td><input data-t="codigo" value="${esc(t.codigo)}" aria-label="Código do turno ${i + 1}" placeholder="ex.: M">${t.exemplo ? ' <span class="tag ex">exemplo</span>' : ''}${dur != null && dur > 16 * 60 ? `<br><span class="small dif ko">Dura ${num(dur / 60, 1)} h${dur >= 24 * 60 ? ' (início = fim)' : ''}: confirme as horas.</span>` : ''}</td><td><input type="time" data-t="inicio" value="${esc(t.inicio)}" aria-label="Início do turno ${esc(t.codigo || i + 1)}"></td><td><input type="time" data-t="fim" value="${esc(t.fim)}" aria-label="Fim do turno ${esc(t.codigo || i + 1)}"></td><td><button class="btn perigo" data-acao="rm-turno" aria-label="Remover turno ${esc(t.codigo || i + 1)}">×</button></td></tr>`; }).join('')}
        </tbody></table></div>
        <div class="acoes"><button class="btn sec" data-acao="add-turno">Adicionar turno</button></div>
      </div>
      ${inicio ? `<div class="acoes fixo"><button class="btn" data-acao="comecar">Guardar e começar</button></div>
        <p class="small muted">Pode alterar estes dados mais tarde no separador Perfil.</p>` : ''}
      <div class="card">
        <h3 class="mt0">Os seus dados</h3>
        <p class="small muted">Nada sai deste dispositivo. Pode guardar uma cópia num ficheiro para mudar de telemóvel. A cópia contém os seus dados salariais: guarde-a em local seguro.</p>
        <p class="small muted" id="estado-armazenamento">${esc(textoPersistencia())}</p>
        ${cartaoBackup()}
        <div class="acoes">
          <button class="btn sec" data-acao="exportar">Exportar cópia</button>
          <label class="btn sec btn-ficheiro">Importar cópia<input type="file" accept="application/json,.json" data-acao="importar"></label>
          ${temBackupImportacao() ? '<button class="btn sec" data-acao="desfazer-importacao">Desfazer última importação</button>' : ''}
          <button class="btn perigo" data-acao="apagar">Apagar todos os dados</button>
        </div>
        <details class="ajuda"><summary class="small">Instalar a app no telemóvel</summary>
          <p class="small"><strong>Android (Chrome):</strong> menu ⋮ → "Adicionar ao ecrã principal" / "Instalar app".</p>
          <p class="small"><strong>iPhone (Safari):</strong> botão Partilhar → "Adicionar ao ecrã principal".</p>
          <p class="small">Instalada, abre sem internet e os dados ficam no telemóvel. Exporte uma cópia de vez em quando: apagar os dados do navegador apaga também os da app.</p>
          <div class="acoes mini"><button class="btn sec mini-btn" data-acao="instalar-pwa">Instalar agora</button></div>
        </details>
      </div>`;
    aplicarEstilos(el);
    restaurarFoco(foco);
  }
  function temBackupImportacao() {
    try {
      const raw = localStorage.getItem(CHAVE_BACKUP);
      if (!raw) return false;
      const b = JSON.parse(raw);
      if (!b || !b.quando || Date.now() - new Date(b.quando).getTime() > 7 * 86400000) { localStorage.removeItem(CHAVE_BACKUP); return false; }
      return true;
    } catch (_) { return false; }
  }
  $('#tab-perfil').addEventListener('change', async (e) => {
    const p = S.perfil, t = e.target;
    p.confirmado = p.confirmado || {};
    if (t.dataset.p) {
      const k = t.dataset.p;
      if (k === 'confirmarTurnos') { p.confirmado.turnos = t.checked; guardar(); renderPerfil(); return; }
      if (k === 'adseOp' || k === 'sindicatoOp') {
        const campo = k === 'adseOp' ? 'adse' : 'sindicato';
        if (!t.value) return;
        p[campo] = t.value === 'sim'; p.confirmado[campo] = true;
        guardar(); renderPerfil(); return;
      }
      if (t.type === 'checkbox') { p[k] = t.checked; }
      else if (k === 'tabela') {
        const antes = p.categoria;
        p.tabela = t.value; p.confirmado.tabela = !!t.value;
        const cats = p.tabela ? R.TABELAS[p.tabela].categorias : {};
        if (antes && !cats[antes]) { p.categoria = ''; p.escalao = ''; p.confirmado.categoria = false; p.confirmado.escalao = false; aviso('A categoria anterior não existe nesta tabela: escolha outra'); }
        else if (p.categoria && !cats[p.categoria].escaloes[p.escalao]) { p.escalao = ''; p.confirmado.escalao = false; aviso('Escolha o escalão nesta tabela'); }
      }
      else if (k === 'categoria') {
        const escAntes = p.escalao;
        p.categoria = t.value; p.confirmado.categoria = !!t.value;
        const escs = p.categoria ? R.TABELAS[p.tabela].categorias[p.categoria].escaloes : {};
        if (escAntes !== '' && escs[escAntes]) { /* mantém o escalão: nada muda em silêncio */ }
        else if (escAntes !== '') { p.escalao = ''; p.confirmado.escalao = false; aviso('O escalão ' + escAntes + ' não existe nesta categoria: escolha o novo escalão'); }
      }
      else if (k === 'escalao') { p.escalao = t.value === '' ? '' : Number(t.value); p.confirmado.escalao = t.value !== ''; }
      else if (k === 'irsTabela') { p.irsTabela = t.value; if (t.value && p.irsDependentes !== '') p.confirmado.irs = true; }
      else if (k === 'irsDependentes') {
        const n = lerNumero(t, { min: 0, max: 15, inteiro: true, rotulo: 'Dependentes' }); if (!n) return;
        p.irsDependentes = n.vazio ? '' : n.valor;
        if (!n.vazio && p.irsTabela) p.confirmado.irs = true;
      }
      else if (['ssPct', 'adsePct', 'sindicatoPct', 'subsidioDia', 'valorHoraManual'].includes(k)) {
        const limites = { ssPct: [0, 30, 'Segurança Social'], adsePct: [0, 10, 'ADSE'], sindicatoPct: [0, 5, 'Quota sindical'], subsidioDia: [0, 50, 'Subsídio de refeição'], valorHoraManual: [0.01, 500, 'Valor/hora manual'] }[k];
        const n = lerNumero(t, { min: limites[0], max: limites[1], rotulo: limites[2] }); if (!n) return;
        p[k] = n.vazio ? '' : n.valor;
        if (k === 'ssPct') p.confirmado.ss = !n.vazio;
        if (k === 'subsidioDia') p.confirmado.subsidio = !n.vazio;
      }
      else if (k === 'diaPagamento' || k === 'diaFecho') {
        const n = lerNumero(t, { min: 1, max: 28, inteiro: true, rotulo: 'Dia' }); if (!n) return;
        p[k] = n.vazio ? '' : n.valor;
      }
      else p[k] = t.value;
      guardar(); renderPerfil(); if (p.configurado) aviso('Perfil guardado');
    } else if (t.dataset.m) {
      if (t.dataset.m === 'data') {
        const v = t.value.trim();
        if (!v) p.municipal.data = '';
        else {
          const m = v.match(/^(\d{1,2})[-/](\d{1,2})$/);
          const mmdd = m ? pad(m[2]) + '-' + pad(m[1]) : '';
          if (!m || !U.dataMunicipalValida(mmdd)) { erroCampo(t, 'Feriado municipal: use dia-mês válido, por exemplo 13-06.'); return; }
          p.municipal.data = mmdd;
        }
      } else p.municipal.nome = t.value.trim().slice(0, 40);
      guardar(); renderPerfil(); aviso('Feriado guardado');
    } else if (t.dataset.t) {
      const i = Number(t.closest('tr').dataset.i), k = t.dataset.t, v = t.value.trim();
      if (!p.turnos[i] || !['codigo', 'inicio', 'fim'].includes(k)) return;
      if (k === 'codigo') {
        if (v && !RE_COD.test(v)) { erroCampo(t, 'Código: use só letras, números e + . _ - (até 10 caracteres).'); return; }
        if (v && p.turnos.some((x, j) => j !== i && x.codigo === v)) { erroCampo(t, 'Já existe um turno com o código ' + v + '. Cada código só pode aparecer uma vez.'); return; }
      }
      if (k !== 'codigo' && v && !RE_HORA.test(v)) { erroCampo(t, 'Hora inválida: use HH:MM.'); return; }
      const antes = { ...p.turnos[i] };
      p.turnos[i][k] = v; delete p.turnos[i].exemplo;
      const dur = U.duracaoTurnoMin(p.turnos[i].inicio, p.turnos[i].fim);
      if (dur != null && dur > 16 * 60) {
        const ok = await confirmarModal('Turno muito longo',
          `<p>Este turno dura <strong>${num(dur / 60, 1)} horas</strong>${dur >= 24 * 60 ? ' (início igual ao fim conta como 24 horas)' : ''}. É mesmo assim?</p>`,
          { confirmar: 'Sim, guardar', cancelar: 'Corrigir' });
        if (!ok) { p.turnos[i] = antes; renderPerfil(); return; }
      }
      p.confirmado.turnos = true;
      guardar(); renderPerfil(); aviso('Turno guardado');
    } else if (t.dataset.acao === 'importar' && t.files[0]) {
      const f = t.files[0]; t.value = '';
      importarCopia(f);
    }
  });

  // ---------- Cópia de segurança: exportar (claro ou cifrado) e importar com revisão ----------
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function chaveCopia(senha, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  function descarregar(nome, texto, tipo) {
    const blob = new Blob([texto], { type: tipo || 'application/json' });
    const u = URL.createObjectURL(blob), l = document.createElement('a');
    l.href = u; l.download = nome; document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  async function exportarCopia() {
    const r = await abrirModal({
      titulo: 'Exportar cópia',
      corpo: `<p>A cópia contém o seu perfil, turnos e comparações — <strong>dados salariais</strong>. Guarde o ficheiro em local seguro e não o partilhe sem pensar.</p>
        <label class="check"><input type="checkbox" data-campo-modal="cifrar"> Cifrar com palavra-passe (recomendado)</label>
        <label for="exp-senha">Palavra-passe (só se cifrar)</label>
        <input id="exp-senha" type="password" data-campo-modal="senha" autocomplete="new-password">
        <label for="exp-senha2">Repita a palavra-passe</label>
        <input id="exp-senha2" type="password" data-campo-modal="senha2" autocomplete="new-password">
        <p class="small muted">Se esquecer a palavra-passe, a cópia cifrada não pode ser recuperada.</p>`,
      confirmar: 'Exportar'
    });
    if (!r) return;
    const copia = { ...S, versao: 2, exportadoEm: new Date().toISOString() };
    if (r.cifrar) {
      if (!r.senha || r.senha.length < 8) { aviso('Palavra-passe demasiado curta (mínimo 8 caracteres)'); return; }
      if (r.senha !== r.senha2) { aviso('As palavras-passe não coincidem'); return; }
      if (!crypto.subtle) { aviso('Este navegador não suporta cifragem aqui'); return; }
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const chave = await chaveCopia(r.senha, salt);
      const dados = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, new TextEncoder().encode(JSON.stringify(copia)));
      descarregar('talao-claro-copia-cifrada.json', JSON.stringify({
        talaoClaroCifrado: 1, versao: 2, exportadoEm: copia.exportadoEm,
        kdf: 'PBKDF2-SHA256-210000', cifra: 'AES-GCM-256', salt: b64(salt), iv: b64(iv), dados: b64(dados)
      }, null, 2));
    } else {
      descarregar('talao-claro-copia.json', JSON.stringify(copia, null, 2));
    }
    S.meta.ultimoBackupEm = new Date().toISOString(); guardar();
    aviso('Cópia exportada');
    if (tabAtual === 'perfil' || tabAtual === 'mes') irPara(tabAtual);
  }
  async function importarCopia(f) {
    if (f.size > 2 * 1024 * 1024) { aviso('Ficheiro demasiado grande para ser uma cópia da app'); return; }
    let s;
    try { s = JSON.parse(await f.text()); } catch (_) { aviso('Ficheiro inválido: não é uma cópia do Talão Claro'); return; }
    if (s && s.talaoClaroCifrado) {
      const r = await abrirModal({
        titulo: 'Cópia cifrada',
        corpo: '<p>Esta cópia está cifrada. Indique a palavra-passe usada ao exportar.</p>',
        campos: '<label for="imp-senha">Palavra-passe</label><input id="imp-senha" type="password" data-campo-modal="senha" autocomplete="current-password">',
        confirmar: 'Decifrar'
      });
      if (!r) return;
      try {
        const chave = await chaveCopia(r.senha || '', deB64(s.salt));
        const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(s.iv) }, chave, deB64(s.dados));
        s = JSON.parse(new TextDecoder().decode(claro));
      } catch (_) { aviso('Palavra-passe errada ou ficheiro danificado'); return; }
    }
    if (!s || typeof s !== 'object' || !s.perfil) { aviso('Ficheiro inválido: não é uma cópia do Talão Claro'); return; }
    const novo = U.resumoEstado(s), atual = U.resumoEstado(S);
    const versaoOk = s.versao === 2 || s.versao === 1;
    const ok = await confirmarModal('Importar cópia?',
      `${versaoOk ? '' : '<p class="dif ko"><strong>Cópia antiga ou sem versão reconhecida.</strong> Pode faltar-lhe dados recentes; confirme com cuidado.</p>'}
       <p>A cópia${s.exportadoEm ? ' de ' + esc(String(s.exportadoEm).slice(0, 10)) : ''} contém: <strong>${novo.meses} mês(es) com turnos (${novo.dias} dias)</strong>, ${novo.taloes} talão(ões) importado(s), ${novo.descontos} linha(s) de desconto. Perfil: ${esc(novo.perfil)}.</p>
       <p>Vai <strong>substituir</strong> os dados atuais (${atual.meses} mês(es), ${atual.dias} dias). Os dados atuais ficam guardados neste dispositivo durante 7 dias, com opção de desfazer no Perfil.</p>`,
      { confirmar: 'Substituir os meus dados', perigo: true });
    if (!ok) return;
    try { localStorage.setItem(CHAVE_BACKUP, JSON.stringify({ quando: new Date().toISOString(), estado: S })); } catch (_) {}
    S = limparEstado(s); guardar(); arrancar();
    aviso('Cópia importada. Pode desfazer no Perfil durante 7 dias.');
  }
  async function desfazerImportacao() {
    let b;
    try { b = JSON.parse(localStorage.getItem(CHAVE_BACKUP)); } catch (_) {}
    if (!b || !b.estado) { aviso('Não há importação para desfazer'); return; }
    const ok = await confirmarModal('Desfazer importação?',
      '<p>Volta aos dados que tinha antes da última importação de cópia. Os dados importados são descartados.</p>',
      { confirmar: 'Desfazer', perigo: true });
    if (!ok) return;
    S = limparEstado(b.estado);
    try { localStorage.removeItem(CHAVE_BACKUP); } catch (_) {}
    guardar(); arrancar(); aviso('Importação desfeita');
  }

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
    if (qual === 'talao') return `<div class="card importar"><div class="imp-tiles um">${talao}</div><p class="small muted mt10">Carregue o PDF do talão e a app preenche as horas e os valores para comparar.</p>${priv}</div>`;
    return `<div class="card importar">
      ${qual === 'inicio' ? '<h3>Preencha a partir dos seus ficheiros</h3><p class="small muted">O talão preenche o perfil; o horário, os turnos e os dias do mês. Depois só tem de confirmar.</p>' : ''}
      <div class="imp-tiles">${talao}${qual === 'talao' ? '' : horario}</div>
      ${ajuda}${priv}</div>`;
  }
  let rev = null; // revisão em curso
  let focoAntes = null;
  function fecharRevisao() { rev = null; const r = $('#revisao'); r.hidden = true; r.innerHTML = ''; document.body.classList.remove('com-revisao'); if (focoAntes && document.contains(focoAntes)) focoAntes.focus(); focoAntes = null; }
  function abrirRevisao(html) {
    const r = $('#revisao'); if (r.hidden) focoAntes = document.activeElement; r.innerHTML = `<div class="painel">${html}</div>`; r.hidden = false; document.body.classList.add('com-revisao');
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
  document.addEventListener('change', (e) => {
    const tipo = e.target.dataset && e.target.dataset.imp; if (!tipo || !e.target.files[0]) return;
    const f = e.target.files[0]; e.target.value = '';
    processarImportacao(f, tipo);
  });

  // Categoria e escalão a partir da remuneração base (+ MRC) do talão
  function detetarCategorias(rb, mrc) {
    if (!rb) return [];
    const alvo = { AE: rb + (mrc || 0), SRAP: rb }, out = [];
    for (const [tab, t] of Object.entries(R.TABELAS)) for (const [cat, c] of Object.entries(t.categorias)) for (const [esc_, v] of Object.entries(c.escaloes)) {
      if (Math.abs(v - alvo[tab]) < 0.02 && (tab !== 'SRAP' || !mrc)) out.push({ tabela: tab, categoria: cat, escalao: Number(esc_), total: v });
    }
    return out;
  }
  const detetarCategoria = (rb, mrc) => detetarCategorias(rb, mrc)[0] || null;
  const tabelaIRS = (irs) => !irs ? null : irs.casado ? (irs.titulares === 1 ? 'III' : 'I') : (irs.dependentes > 0 ? 'II' : 'I');
  function renderRevTalao() {
    const d = rev.d, cats = detetarCategorias(d.remBase, d.mrc), cat = cats[rev.catIdx || 0] || null, ti = tabelaIRS(d.irs);
    let taxa = '';
    if (cat && ti) {
      const pf = { ...S.perfil, ...cat, irsTabela: ti, irsDependentes: d.irs.dependentes, valorHoraManual: '' }, vh = M.valorHora(pf);
      const v = Math.floor(R.retencaoIRS(vh.total, ti, d.irs.dependentes).valor), app = v / vh.total * 100;
      if (d.taxaIRS) taxa = `<p class="small">Taxa de IRS mensal: talão <strong>${num(d.taxaIRS)} %</strong>, app <strong>${num(app)} %</strong> ${Math.abs(app - d.taxaIRS) < 0.06 ? '<span class="dif ok">Certo</span>' : '<span class="dif ko">diferente: confira a situação para o IRS</span>'}</p>`;
    }
    const grupos = {};
    d.horas.forEach((l) => { const k = l.ano + '-' + pad(l.mes); (grupos[k] = grupos[k] || []).push(l); });
    const tabelaHoras = Object.entries(grupos).map(([k, ls]) => { const [a, m] = k.split('-').map(Number); return `<p class="small mt10 mb4"><strong>Trabalho de ${esc(nomeMesN(a, m))}</strong></p>
      <div class="tabwrap"><table><thead><tr><th>Linha do talão</th><th class="n">Horas</th><th class="n">Valor</th></tr></thead><tbody>${ls.map((l) => `<tr><td>${esc(l.codigo)}</td><td class="n">${num(l.horas)}</td><td class="n">${eur(l.valor)}</td></tr>`).join('')}</tbody></table></div>`; }).join('');
    abrirRevisao(`<h2 id="rev-titulo" tabindex="-1">Confirme o que encontrei no talão</h2>
      <p class="small muted">Talão de ${d.ano && d.mes ? esc(nomeMesN(d.ano, d.mes)) : 'mês não identificado'}. Nada foi guardado ainda.</p>
      ${d.ano && d.mes ? (() => { const ks = Object.keys(grupos).sort(); const meses = ks.map((k) => { const [a, m] = k.split('-').map(Number); return nomeMesN(a, m).toLowerCase(); }); const atual = nomeMesN(d.ano, d.mes).toLowerCase();
        return `<div class="card info small"><strong>Este talão paga dois meses diferentes.</strong> O salário base é de ${esc(atual)}; ${meses.length ? `as horas (acréscimos e extraordinário) são de <strong>${meses.map(esc).join(' e ')}</strong>, e é aí que vão ficar guardadas para comparar.` : 'não tem horas de acréscimo nem extraordinário.'}</div>`; })() : ''}
      <div class="card">
        <h3 class="mt0">Perfil</h3>
        ${d.remBase ? `<p class="small">Remuneração base ${eur(d.remBase)}${d.mrc ? ` + MRC ${eur(d.mrc)}` : ''}${cat && cats.length === 1 ? ` → <strong>${esc(R.TABELAS[cat.tabela].nome)}, ${esc(cat.categoria)}, ${cat.tabela === 'SRAP' ? 'posição' : 'escalão'} ${cat.escalao}</strong>` : ''}</p>` : '<p class="small">Não encontrei a remuneração base.</p>'}
        ${cats.length > 1 ? `<p class="small dif ko"><strong>Este valor corresponde a mais do que uma categoria.</strong> Escolha a sua:</p>
          ${cats.map((c, i) => `<label class="check"><input type="radio" name="rev-cat" data-rev-op="categoria" value="${i}" ${i === (rev.catIdx || 0) ? 'checked' : ''}> ${esc(R.TABELAS[c.tabela].nome)}, ${esc(c.categoria)}, ${c.tabela === 'SRAP' ? 'posição' : 'escalão'} ${c.escalao} (${eur(c.total)})</label>`).join('')}` : ''}
        ${d.remBase && !cat ? '<p class="small dif ko">Este valor não está na tabela salarial da app. Escolha a categoria à mão ou use o valor/hora manual no perfil.</p>' : ''}
        ${d.irs ? `<p class="small">IRS: ${d.irs.casado ? 'casado' : 'não casado'}, ${d.irs.titulares} titular(es), ${d.irs.dependentes} dependente(s) → <strong>${esc(R.IRS_TABELAS[ti].nome)}</strong></p>` : '<p class="small">Não encontrei a situação para o IRS.</p>'}
        ${taxa}
        ${cat || ti ? `<label class="check"><input type="checkbox" data-rev-op="perfil" ${rev.perfil ? 'checked' : ''}> Atualizar o meu perfil com estes dados</label>` : ''}
      </div>
      <div class="card">
        <h3 class="mt0">Acréscimos e trabalho extraordinário</h3>
        ${d.outrosLinhas && d.outrosLinhas.length ? `<p class="small">Outros abonos neste talão: ${d.outrosLinhas.map((l) => `${esc(l.descricao)} ${eur(l.valor)}`).join(', ')}. Ficam registados em ${esc(nomeMesN(d.ano, d.mes).toLowerCase())} para afinar o IRS.</p>` : ''}
        ${d.horas.length ? tabelaHoras + `<label class="check"><input type="checkbox" data-rev-op="horas" ${rev.horas ? 'checked' : ''}> Guardar para comparar com os turnos que marquei</label>
          <p class="small muted">Ficam no separador Comparar do mês a que respeitam. Se ainda não marcou os turnos desse mês, marque-os ou carregue o horário.</p>` : '<p class="small">Este talão não tem linhas de acréscimos nem de trabalho extraordinário.</p>'}
      </div>
      ${d.descontos && d.descontos.length ? `<div class="card">
        <h3 class="mt0">Descontos do talão</h3>
        <div class="tabwrap"><table><thead><tr><th>Desconto</th><th class="n">Incidência</th><th class="n">% impressa</th><th class="n">Desconto</th><th>Verificação</th></tr></thead><tbody>
        ${d.descontos.map((l) => `<tr class="${l.verificacao.estado === 'rever' ? 'linha-rever' : ''}"><td>${esc(l.descricao)}<br><span class="small muted">${esc(l.periodo)}</span></td>
          <td class="n">${l.incidencia === '' ? '—' : eur(l.incidencia)}</td><td class="n">${l.pct === '' ? '—' : pctFmt(l.pct)}</td>
          <td class="n">${eur(l.desconto)}</td><td>${celulaVerificacao(l)}</td></tr>`).join('')}
        </tbody></table></div>
        ${d.descontos.some((l) => l.verificacao.estado === 'rever') ? '<p class="small dif ko"><strong>Há linhas que não batem com a percentagem impressa.</strong> Pode ser uma regularização de meses anteriores incluída na mesma linha, ou um erro de processamento. Peça o desglose aos recursos humanos (ver Regras).</p>' : ''}
        <label class="check"><input type="checkbox" data-rev-op="descontos" ${rev.descontos !== false ? 'checked' : ''}> Guardar os descontos para verificar em Comparar</label>
      </div>` : ''}
      ${(() => { const ks = Object.keys(grupos); const ja = ks.filter((k) => (S.talaoLinhas[k] || []).length); return ja.length ? `<p class="small dif ko">Já há linhas de talão guardadas para ${ja.map((k) => { const [a, m] = k.split('-').map(Number); return esc(nomeMesN(a, m).toLowerCase()); }).join(' e ')}: vão ser substituídas pelas deste PDF.</p>` : ''; })()}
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
        <p class="muted mt8">Para mais privacidade, pode apagar as linhas dos colegas no Excel antes de carregar.</p></div>` : ''}
      <div class="grid2"><div><label for="rev-mes">Mês</label><select id="rev-mes" data-rev-op="mes">${I.MESES.map((m, i) => `<option value="${i + 1}" ${i + 1 === rev.mes ? 'selected' : ''}>${m.charAt(0).toUpperCase() + m.slice(1)}</option>`).join('')}</select></div>
        <div><label for="rev-ano">Ano</label><input id="rev-ano" data-rev-op="ano" inputmode="numeric" value="${rev.ano}"></div></div>
      ${d.mes ? '' : '<p class="small dif ko">Não encontrei o mês no ficheiro. Confirme-o acima.</p>'}
      <div class="card">
        <h3 class="mt0">Turnos do serviço encontrados na legenda</h3>
        ${rev.turnos.length ? `<div class="tabwrap"><table><thead><tr><th>Usar</th><th>Código</th><th>Início</th><th>Fim</th></tr></thead><tbody>
          ${rev.turnos.map((t, i) => `<tr data-ti="${i}"><td><input type="checkbox" data-rev-t="usar" ${t.usar ? 'checked' : ''} aria-label="Usar ${esc(t.codigo)}"></td><td>${esc(t.codigo)}${t.juntou ? `<br><span class="muted small">noite + ${esc(t.juntou)}</span>` : ''}${existente(t) ? '<br><span class="muted small">já no perfil</span>' : ''}</td>
            <td><input type="time" data-rev-t="inicio" value="${esc(t.inicio)}" aria-label="Início"></td><td><input type="time" data-rev-t="fim" value="${esc(t.fim)}" aria-label="Fim"></td></tr>`).join('')}
        </tbody></table></div>
        <p class="small muted">Confirme as horas. Uma noite que no horário aparece partida na meia-noite (por exemplo N até às 24:00 e "D" a partir das 00:00) fica num só turno, marcado no dia em que começa.</p>
        ${(() => { const dif = rev.turnos.filter((t) => { const e = existente(t); return t.usar && e && (e.inicio !== t.inicio || e.fim !== t.fim); });
          return dif.length ? `<p class="small dif ko">Atenção: ${dif.map((t) => { const e = existente(t); return esc(t.codigo) + ' passa de ' + esc(e.inicio) + '–' + esc(e.fim) + ' para ' + esc(t.inicio) + '–' + esc(t.fim); }).join('; ')}. As horas do perfil vão ser substituídas.</p>` : ''; })()}
        ${d.duplicados && d.duplicados.length ? `<p class="small dif ko">A legenda repete os códigos ${d.duplicados.map(esc).join(', ')}: ficou a primeira definição de cada um.</p>` : ''}` : '<p class="small">O ficheiro não traz a legenda dos turnos. A app usa os turnos do seu perfil.</p>'}
      </div>
      <div class="card">
        <h3 class="mt0">${esc(nomeMesN(rev.ano, rev.mes))}</h3>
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
    if (op === 'perfil' || op === 'horas' || op === 'descontos') { rev[op] = t.checked; return; }
    if (op === 'categoria') { rev.catIdx = Number(t.value); renderRevTalao(); return; }
    if (op === 'pessoa') rev.pessoa = Number(t.value);
    else if (op === 'mes') rev.mes = Number(t.value);
    else if (op === 'ano') { const n = parseInt(t.value, 10); if (n >= 2020 && n <= 2099) rev.ano = n; }
    else if (rt) { const tt = rev.turnos[Number(t.closest('tr').dataset.ti)]; tt[rt] = rt === 'usar' ? t.checked : t.value; }
    else return;
    renderRevHorario();
  });
  $('#revisao').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rev]'); if (!b) return;
    if (!rev) { fecharRevisao(); return; }
    if (rev.tipo === 'modal') {
      const resolve = rev.resolve, querCampos = rev.campos;
      let valor = b.dataset.rev === 'confirmar';
      if (valor && querCampos) {
        valor = {};
        document.querySelectorAll('#revisao [data-campo-modal]').forEach((i) => {
          if (i.type === 'radio' && !i.checked) return;
          valor[i.dataset.campoModal] = i.type === 'checkbox' ? i.checked : i.value;
        });
      }
      fecharRevisao(); resolve(valor); return;
    }
    if (b.dataset.rev === 'cancelar') { fecharRevisao(); return; }
    if (rev.tipo === 'talao') confirmarTalao(); else if (rev.pessoa >= 0) confirmarHorario();
  });
  document.addEventListener('keydown', (e) => {
    const r = $('#revisao'); if (r.hidden) return;
    if (e.key === 'Escape') { const r = rev; fecharRevisao(); if (r && r.tipo === 'modal') r.resolve(null); return; }
    if (e.key === 'Tab') { // manter o foco dentro da janela de revisão
      const f = Array.from(r.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return; const pri = f[0], ult = f[f.length - 1];
      if (e.shiftKey && document.activeElement === pri) { e.preventDefault(); ult.focus(); } else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); pri.focus(); }
    }
  });
  function confirmarTalao() {
    const d = rev.d, cats = detetarCategorias(d.remBase, d.mrc), cat = cats[rev.catIdx || 0] || null, ti = tabelaIRS(d.irs);
    if (rev.perfil) {
      S.perfil.confirmado = S.perfil.confirmado || {};
      if (cat) { Object.assign(S.perfil, { tabela: cat.tabela, categoria: cat.categoria, escalao: cat.escalao });
        S.perfil.confirmado.tabela = S.perfil.confirmado.categoria = S.perfil.confirmado.escalao = true; }
      if (ti) { Object.assign(S.perfil, { irsTabela: ti, irsDependentes: d.irs.dependentes }); S.perfil.confirmado.irs = true; }
    }
    if (rev.descontos !== false && d.descontos && d.descontos.length && d.ano && d.mes) {
      const kt = d.ano + '-' + pad(d.mes);
      const manuais = ((S.descontos || {})[kt] || []).filter((l) => l.origem !== 'pdf');
      S.descontos[kt] = [...d.descontos.map((l) => ({ tipo: l.tipo, descricao: l.descricao, periodo: l.periodo, incidencia: l.incidencia, pct: l.pct, desconto: l.desconto, origem: 'pdf' })), ...manuais];
    }
    let destino = null;
    if (d.ano && d.mes) { const kt = d.ano + '-' + pad(d.mes); S.meses[kt] = S.meses[kt] || { dias: {} }; if (d.outros) S.meses[kt].outros = d.outros; else delete S.meses[kt].outros; }
    if (rev.horas && d.horas.length) {
      S.talaoLinhas = S.talaoLinhas || {};
      const grupos = {};
      d.horas.forEach((l) => { const k = l.ano + '-' + pad(l.mes); (grupos[k] = grupos[k] || []).push({ codigo: l.codigo, tipo: l.tipo, horas: l.horas, valor: l.valor }); });
      Object.entries(grupos).forEach(([k, ls]) => { S.talaoLinhas[k] = ls; });
      destino = Object.keys(grupos).sort()[0];
    }
    guardar(); fecharRevisao();
    if (destino) { const [a, m] = destino.split('-').map(Number); S.atual = { ano: a, mes: m }; guardar(); }
    if (!S.perfil.configurado) { renderPerfil(); aviso('Talão lido. Confirme o perfil e carregue em "Guardar e começar".'); const b = $('[data-acao="comecar"]'); if (b) b.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (destino) { irPara('comparar'); aviso('Talão importado: horas de ' + nomeMesN(S.atual.ano, S.atual.mes).toLowerCase()); }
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
    S.perfil.confirmado = S.perfil.confirmado || {}; S.perfil.confirmado.turnos = true;
    guardar(); fecharRevisao();
    if (!S.perfil.configurado) { renderPerfil(); aviso('Horário importado. Termine o perfil e carregue em "Guardar e começar".'); return; }
    irPara('comparar'); aviso('Horário importado');
  }

  // ---------- Regras ----------
  function renderRegras() {
    const pf = S.perfil, fe = Number(pf.diaFecho) || 15, pg = Number(pf.diaPagamento) || 21, ex = !(pf.diaFecho && pf.diaPagamento);
    $('#tab-regras').innerHTML = `<h2>Como se calcula</h2>
      <div class="card disclaimer-card"><h3 class="mt0">Aviso importante — leia antes de utilizar</h3>
        <p class="small"><strong>O Talão Claro é uma ferramenta pessoal de estimativa e verificação. Não é uma aplicação oficial</strong>, não está ligado à sua instituição, aos Recursos Humanos, à Autoridade Tributária, à Segurança Social ou à ADSE, e <strong>não substitui o talão de vencimento oficial</strong>.</p>
        <p class="small">Os valores apresentados são estimativas calculadas a partir dos dados introduzidos e das tabelas e regras incluídas na app. Podem existir erros de introdução, dados incompletos, regras específicas da instituição, regularizações de meses anteriores ou alterações legais ainda não refletidas. <strong>Nenhum valor deve ser assumido como garantido</strong> nem usado, por si só, para reclamar, decidir ou assumir compromissos financeiros.</p>
        <p class="small">Confirme sempre o resultado no talão oficial. Se encontrar diferenças, peça esclarecimentos aos Recursos Humanos, ao sindicato ou a um profissional qualificado. <strong>A utilização da app e as decisões tomadas com base nela são da sua exclusiva responsabilidade.</strong></p>
        <p class="small">Os dados ficam neste dispositivo/navegador. Faça cópias de segurança regulares e guarde-as em local seguro.</p></div>
      <div class="card"><h3>Que mês paga cada talão</h3>
        <ol class="linha-tempo">
          <li><strong>Trabalha durante o mês</strong><span>Por exemplo, novembro: noites, fins de semana, extras.</span></li>
          <li><strong>A realização fecha no dia ${fe} do mês seguinte</strong><span>O que estiver registado até ${fe} de dezembro entra; correções depois passam para o talão seguinte.</span></li>
          <li><strong>Recebe no dia ${pg}, no talão de dezembro</strong><span>Esse talão traz o salário base de dezembro e as horas de novembro.</span></li>
        </ol>
        <p class="small muted">${ex ? 'Dias de exemplo. Indique os do seu serviço no perfil (calendário de pagamento).' : 'Dias do seu perfil.'} Na coluna do período do talão, as horas aparecem com o mês a que respeitam (ex.: 26/11).</p></div>
      <div class="card"><h3 class="mt0">Valor/hora</h3>
        <div class="formula">Valor/hora = (Remuneração mensal × 12) ÷ (52 × horas semanais)</div>
        <p class="small muted">No AE, a remuneração mensal é a base + MRC (36 h). Para chefes e supervisores inclui a IHT (41 h). No SRAP é a remuneração base (35 h). No regime de 40 horas soma-se o suplemento de 30 % e divide-se por 40 h.</p></div>
      <div class="card tabwrap"><h3 class="mt0">Acréscimos por trabalho normal (DL 62/79)</h3>
        <table><thead><tr><th>Dia</th><th>Horas</th><th class="n">Acréscimo</th></tr></thead><tbody>
          <tr><td>2.ª a 6.ª feira</td><td>20h–7h</td><td class="n">50 %</td></tr>
          <tr><td>Sábado</td><td>0h–7h e 13h–20h</td><td class="n">50 %</td></tr>
          <tr><td>Domingo e feriado</td><td>7h–20h</td><td class="n">50 %</td></tr>
          <tr><td>Sábado</td><td>20h–24h</td><td class="n">100 %</td></tr>
          <tr><td>Domingo e feriado</td><td>0h–7h e 20h–24h</td><td class="n">100 %</td></tr></tbody></table>
        <p class="small muted">Trabalho noturno é o prestado entre as 20h de um dia e as 7h do dia seguinte.</p></div>
      <div class="card tabwrap"><h3 class="mt0">Trabalho extraordinário (DL 62/79)</h3>
        <table><thead><tr><th>Dia</th><th>Horas</th><th class="n">1.ª hora</th><th class="n">Seguintes</th></tr></thead><tbody>
          <tr><td>2.ª a 6.ª feira</td><td>7h–20h</td><td class="n">125 %</td><td class="n">150 %</td></tr>
          <tr><td>2.ª a 6.ª feira</td><td>20h–7h</td><td class="n">175 %</td><td class="n">200 %</td></tr>
          <tr><td>Sábado</td><td>0h–7h</td><td class="n">175 %</td><td class="n">200 %</td></tr>
          <tr><td>Sábado</td><td>7h–13h</td><td class="n">125 %</td><td class="n">150 %</td></tr>
          <tr><td>Sábado</td><td>13h–20h</td><td class="n">175 %</td><td class="n">200 %</td></tr>
          <tr><td>Sábado depois das 20h, domingo, feriado, descanso semanal</td><td>0h–7h e 20h–24h</td><td class="n">225 %</td><td class="n">250 %</td></tr>
          <tr><td>Domingo, feriado, descanso semanal</td><td>7h–20h</td><td class="n">175 %</td><td class="n">200 %</td></tr></tbody></table></div>
      <div class="card"><h3 class="mt0">No talão (os nomes variam conforme a instituição)</h3>
        <ul class="small">
          <li><strong>TN DUNot</strong>: noites em dia útil (50 %).</li>
          <li><strong>TN Sáb>13 DomFer Diu</strong>: sábado à tarde, domingo e feriado de dia (50 %).</li>
          <li><strong>TN SábDomFer Not</strong>: noites de sábado, domingo e feriado (100 %).</li>
          <li><strong>E …</strong>: trabalho extraordinário, separado em 1.ª hora e horas seguintes.</li>
          <li>Acréscimos e extraordinário de um mês são pagos no vencimento do mês seguinte (no dia de pagamento habitual), desde que a realização esteja fechada até à data de fecho. A remuneração base é paga no próprio mês.</li>
          <li>O subsídio de refeição é pago adiantado no próprio mês; no mês seguinte descontam-se as faltas e as férias do mês anterior.</li>
          <li>Turnos seguidos que se sobrepõem (ex.: T + N) contam os minutos em comum uma só vez: perde-os o turno que começa depois.</li>
        </ul></div>
      <div class="card"><h3 class="mt0">IRS: como é retido</h3>
        <ul class="small">
          <li><strong>Salário:</strong> retenção mensal pela tabela de 2026 (Despacho n.º 233-A/2026): (rendimento × taxa marginal) − parcela a abater − parcela por dependente. Com 3 ou mais dependentes, a taxa marginal desce 1 ponto.</li>
          <li><strong>Acréscimos de um mês pago no seguinte:</strong> contam como rendimento do mês a que respeitam. Retém-se a diferença entre a retenção do mês com e sem os acréscimos. Por isso pagam a taxa marginal, que é mais alta do que a sua taxa mensal.</li>
          <li><strong>Trabalho suplementar:</strong> retenção autónoma a 50 % da taxa do mês em que é pago (art.º 99.º-C do Código do IRS).</li>
          <li><strong>Subsídios de férias e de Natal:</strong> retenção autónoma, separada do salário.</li>
          <li><strong>Novembro de 2026:</strong> retenções reduzidas em 50 %. Em dezembro voltam as taxas normais, e a retenção sobre os acréscimos de novembro desconta só o que foi retido nesse mês, recuperando parte da redução.</li>
          <li>A retenção é um adiantamento do imposto: o valor final acerta-se na declaração anual.</li>
        </ul></div>

      <div class="card"><h3 class="mt0">Quando a percentagem impressa não bate com o desconto</h3>
        <p class="small">Em cada linha de desconto devia verificar-se: <strong>desconto ÷ incidência = percentagem impressa</strong>. Por exemplo, 631,00 € sobre 3.168,77 € são 19,91 %. Se a divisão der outra percentagem (por exemplo, 537,00 € sobre 660,59 € são 81,3 %, e não os 22,43 % impressos), há 388,83 € por explicar nessa linha. A app marca essas linhas como <strong>A rever</strong> em Comparar.</p>
        <p class="small">Causas possíveis, da mais benigna à mais séria:</p>
        <ul class="small">
          <li><strong>Regularização de meses anteriores</strong> incluída na mesma linha, sem o dizer: por exemplo, retenção a menos num mês anterior (como a redução de novembro de 2026) recuperada agora. O desconto junta o mês atual e o acerto, mas a percentagem impressa é só a do mês.</li>
          <li><strong>Mudança de situação fiscal</strong> (dependentes, titulares, categoria/escalão) aplicada com efeitos retroativos.</li>
          <li><strong>Erro de processamento</strong> nos recursos humanos.</li>
        </ul>
        <p class="small"><strong>O que pedir aos recursos humanos:</strong> o desglose da linha por mês — quanto é do mês atual e quanto é regularização de cada mês anterior, com a incidência e a percentagem de cada parte. Leve o resumo para recursos humanos que a app gera em Comparar. Se for regularização, peça que venha discriminada nos próximos talões.</p></div>
      <div class="card"><h3 class="mt0">Tabelas e versão</h3>
        <ul class="small">
          <li>Tabela salarial: ${esc(R.TABELAS_INFO.salarial.fonte)}.</li>
          <li>IRS: ${esc(R.TABELAS_INFO.irs.fonte)}.</li>
          <li>Acréscimos e extraordinário: ${esc(R.TABELAS_INFO.acrescimos.fonte)}.</li>
          <li>Tabelas revistas em ${esc(R.TABELAS_INFO.revistoEm)}. App versão ${esc(R.VERSAO_APP)}.</li>
        </ul>
        <p class="small muted">Quando sair um novo ano de tabelas, a app avisa no Resultado se estiver a estimar meses posteriores ao ano das tabelas.</p></div>
      <div class="card"><h3 class="mt0">Privacidade e onde vivem os dados</h3>
        <ul class="small">
          <li>Os dados ficam no armazenamento local (<em>localStorage</em>) deste navegador, neste dispositivo. A app não faz pedidos à rede nem tem contas ou analítica.</li>
          <li>Esse armazenamento é por <strong>origem</strong> (domínio): se a app estiver publicada num subdomínio partilhado com outros projetos (por exemplo, <em>utilizador.github.io</em>), qualquer página desse mesmo domínio poderia, em teoria, ler estes dados. Um domínio dedicado só para o Talão Claro isola-os por completo.</li>
          <li>Exporte cópias com regularidade e guarde-as em local seguro; a opção cifrada com palavra-passe protege o ficheiro.</li>
        </ul></div>
      <p class="small muted centro mt18">Talão Claro © 2026 Dlanzas-cyber. Todos os direitos reservados.</p>`;
  }

  // ---------- Ações globais ----------
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]'); if (!b) return;
    const a = b.dataset.acao;
    if (a === 'mes-ant') mudarMes(-1);
    else if (a === 'mes-seg') mudarMes(1);
    else if (a === 'ir-hoje') { const h = new Date(); S.atual = { ano: h.getFullYear(), mes: h.getMonth() + 1 }; guardar(); irPara(tabAtual); }
    else if (a === 'ir-perfil') irPara('perfil');
    else if (a === 'comecar') {
      const falta = camposPorConfirmar();
      if (falta.length) {
        await confirmarModal('Falta confirmar',
          '<p>Para os cálculos saírem certos, confirme primeiro:</p><ul>' + falta.map((f) => '<li>' + esc(f[1]) + '</li>').join('') + '</ul>',
          { confirmar: 'Voltar ao perfil', cancelar: 'Fechar' });
        const id = falta.find((f) => f[0]);
        if (id) { const el = document.getElementById(id[0]); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } }
        return;
      }
      S.perfil.configurado = true; guardar(); document.body.classList.remove('inicio');
      verificarPersistencia(true);
      irPara('comparar'); aviso('Perfil guardado');
    }
    else if (a === 'ver-resultado') irPara('resultado');
    else if (a === 'ir-mes') irPara('mes');
    else if (a === 'aplicar-extra') {
      const g = propostas && propostas.sol && propostas.sol[Number(b.dataset.i)]; if (!g) return;
      const dias = mesAtual().dias;
      g.forEach((c) => { const r = dias[c.d] = normalizarDia(dias[c.d]); if (r && r[c.sl]) r[c.sl].extra = true; if (c.dds) r.dds = true; });
      guardar(); renderComparar(); aplicarEstilos($('#tab-comparar')); aviso('Turnos extra marcados');
    }
    else if (a === 'esquecer-talao') {
      const ok = await confirmarModal('Esquecer o talão carregado?',
        '<p>As linhas de horas e os descontos lidos do PDF deste mês são apagados. Os turnos marcados e os valores escritos à mão ficam.</p>',
        { confirmar: 'Esquecer', perigo: true });
      if (!ok) return;
      if (S.talaoLinhas) delete S.talaoLinhas[chaveMes()];
      if (S.descontos[chaveMes()]) S.descontos[chaveMes()] = S.descontos[chaveMes()].filter((l) => l.origem !== 'pdf');
      guardar(); renderComparar(); aplicarEstilos($('#tab-comparar')); aviso('Talão esquecido');
    }
    else if (a === 'add-desconto') {
      const k = chaveMes();
      if (!S.descontos[k] || !S.descontos[k].length) S.descontos[k] = linhasDesconto(k).map(({ _i, _preset, ...l }) => l);
      S.descontos[k].push({ tipo: 'outro', descricao: '', periodo: '', incidencia: '', pct: '', desconto: '', origem: 'manual' });
      guardar(); renderComparar(); aplicarEstilos($('#tab-comparar'));
    }
    else if (a === 'rm-desconto') {
      const k = chaveMes(), i = Number(b.dataset.i);
      if (!S.descontos[k] || !S.descontos[k].length) S.descontos[k] = linhasDesconto(k).map(({ _i, _preset, ...l }) => l);
      const linha = S.descontos[k][i];
      if (linha && (linha.incidencia !== '' || linha.desconto !== '')) {
        const ok = await confirmarModal('Remover esta linha de desconto?',
          `<p>${esc(linha.descricao || ROTULOS_DESCONTO[linha.tipo])}: incidência ${linha.incidencia === '' ? '—' : eur(linha.incidencia)}, desconto ${linha.desconto === '' ? '—' : eur(linha.desconto)}.</p>`,
          { confirmar: 'Remover', perigo: true });
        if (!ok) return;
      }
      S.descontos[k].splice(i, 1); guardar(); renderComparar(); aplicarEstilos($('#tab-comparar'));
    }
    else if (a === 'resumo-rh') {
      const texto = textoResumoRH();
      rev = { tipo: 'modal', resolve: () => {}, campos: false };
      abrirRevisao(`<h2 id="rev-titulo" tabindex="-1">Resumo para recursos humanos</h2>
        <p class="small muted">Copie o texto ou imprima esta página para levar à ventanilla.</p>
        <textarea id="resumo-rh-texto" class="resumo-texto" rows="16" readonly aria-label="Resumo para recursos humanos">${esc(texto)}</textarea>
        <div class="acoes"><button class="btn" data-acao="copiar-resumo">Copiar texto</button>
        <button class="btn sec" data-acao="imprimir-resumo">Imprimir</button>
        <button class="btn sec" data-rev="cancelar">Fechar</button></div>`);
    }
    else if (a === 'copiar-resumo') {
      const ta = $('#resumo-rh-texto');
      try { await navigator.clipboard.writeText(ta.value); aviso('Resumo copiado'); }
      catch (_) { ta.focus(); ta.select(); aviso('Selecione e copie o texto'); }
    }
    else if (a === 'imprimir-resumo') { document.body.classList.add('imprimir-resumo'); window.print(); setTimeout(() => document.body.classList.remove('imprimir-resumo'), 500); }
    else if (a === 'copiar-anterior') {
      const a1 = S.atual.mes === 1 ? S.atual.ano - 1 : S.atual.ano, m1 = S.atual.mes === 1 ? 12 : S.atual.mes - 1;
      const kAnt = a1 + '-' + pad(m1), ant = S.meses[kAnt];
      if (!ant || !Object.keys(ant.dias || {}).length) { aviso('O mês anterior não tem turnos marcados'); return; }
      const nAtual = Object.keys(mesAtual().dias).length;
      const ok = await confirmarModal('Copiar o mês anterior?',
        `<p>Copia os turnos de <strong>${esc(nomeMesN(a1, m1).toLowerCase())}</strong> para ${esc(nomeMes().toLowerCase())}, dia a dia (o dia 31, se existir, fica de fora quando este mês é mais curto).</p>
         ${nAtual ? `<p class="dif ko">Este mês já tem ${nAtual} dia(s) marcados: vão ser substituídos.</p>` : ''}`,
        { confirmar: 'Copiar turnos' });
      if (!ok) return;
      const nDias = new Date(S.atual.ano, S.atual.mes, 0).getDate(), dias = {};
      Object.entries(ant.dias).forEach(([data, reg]) => {
        const dia = Number(data.slice(8));
        if (dia <= nDias) dias[chaveMes() + '-' + pad(dia)] = JSON.parse(JSON.stringify(reg));
      });
      S.meses[chaveMes()] = { ...(S.meses[chaveMes()] || {}), dias };
      guardar(); renderMes(); aplicarEstilos($('#tab-mes')); aviso('Turnos copiados do mês anterior');
    }
    else if (a === 'limpar-mes') {
      const n = Object.keys(mesAtual().dias).length;
      const ok = await confirmarModal('Limpar este mês?',
        `<p>Apaga os turnos marcados em <strong>${esc(nomeMes().toLowerCase())}</strong>${n ? ` (${n} dia(s))` : ''} e os outros abonos desse mês. Não é possível desfazer.</p>`,
        { confirmar: 'Limpar o mês', perigo: true });
      if (!ok) return;
      delete S.meses[chaveMes()]; guardar(); renderMes(); aplicarEstilos($('#tab-mes')); aviso('Mês limpo');
    }
    else if (a === 'add-turno') {
      S.perfil.turnos.push({ codigo: '', inicio: '', fim: '' });
      guardar(); renderPerfil();
      const linhas = document.querySelectorAll('#tab-perfil tr[data-i] input[data-t="codigo"]');
      if (linhas.length) linhas[linhas.length - 1].focus();
    }
    else if (a === 'rm-turno') {
      const i = Number(b.closest('tr').dataset.i), t = S.perfil.turnos[i];
      if (!t) return;
      let diasUsado = 0;
      Object.values(S.meses).forEach((m) => Object.values(m.dias || {}).forEach((reg) => {
        if (M.turnosDoDia(reg).some((x) => x.codigo === t.codigo)) diasUsado++;
      }));
      if (t.codigo && diasUsado) {
        const ok = await confirmarModal('Remover o turno ' + t.codigo + '?',
          `<p>Este turno está marcado em <strong>${diasUsado} dia(s)</strong> nos seus meses. Se o remover, esses dias ficam sem turno (e a marca "Extra" perde-se). Os dias marcados não são apagados, mas deixam de contar para o cálculo.</p>`,
          { confirmar: 'Remover mesmo assim', perigo: true });
        if (!ok) return;
      }
      S.perfil.turnos.splice(i, 1); guardar(); renderPerfil(); aviso('Turno removido');
    }
    else if (a === 'exportar') exportarCopia();
    else if (a === 'desfazer-importacao') desfazerImportacao();
    else if (a === 'adiar-backup') {
      const d = new Date(); d.setDate(d.getDate() + 30);
      S.meta.adiarBackupAte = d.toISOString().slice(0, 10); guardar(); irPara(tabAtual);
    }
    else if (a === 'exportar-corrompido') {
      try { descarregar('talao-claro-dados-apartados.json', localStorage.getItem(estadoCorrompido.chave) || ''); } catch (_) {}
    }
    else if (a === 'descartar-corrompido') {
      const ok = await confirmarModal('Descartar os dados apartados?',
        '<p>O conteúdo ilegível guardado neste dispositivo é apagado de vez. Se ainda não o exportou, exporte primeiro.</p>',
        { confirmar: 'Descartar', perigo: true });
      if (!ok) return;
      try { localStorage.removeItem(estadoCorrompido.chave); } catch (_) {}
      estadoCorrompido = null; mostrarBanner();
    }
    else if (a === 'recarregar-app') {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.waiting) {
          navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
          reg.waiting.postMessage('skipWaiting');
          setTimeout(() => location.reload(), 1500);
        } else location.reload();
      } catch (_) { location.reload(); }
    }
    else if (a === 'instalar-pwa') {
      if (promptInstalar) { promptInstalar.prompt(); const r = await promptInstalar.userChoice; if (r.outcome === 'accepted') promptInstalar = null; }
      else aviso('Use o menu do navegador: "Adicionar ao ecrã principal"');
    }
    else if (a === 'apagar') {
      const ok = await confirmarModal('Apagar todos os dados?',
        '<p>Apaga perfil, turnos, comparações e descontos <strong>deste dispositivo</strong>. Não é possível desfazer. Se quer guardar uma cópia, exporte-a primeiro.</p>',
        { confirmar: 'Apagar tudo', perigo: true });
      if (!ok) return;
      try { localStorage.removeItem(CHAVE); localStorage.removeItem(CHAVE_BACKUP); localStorage.removeItem(CHAVE_ACEITE); } catch (_) {}
      S = estadoPadrao(); estadoCorrompido = null; guardarFalhou = false; mostrarBanner();
      arrancar(); aviso('Dados apagados');
    }
  });

  // Arrastar e soltar / colar ficheiros (talão, horário ou cópia)
  let promptInstalar = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); promptInstalar = e; });
  async function receberFicheiro(f) {
    if (!f) return;
    if (/\.json$/i.test(f.name) || f.type === 'application/json') { importarCopia(f); return; }
    if (/\.xlsx$/i.test(f.name)) { processarImportacao(f, 'horario'); return; }
    if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
      const r = await abrirModal({
        titulo: 'Que ficheiro é este?',
        corpo: `<p>${esc(f.name)}</p><label class="check"><input type="radio" name="tipo-ficheiro" data-campo-modal="tipo" value="talao" checked> Talão de vencimento (PDF)</label>
          <label class="check"><input type="radio" name="tipo-ficheiro" data-campo-modal="tipo" value="horario"> Horário (PDF)</label>`,
        campos: true, confirmar: 'Continuar'
      });
      if (r) processarImportacao(f, r.tipo || 'talao');
      return;
    }
    aviso('Ficheiro não reconhecido: talão/horário em PDF, horário em .xlsx ou cópia .json');
  }
  // Reutiliza o fluxo dos inputs de ficheiro
  async function processarImportacao(f, tipo) {
    aviso('A ler o ficheiro…');
    let d;
    try { d = await lerFicheiro(f, tipo); }
    catch (err) {
      const m = String(err && err.message || '');
      d = { erro: /pdf-senha/.test(m) ? 'Este PDF está protegido por palavra-passe. Guarde uma cópia sem palavra-passe e tente de novo.'
        : /pdf-invalido/.test(m) ? 'Este ficheiro não parece um PDF válido.'
        : /pdfjs-indisponivel/.test(m) ? 'Não foi possível carregar o leitor de PDF. A importação de PDF precisa da app aberta por https (versão publicada ou instalada), não a partir do ficheiro local.'
        : /nao-zip|sem-folha/.test(m) ? 'Não consegui abrir este Excel. Confirme que é um ficheiro .xlsx.'
        : /grande-demais/.test(m) ? 'Este ficheiro é demasiado grande ou complexo e não foi aberto, por segurança.'
        : 'Não consegui ler este ficheiro.' };
    }
    if (d.erro) { abrirRevisao(`<h2 id="rev-titulo" tabindex="-1">Não foi possível importar</h2><p>${esc(d.erro)}</p><div class="acoes"><button class="btn" data-rev="cancelar">Fechar</button></div>`); return; }
    if (tipo === 'talao') { rev = { tipo, d, perfil: true, horas: true, descontos: true, catIdx: 0 }; renderRevTalao(); }
    else { rev = { tipo, d, pessoa: d.pessoas.length > 1 ? -1 : 0, ano: d.ano || S.atual.ano, mes: d.mes || S.atual.mes, turnos: d.turnos.map((t) => ({ ...t, usar: true })) }; renderRevHorario(); }
  }
  ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.add('a-arrastar'); }));
  ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) document.body.classList.remove('a-arrastar'); }));
  document.addEventListener('drop', (e) => { if (!termosAceites()) return; const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) receberFicheiro(f); });
  document.addEventListener('paste', (e) => {
    const f = e.clipboardData && e.clipboardData.files && e.clipboardData.files[0];
    if (f && termosAceites() && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) receberFicheiro(f);
  });

  // Service worker com aviso de atualização
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const novo = reg.installing;
        if (!novo) return;
        novo.addEventListener('statechange', () => {
          if (novo.state === 'installed' && navigator.serviceWorker.controller) { atualizacaoPronta = true; mostrarBanner(); }
        });
      });
    }).catch(() => {});
  }
  function arrancar() {
    mostrarAceiteTermos();
    document.body.classList.toggle('inicio', !S.perfil.configurado);
    mostrarBanner();
    verificarPersistencia(false);
    irPara(S.perfil.configurado ? 'comparar' : 'perfil');
  }
  arrancar();
})();
