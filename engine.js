/* engine.js — motor de cálculo (sem acesso à rede; tudo corre no dispositivo) */
(function (root) {
  'use strict';
  const R = (typeof module !== 'undefined' && module.exports) ? require('./rules.js') : root.REGRAS;

  const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const pad = (n) => String(n).padStart(2, '0');
  const keyDia = (d) => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

  // Turnos marcados num dia: formato novo { t1: {codigo, extra}, t2: {codigo, extra} };
  // aceita também o formato antigo { normal, normal2, extra }.
  function turnosDoDia(reg) {
    if (!reg) return [];
    if (reg.t1 || reg.t2) return [reg.t1, reg.t2].filter((x) => x && x.codigo);
    const l = [];
    if (reg.normal) l.push({ codigo: reg.normal, extra: false });
    if (reg.normal2) l.push({ codigo: reg.normal2, extra: false });
    if (reg.extra) l.push({ codigo: reg.extra, extra: true });
    return l;
  }

  function valorHora(perfil) {
    const tab = R.TABELAS[perfil.tabela];
    const cat = tab && tab.categorias[perfil.categoria];
    let total = cat ? cat.escaloes[perfil.escalao] : undefined;
    let horas = cat ? cat.horas : 36;
    let det = null;
    // Regime de 40 h: suplemento de 30 % sobre a remuneração base (ou base + MRC), incluído no valor/hora
    if (perfil.regime40 && total && cat.horas !== 41) {
      const par = perfil.tabela === 'AE' && R.DETALHE_AE[perfil.categoria] ? R.DETALHE_AE[perfil.categoria][perfil.escalao] : [total, 0];
      const rb = par[0], mrc = par[1];
      const baseSup = perfil.base30 === 'rb' ? rb : rb + mrc; // por defeito: base + MRC
      const sup = Math.round(baseSup * R.REGIME40.pct) / 100;
      det = { rb, mrc, sup, baseSup };
      total = Math.round((rb + mrc + sup) * 100) / 100;
      horas = R.REGIME40.horas;
    }
    const manual = Number(perfil.valorHoraManual);
    if (isFinite(manual) && manual > 0) {
      return { valor: manual, total: total || null, horas, manual: true, regime40: det };
    }
    if (!total) return null;
    return { valor: total * 12 / (52 * horas), total, horas, manual: false, regime40: det };
  }

  // tipo de dia para acréscimos/extraordinário
  function tipoDia(d, feriadosCache, municipal) {
    const ano = d.getUTCFullYear();
    if (!feriadosCache[ano]) feriadosCache[ano] = R.feriados(ano, municipal);
    if (feriadosCache[ano][keyDia(d)]) return 'domfer';
    const dow = d.getUTCDay();
    if (dow === 0) return 'domfer';
    if (dow === 6) return 'sab';
    return 'util';
  }

  function intervalo(dataISO, turno) {
    const [a, m, d] = dataISO.split('-').map(Number);
    const base = Date.UTC(a, m - 1, d);
    let ini = hm(turno.inicio), fim = hm(turno.fim);
    if (fim <= ini) fim += 24 * 60;
    return { ini: base + ini * 60000, fim: base + fim * 60000 };
  }

  function somar(mapa, codigo, pct, minutos, extra) {
    const k = codigo + '|' + pct;
    if (!mapa[k]) mapa[k] = { codigo, pct, minutos: 0, extra };
    mapa[k].minutos += minutos;
  }

  // IRS como o processamento o faz (Despacho n.º 233-A/2026 e art.º 99.º-C do CIRS):
  // - acréscimos do mês M (pagos em M+1) contam como rendimento de M: retém-se a diferença entre a retenção
  //   de (R do mês M + acréscimos) e o que já foi retido em M;
  // - trabalho suplementar: retenção autónoma a 50 % da taxa efetiva do mês em que é pago;
  // - os montantes retidos são arredondados ao euro por defeito (como nos talões analisados).
  const chave = (a, m) => a + '-' + pad(m);
  function calcularIRS(perfil, mes, vh, A, E, opts) {
    if (!vh || !vh.total) return null;
    const tab = perfil.irsTabela || 'I', dep = Number(perfil.irsDependentes) || 0;
    const aSeg = mes.mes === 12 ? mes.ano + 1 : mes.ano, mSeg = mes.mes === 12 ? 1 : mes.mes + 1;
    const redM = R.IRS_REDUCOES[chave(mes.ano, mes.mes)] || 1, redSeg = R.IRS_REDUCOES[chave(aSeg, mSeg)] || 1;
    const outrosM = isFinite(Number(mes.outros)) ? Number(mes.outros) : 0, outrosSeg = isFinite(Number(opts.outrosSeg)) ? Number(opts.outrosSeg) : 0;
    const ret = (x) => R.retencaoIRS(x, tab, dep);

    const RM = vh.total + outrosM;
    const rM = ret(RM), retM = Math.floor(rM.valor), retidoM = Math.floor(retM * redM);
    const RT = RM + A, rT = ret(RT), retT = Math.floor(rT.valor);
    const acrescValor = A > 0 ? Math.max(0, Math.floor((retT - retidoM) * redSeg)) : 0;

    const RS = vh.total + outrosSeg, rS = ret(RS), taxaS = RS > 0 ? rS.valor / RS : 0;
    const extraValor = E > 0 ? Math.max(0, Math.floor(E * taxaS * 0.5 * redSeg)) : 0;

    return {
      tabela: tab, dependentes: dep,
      mes: { R: RM, outros: outrosM, retencao: retM, retido: retidoM, taxa: RM ? retM / RM : 0, taxaMarginal: rM.taxaMarginal, reducao: redM },
      acresc: { R: RT, retencao: retT, taxa: RT ? retT / RT : 0, taxaMarginal: rT.taxaMarginal, valor: acrescValor, reducao: redSeg, efetiva: A > 0 ? acrescValor / A : 0 },
      extra: { R: RS, outros: outrosSeg, taxaMes: taxaS, taxa: taxaS * 0.5, valor: extraValor, reducao: redSeg, efetiva: E > 0 ? extraValor / E : 0 },
      pagamento: { ano: aSeg, mes: mSeg }
    };
  }

  function calcular(perfil, mes, opts) {
    const vh = valorHora(perfil);
    const turnos = Object.create(null);
    (perfil.turnos || R.TURNOS_PADRAO).forEach((t) => { if (t && t.codigo && /^\d{2}:\d{2}$/.test(t.inicio) && /^\d{2}:\d{2}$/.test(t.fim) && !turnos[t.codigo]) turnos[t.codigo] = t; });
    const cache = {};
    const acresc = {}, extra = {}, detalhe = [];
    let diasTrabalho = 0, diasExtraUnico = 0;

    const nDias = new Date(Date.UTC(mes.ano, mes.mes, 0)).getUTCDate();
    const itens = [], linhas = {};
    for (let dia = 1; dia <= nDias; dia++) {
      const dataISO = mes.ano + '-' + pad(mes.mes) + '-' + pad(dia);
      const reg = (mes.dias && mes.dias[dataISO]) || {};
      const lst = turnosDoDia(reg);
      linhas[dataISO] = { data: dataISO, turnos: lst, partes: [], sobreposicao: 0 };
      const dds = !!reg.dds || lst.some((x) => x.codigo === 'DS');
      if (lst.some((x) => !x.extra && turnos[x.codigo])) diasTrabalho++;
      else if (lst.some((x) => x.extra && turnos[x.codigo])) diasExtraUnico++;
      lst.forEach((x) => {
        if (!turnos[x.codigo]) return;
        itens.push({ data: dataISO, tipo: x.extra ? 'extra' : 'normal', turno: turnos[x.codigo], dds: x.extra && dds, ...intervalo(dataISO, turnos[x.codigo]) });
      });
    }

    // Turnos seguidos que se sobrepõem (ex.: tarde até às 22:30 + noite desde as 22:00): os minutos em comum
    // contam uma só vez, e é o turno que começa depois que perde a sobreposição.
    itens.sort((a, b) => a.ini - b.ini || (a.tipo === 'normal' ? -1 : 1));
    const sobreposicoes = [];
    let fimAnterior = -Infinity, anterior = null;
    itens.forEach((it) => {
      it.iniEf = it.ini;
      if (it.ini < fimAnterior) {
        const corte = Math.min(it.fim, fimAnterior);
        const min = Math.round((corte - it.ini) / 60000);
        it.iniEf = corte;
        sobreposicoes.push({ data: it.data, de: anterior.turno.codigo, para: it.turno.codigo, minutos: min, ini: it.ini, fim: corte, item: it });
        linhas[it.data].sobreposicao += min;
      }
      if (it.fim > fimAnterior) { fimAnterior = it.fim; anterior = it; }
    });

    function classificar(it, t) {
      const d = new Date(t);
      if (it.tipo === 'normal') return R.acrescimo(tipoDia(d, cache, perfil.municipal), d.getUTCHours());
      let tipo = tipoDia(d, cache, perfil.municipal);
      if (tipo === 'domfer') tipo = (cache[d.getUTCFullYear()] || {})[keyDia(d)] ? 'fer' : 'domdds';
      if (it.dds && keyDia(d) === it.data && tipo !== 'fer') tipo = 'domdds';
      return R.extraordinario(tipo, d.getUTCHours(), (t - it.iniEf) < 3600000);
    }

    itens.forEach((it) => {
      const local = {}, alvo = it.tipo === 'normal' ? acresc : extra;
      // A classificação só muda nas fronteiras de hora (e no fim da 1.ª hora extra):
      // avançar por segmentos em vez de minuto a minuto dá o mesmo resultado, muito mais depressa.
      for (let t = it.iniEf; t < it.fim;) {
        let segFim = Math.min(it.fim, (Math.floor(t / 3600000) + 1) * 3600000);
        if (it.tipo === 'extra' && t < it.iniEf + 3600000) segFim = Math.min(segFim, it.iniEf + 3600000);
        const minutos = Math.round((segFim - t) / 60000);
        const c = classificar(it, t);
        if (c && minutos > 0) { somar(alvo, c.codigo, c.pct, minutos, it.tipo === 'extra'); somar(local, c.codigo, c.pct, minutos, it.tipo === 'extra'); }
        t = segFim;
      }
      linhas[it.data].partes.push({ tipo: it.tipo, turno: it.turno, dds: it.dds, inicioEfetivo: it.iniEf !== it.ini ? new Date(it.iniEf).toISOString().slice(11, 16) : null, itens: Object.values(local) });
    });
    Object.values(linhas).forEach((l) => detalhe.push(l));

    // Valor que os minutos sobrepostos teriam se fossem contados no turno que os perdeu
    sobreposicoes.forEach((s) => {
      let v = 0; const it = s.item, guardaIni = it.iniEf; it.iniEf = it.ini;
      for (let t = s.ini; t < s.fim; t += 60000) {
        const c = classificar(it, t);
        const pct = c ? c.pct : 0;
        // num turno normal a hora base já está no vencimento: só o acréscimo seria a mais
        v += (vh ? vh.valor : 0) * pct / 100 / 60;
      }
      it.iniEf = guardaIni; s.valorEstimado = r2(v); delete s.item;
    });

    const valorizar = (lst) => lst.map((x) => {
      const horas = x.minutos / 60;
      return { ...x, horas, valor: vh ? r2(horas * vh.valor * x.pct / 100) : null };
    });
    const ordem = (a, b) => a.codigo.localeCompare(b.codigo, 'pt') || a.pct - b.pct;
    const linhasAcresc = valorizar(Object.values(acresc)).sort(ordem);
    const linhasExtra = valorizar(Object.values(extra)).sort(ordem);
    detalhe.forEach((l) => l.partes.forEach((p) => { p.itens = valorizar(p.itens).sort(ordem); }));

    const soma = (lst) => r2(lst.reduce((s, x) => s + (x.valor || 0), 0));
    const totalAcresc = soma(linhasAcresc), totalExtra = soma(linhasExtra);
    const pctSegura = (v) => { const n = Number(v); return v === '' || v == null || !isFinite(n) ? 0 : n; };
    const ss = pctSegura(perfil.ssPct) / 100;
    const irs = calcularIRS(perfil, mes, vh, totalAcresc, totalExtra, opts || {});

    const descontos = {
      ss: r2((totalAcresc + totalExtra) * ss),
      irsAcresc: irs ? irs.acresc.valor : 0,
      irsExtra: irs ? irs.extra.valor : 0
    };
    const bruto = r2(totalAcresc + totalExtra);
    const liquido = r2(bruto - descontos.ss - descontos.irsAcresc - descontos.irsExtra);

    const subsidio = { dias: diasTrabalho, diasExtraUnico, valorDia: pctSegura(perfil.subsidioDia), total: r2(diasTrabalho * pctSegura(perfil.subsidioDia)) };

    // Remuneração base mensal (para contexto)
    let base = null;
    if (vh && vh.total) {
      const tot = vh.total;
      base = {
        total: tot,
        ss: r2(tot * ss),
        adse: perfil.adse ? r2(tot * (pctSegura(perfil.adsePct) / 100)) : 0,
        sindicato: perfil.sindicato ? r2(tot * (pctSegura(perfil.sindicatoPct) / 100)) : 0,
        irs: irs ? irs.mes.retido : 0,
        irsTaxa: irs ? irs.mes.taxa : 0
      };
    }

    return { irs, sobreposicoes, valorHora: vh, linhasAcresc, linhasExtra, totalAcresc, totalExtra, bruto, descontos, liquido, subsidio, base, detalhe };
  }

  const api = { calcular, valorHora, r2, tipoDia, intervalo, keyDia, turnosDoDia };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MOTOR = api;
})(typeof window !== 'undefined' ? window : globalThis);
