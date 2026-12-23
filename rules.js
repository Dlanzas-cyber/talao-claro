/* rules.js — dados de referência (tabela salarial 2026, regras DL 62/79, IRS e feriados nacionais)
   Fonte: "tabela salarial 2026" (AE e SRAP) e quadro de acréscimos/extraordinário (DL 62/79). */
(function (root) {
  'use strict';

  // Tabelas salariais 2026. total = remuneração usada no cálculo do valor/hora; horas = horas semanais.
  // Remuneração base e MRC por escalão (AE), para regimes que calculam suplementos sobre a base.
  const DETALHE_AE = {
    'Enfermeiro': { 1: [1417.46, 239.58], 2: [1470.04, 263.16] },
    'Enfermeiro Graduado': { 1: [1564.71, 263.16], 2: [1705.65, 263.16], 3: [1864.98, 263.16], 4: [1972.74, 269.49], 5: [2136.86, 271.07], 6: [2301.01, 271.04], 7: [2574.54, 271.10], 8: [2899.73, 282.61] },
    'Enfermeiro Especialista': { 1: [1843.73, 473.69], 2: [1918.07, 478.43], 3: [2082.17, 484.75], 4: [2246.28, 379.48], 5: [2410.40, 379.45], 6: [2627.98, 380.79], 7: [2911.40, 393.27], 8: [3319.00, 391.53] }
  };
  // Regime de 40 horas semanais com suplemento de 30 % (novo contrato). A confirmar com um talão real.
  const REGIME40 = { horas: 40, pct: 30 };

  const TABELAS = {
    AE: {
      nome: 'AE — Contrato individual (CIT)',
      categorias: {
        'Enfermeiro': { horas: 36, escaloes: { 1: 1657.04, 2: 1733.20 } },
        'Enfermeiro Graduado': { horas: 36, escaloes: { 1: 1827.87, 2: 1968.81, 3: 2128.14, 4: 2242.23, 5: 2407.93, 6: 2572.05, 7: 2845.64, 8: 3182.34 } },
        'Enfermeiro Especialista': { horas: 36, escaloes: { 1: 2317.42, 2: 2396.50, 3: 2566.92, 4: 2625.76, 5: 2789.85, 6: 3008.77, 7: 3304.67, 8: 3710.53 } },
        'Enfermeiro Chefe (com IHT)': { horas: 41, escaloes: { 1: 3132.99, 2: 3346.38, 3: 3559.73, 4: 3852.12, 5: 4223.93, 6: 4683.79, 7: 4836.74 } },
        'Enfermeiro Supervisor (com IHT)': { horas: 41, escaloes: { 1: 2863.58, 2: 3148.09, 3: 3432.57, 4: 3872.47, 5: 4468.25, 6: 4736.33 } }
      }
    },
    SRAP: {
      nome: 'SRAP — Função pública (35 h)',
      categorias: {
        'Enfermeiro': { horas: 35, escaloes: { 1: 1657.04, 2: 1867.57, 3: 2082.84, 4: 2299.69, 5: 2462.31, 6: 2624.97, 7: 2790.67, 8: 2961.89, 9: 3134.97, 10: 3308.07, 11: 3481.16 } },
        'Enfermeiro Especialista': { horas: 35, escaloes: { 1: 1920.20, 2: 2137.05, 3: 2299.69, 4: 2462.31, 5: 2624.97, 6: 2790.67, 7: 2961.89, 8: 3134.97, 9: 3308.07, 10: 3481.16 } },
        'Enfermeiro Gestor': { horas: 35, escaloes: { 1: 2679.17, 2: 2904.18, 3: 3134.97, 4: 3365.77, 5: 3538.86, 6: 3711.96, 7: 3827.36 } }
      }
    }
  };

  // Turnos de EXEMPLO (marcados com exemplo: true). Cada pessoa ajusta-os ao seu serviço no perfil
  // ou importa-os do horário. Se o fim for anterior ou igual ao início, o turno termina no dia seguinte.
  const TURNOS_PADRAO = [
    { codigo: 'M', inicio: '08:00', fim: '15:30', exemplo: true },
    { codigo: 'T', inicio: '15:00', fim: '22:30', exemplo: true },
    { codigo: 'N', inicio: '22:00', fim: '08:30', exemplo: true }
  ];

  // Códigos sem trabalho
  const AUSENCIAS = [
    { codigo: 'DS', nome: 'Descanso semanal' },
    { codigo: 'DC', nome: 'Descanso complementar' },
    { codigo: 'Fe', nome: 'Férias' },
    { codigo: 'Aniv', nome: 'Dia de aniversário' },
    { codigo: 'AuJ', nome: 'Ausência justificada' },
    { codigo: 'FIn', nome: 'Formação interna' },
    { codigo: 'FEx', nome: 'Formação externa' },
    { codigo: 'Gr', nome: 'Greve' }
  ];

  // Acréscimos por trabalho normal (DL 62/79). Devolve {pct, codigo} para um minuto.
  // tipoDia: 'util' (2.ª a 6.ª), 'sab', 'domfer' (domingo ou feriado). h = hora do dia (0–23).
  function acrescimo(tipoDia, h) {
    if (tipoDia === 'util') {
      if (h >= 20 || h < 7) return { pct: 50, codigo: 'TN DUNot' };
      return null;
    }
    if (tipoDia === 'sab') {
      if (h < 7) return { pct: 50, codigo: 'TN DUNot' }; // noite de 6.ª para sábado: 50 %
      if (h >= 13 && h < 20) return { pct: 50, codigo: 'TN Sáb>13DomFerDiu' };
      if (h >= 20) return { pct: 100, codigo: 'TN SábDomFerNot' };
      return null;
    }
    // domingo ou feriado
    if (h >= 7 && h < 20) return { pct: 50, codigo: 'TN Sáb>13DomFerDiu' };
    return { pct: 100, codigo: 'TN SábDomFerNot' };
  }

  // Trabalho extraordinário (DL 62/79). tipoDia: 'util' | 'sab' | 'domdds'
  // (domingo, feriado, dia de descanso semanal ou sábado depois das 20 h).
  function extraordinario(tipoDia, h, primeiraHora) {
    let banda, p1, ps;
    if (tipoDia === 'util') {
      if (h >= 7 && h < 20) { banda = 'DU Diu'; p1 = 125; ps = 150; }
      else { banda = 'DU Not'; p1 = 175; ps = 200; }
    } else if (tipoDia === 'sab' && h < 20) {
      if (h < 7) { banda = 'Sáb Not'; p1 = 175; ps = 200; }
      else if (h < 13) { banda = 'Sáb Manhã'; p1 = 125; ps = 150; }
      else { banda = 'Sáb Tarde'; p1 = 175; ps = 200; }
    } else {
      const nome = tipoDia === 'fer' ? 'Fer' : 'DomDDS'; // feriado aparece no talão como "Fer"
      if (h >= 7 && h < 20) { banda = nome + ' Diu'; p1 = 175; ps = 200; }
      else { banda = nome + ' Not'; p1 = 225; ps = 250; }
    }
    return primeiraHora
      ? { pct: p1, codigo: 'E ' + banda + ' 1.ª hora' }
      : { pct: ps, codigo: 'E ' + banda + ' seguintes' };
  }

  // Feriados nacionais de Portugal + municipal configurável
  function pascoa(ano) { // algoritmo de Meeus/Jones/Butcher
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(ano, mes - 1, dia));
  }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function feriados(ano, municipal) {
    const p = pascoa(ano), dia = 86400000;
    const lista = {
      [ano + '-01-01']: 'Ano Novo',
      [iso(new Date(p.getTime() - 2 * dia))]: 'Sexta-feira Santa',
      [iso(p)]: 'Páscoa',
      [ano + '-04-25']: 'Dia da Liberdade',
      [ano + '-05-01']: 'Dia do Trabalhador',
      [iso(new Date(p.getTime() + 60 * dia))]: 'Corpo de Deus',
      [ano + '-06-10']: 'Dia de Portugal',
      [ano + '-08-15']: 'Assunção de Nossa Senhora',
      [ano + '-10-05']: 'Implantação da República',
      [ano + '-11-01']: 'Todos os Santos',
      [ano + '-12-01']: 'Restauração da Independência',
      [ano + '-12-08']: 'Imaculada Conceição',
      [ano + '-12-25']: 'Natal'
    };
    if (municipal && /^\d{2}-\d{2}$/.test(municipal.data)) lista[ano + '-' + municipal.data] = municipal.nome || 'Feriado municipal';
    return lista;
  }


  // IRS — tabelas de retenção na fonte 2026, Continente, trabalho dependente (Despacho n.º 233-A/2026).
  // Linha: [até R, taxa marginal, parcela a abater (valor ou função de R), parcela adicional por dependente]
  const f1 = (t, k, a) => (R) => t * k * (a - R);
  const IRS_TABELAS = {
    I: { nome: 'Não casado sem dependentes, ou casado com dois titulares', menos1pp: true, linhas: [
      [920, 0, 0, 0], [1042, 0.125, f1(0.125, 2.60, 1273.85), 21.43], [1108, 0.157, f1(0.157, 1.35, 1554.83), 21.43],
      [1154, 0.157, 94.71, 21.43], [1212, 0.212, 158.18, 21.43], [1819, 0.241, 193.33, 21.43], [2119, 0.311, 320.66, 21.43],
      [2499, 0.349, 401.19, 21.43], [3305, 0.3836, 487.66, 21.43], [5547, 0.3969, 531.62, 21.43], [20221, 0.4495, 823.40, 21.43],
      [Infinity, 0.4717, 1272.31, 21.43]] },
    II: { nome: 'Não casado com um ou mais dependentes', menos1pp: true, linhas: [
      [920, 0, 0, 0], [1042, 0.125, f1(0.125, 2.60, 1273.85), 34.29], [1108, 0.157, f1(0.157, 1.35, 1554.83), 34.29],
      [1154, 0.157, 94.71, 34.29], [1212, 0.212, 158.18, 34.29], [1819, 0.241, 193.33, 34.29], [2119, 0.311, 320.66, 34.29],
      [2499, 0.349, 401.19, 34.29], [3305, 0.3836, 487.66, 34.29], [5547, 0.3969, 531.62, 34.29], [20221, 0.4495, 823.40, 34.29],
      [Infinity, 0.4717, 1272.31, 34.29]] },
    III: { nome: 'Casado, único titular', menos1pp: false, linhas: [
      [991, 0, 0, 0], [1042, 0.125, f1(0.125, 2.6, 1372.15), 42.86], [1108, 0.125, f1(0.125, 1.35, 1677.85), 42.86],
      [1119, 0.125, 96.17, 42.86], [1432, 0.1272, 98.64, 42.86], [1962, 0.157, 141.32, 42.86], [2240, 0.1938, 213.53, 42.86],
      [2773, 0.2277, 289.47, 42.86], [3389, 0.257, 370.72, 42.86], [5965, 0.2881, 476.12, 42.86], [20265, 0.3843, 1049.96, 42.86],
      [Infinity, 0.4717, 2821.13, 42.86]] }
  };
  // Reduções temporárias da retenção (fator aplicado ao que é pago nesse mês)
  const IRS_REDUCOES = { '2026-11': 0.5 }; // novembro de 2026: retenção reduzida em 50 % (comunicado do Governo de 13/10/2026)

  // Retenção mensal: (R × taxa) − parcela − (parcela adicional × dependentes); com 3 ou mais dependentes
  // a taxa marginal desce 1 ponto percentual (Tabelas I e II). Nunca inferior a zero.
  function retencaoIRS(R, tabela, dependentes) {
    const tab = IRS_TABELAS[tabela] || IRS_TABELAS.I, dep = Number(dependentes) || 0;
    if (!(R > 0)) return { valor: 0, taxaMarginal: 0 };
    const linha = tab.linhas.find((l) => R <= l[0]);
    let taxa = linha[1];
    if (tab.menos1pp && dep >= 3 && taxa > 0) taxa -= 0.01;
    const parcela = typeof linha[2] === 'function' ? linha[2](R) : linha[2];
    const valor = Math.max(0, R * taxa - parcela - linha[3] * dep);
    return { valor, taxaMarginal: taxa };
  }

  // Versão da app e proveniência das tabelas (mostradas em Regras; atualizar a cada revisão)
  const VERSAO_APP = '1.1.2';
  const TABELAS_INFO = {
    salarial: { ano: 2026, fonte: 'Tabela salarial 2026 (AE e SRAP)' },
    irs: { ano: 2026, fonte: 'Tabelas de retenção na fonte 2026, Continente (Despacho n.º 233-A/2026)' },
    acrescimos: { fonte: 'Decreto-Lei n.º 62/79 (acréscimos e trabalho extraordinário)' },
    revistoEm: '20 de dezembro de 2026'
  };

  const api = { TABELAS, DETALHE_AE, REGIME40, IRS_TABELAS, IRS_REDUCOES, retencaoIRS, TURNOS_PADRAO, AUSENCIAS, acrescimo, extraordinario, feriados, pascoa, VERSAO_APP, TABELAS_INFO };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.REGRAS = api;
})(typeof window !== 'undefined' ? window : globalThis);
