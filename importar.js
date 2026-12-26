/* importar.js — lê o talão (PDF) e o horário (Excel .xlsx ou PDF) NESTE dispositivo.
   Nada é enviado: os ficheiros são lidos em memória e descartados. Só ficam os números que a pessoa confirmar.
   PDF: pdf.js (Mozilla, Apache-2.0) em lib/, módulo ES com Web Worker real, carregado só quando é preciso.
   Excel: leitor próprio (sem dependências). Limites de trabalho em tudo: um ficheiro hostil ou enorme
   produz um erro claro em segundos, nunca uma página pendurada. */
(function (root) {
  'use strict';
  const U = (typeof module !== 'undefined' && module.exports) ? require('./util.js') : root.TALAO_UTIL;
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const semAcento = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const numPT = (s) => { const p = U.parseNumeroPT(s); return p.ok && !p.vazio ? p.valor : NaN; };
  const pad = (n) => String(n).padStart(2, '0');

  const LIMITES = {
    pdfPaginas: 10, pdfItensPagina: 20000, pdfCaracteres: 2000000,
    zipEntradas: 500, xmlBytes: 20 * 1024 * 1024, xmlTotalBytes: 40 * 1024 * 1024,
    linhas: 5000, celulas: 100000, cadeias: 50000, celulaCaracteres: 500,
    pessoas: 200, turnosLegenda: 40, itensHorario: 200000
  };

  // ---------- Leitura de PDF (texto) ----------
  let pdfPronto = null;
  function carregarPDFjs() {
    if (!pdfPronto) {
      // Módulo ES + worker real: o parser corre isolado do hilo principal e do localStorage.
      // (A partir de file:// os navegadores bloqueiam módulos/workers: nesse caso o erro é explicado.)
      pdfPronto = import('./lib/pdf.min.mjs').then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = typeof document !== 'undefined'
          ? new URL('lib/pdf.worker.min.mjs', document.baseURI).href
          : new URL('./lib/pdf.worker.min.mjs', 'file://' + __filename).href; // Node (testes)
        return pdfjs;
      });
      pdfPronto.catch(() => { pdfPronto = null; }); // não guardar uma promessa rejeitada: tentar de novo deve ser possível
    }
    return pdfPronto;
  }
  // Devolve as linhas de texto de cada página: [{ y, itens: [{ x, t }] }]
  async function lerPDF(buffer) {
    let pdfjs;
    try { pdfjs = await carregarPDFjs(); }
    catch (e) { throw new Error('pdfjs-indisponivel'); }
    let tarefa = null, doc = null;
    try {
      // isEvalSupported já não existe no pdf.js atual (ver lib/README.md); a CSP sem unsafe-eval mantém-se.
      tarefa = pdfjs.getDocument({ data: new Uint8Array(buffer), disableFontFace: true, verbosity: 0 });
      doc = await tarefa.promise;
      if (doc.numPages > LIMITES.pdfPaginas) throw new Error('grande-demais');
      const paginas = [];
      let caracteres = 0;
      for (let n = 1; n <= doc.numPages; n++) {
        const pagina = await doc.getPage(n);
        try {
          const tc = await pagina.getTextContent();
          if (tc.items.length > LIMITES.pdfItensPagina) throw new Error('grande-demais');
          const porY = new Map(); // agrupar por Y arredondado: O(n), sem procura linear por item
          tc.items.forEach((it) => {
            const t = (it.str || '').trim(); if (!t) return;
            caracteres += t.length;
            const x = it.transform[4], y = it.transform[5];
            const chave = Math.round(y / 2);
            let l = porY.get(chave);
            if (!l) { l = { y, itens: [] }; porY.set(chave, l); }
            l.itens.push({ x, t: t.slice(0, 1000) });
          });
          if (caracteres > LIMITES.pdfCaracteres) throw new Error('grande-demais');
          const linhas = Array.from(porY.values());
          linhas.sort((a, b) => b.y - a.y).forEach((l) => l.itens.sort((a, b) => a.x - b.x));
          paginas.push(linhas);
        } finally { if (pagina.cleanup) pagina.cleanup(); }
      }
      return paginas;
    } catch (e) {
      if (e && (e.name === 'PasswordException' || /password/i.test(e.message || ''))) throw new Error('pdf-senha');
      if (e && e.name === 'InvalidPDFException') throw new Error('pdf-invalido');
      throw e;
    } finally {
      try { if (doc) await doc.destroy(); } catch (_) {}
      try { if (tarefa && tarefa.destroy) await tarefa.destroy(); } catch (_) {}
    }
  }

  // ---------- Leitura de Excel (.xlsx) sem bibliotecas ----------
  async function inflar(bytes, limite) {
    const max = limite || LIMITES.xmlBytes;
    const leitor = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const partes = []; let total = 0;
    for (;;) {
      const { done, value } = await leitor.read(); if (done) break;
      total += value.length; if (total > max) { try { await leitor.cancel(); } catch (_) {} throw new Error('grande-demais'); }
      partes.push(value);
    }
    const out = new Uint8Array(total); let o = 0; partes.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  }
  async function abrirZip(buffer) {
    const b = new Uint8Array(buffer), dv = new DataView(buffer);
    let fim = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    if (fim < 0) throw new Error('nao-zip');
    const total = dv.getUint16(fim + 10, true); let p = dv.getUint32(fim + 16, true);
    if (total > LIMITES.zipEntradas || p >= b.length) throw new Error('grande-demais');
    const ficheiros = Object.create(null), dec = new TextDecoder();
    for (let k = 0; k < total; k++) {
      if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true);
      const ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true), nome = dec.decode(b.subarray(p + 46, p + 46 + ln));
      if (nome.length <= 300) ficheiros[nome] = { metodo, tam, local };
      p += 46 + ln + le + lc;
    }
    let descomprimidoTotal = 0;
    return {
      nomes: Object.keys(ficheiros),
      async texto(nome) {
        const f = ficheiros[nome]; if (!f) return null;
        if (f.local + 30 > b.length) throw new Error('nao-zip');
        const ini = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
        if (ini < 0 || f.tam > b.length - ini || (f.metodo !== 0 && f.metodo !== 8)) throw new Error('nao-zip');
        const dados = b.subarray(ini, ini + f.tam);
        const resto = LIMITES.xmlTotalBytes - descomprimidoTotal;
        if (resto <= 0) throw new Error('grande-demais');
        const bytes = f.metodo === 8 ? await inflar(dados, Math.min(LIMITES.xmlBytes, resto)) : dados;
        if (bytes.length > LIMITES.xmlBytes) throw new Error('grande-demais');
        descomprimidoTotal += bytes.length;
        if (descomprimidoTotal > LIMITES.xmlTotalBytes) throw new Error('grande-demais');
        return dec.decode(bytes);
      }
    };
  }
  const xml = (txt) => new DOMParser().parseFromString(txt, 'application/xml');
  const tags = (el, nome) => Array.from(el.getElementsByTagNameNS('*', nome));
  const colNum = (ref) => { let n = 0; for (const c of String(ref || '').replace(/\d+/g, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
  // Devolve linhas da primeira folha: [{ y: n.º da linha, itens: [{ x: coluna, t }] }]
  async function lerXLSX(buffer) {
    const z = await abrirZip(buffer);
    const ss = [], sst = await z.texto('xl/sharedStrings.xml');
    if (sst) {
      const sis = tags(xml(sst), 'si');
      if (sis.length > LIMITES.cadeias) throw new Error('grande-demais');
      sis.forEach((si) => ss.push(tags(si, 't').map((t) => t.textContent).join('').slice(0, LIMITES.celulaCaracteres)));
    }
    let alvo = 'xl/worksheets/sheet1.xml';
    const wb = await z.texto('xl/workbook.xml'), rels = await z.texto('xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      const folha = tags(xml(wb), 'sheet')[0];
      const id = folha && (folha.getAttribute('r:id') || folha.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
      const rel = tags(xml(rels), 'Relationship').find((r) => r.getAttribute('Id') === id);
      if (rel) { const t = rel.getAttribute('Target').replace(/^\//, ''); alvo = t.startsWith('xl/') ? t : 'xl/' + t; }
    }
    const folhaTxt = await z.texto(alvo) || await z.texto(z.nomes.find((n) => /^xl\/worksheets\/.*\.xml$/.test(n)));
    if (!folhaTxt) throw new Error('sem-folha');
    const rows = tags(xml(folhaTxt), 'row');
    if (rows.length > LIMITES.linhas) throw new Error('grande-demais');
    let celulas = 0;
    return rows.map((row) => ({
      y: Number(row.getAttribute('r')),
      itens: tags(row, 'c').map((c) => {
        if (++celulas > LIMITES.celulas) throw new Error('grande-demais');
        const tipo = c.getAttribute('t'), v = tags(c, 'v')[0];
        let t = tipo === 'inlineStr' ? tags(c, 't').map((q) => q.textContent).join('') : (v ? v.textContent : '');
        if (tipo === 's') t = ss[Number(t)] || '';
        return { x: colNum(c.getAttribute('r')), t: String(t).trim().slice(0, LIMITES.celulaCaracteres) };
      }).filter((c) => c.t && c.x >= 0 && c.x < 400)
    }));
  }

  // ---------- Horário ----------
  const RE_TURNO = /([A-Za-zÀ-ú][\wÀ-ú]{0,9})\s*\(\s*(\d{1,2}):(\d{2})\s*(?:->|→|–|-|a)\s*(\d{1,2}):(\d{2})/g;
  const RE_T1 = new RegExp(RE_TURNO.source);
  function analisarHorario(linhas, ausenciasApp, origem) {
    if (!Array.isArray(linhas) || linhas.length > LIMITES.linhas) return { erro: 'Este ficheiro é demasiado grande ou complexo para um horário mensal.' };
    let totalItens = 0;
    for (const l of linhas) { totalItens += (l.itens || []).length; if (totalItens > LIMITES.itensHorario) return { erro: 'Este ficheiro é demasiado grande ou complexo para um horário mensal.' }; }
    // 1) Cabeçalho com os dias 1, 2, 3, … (pelo menos 28 seguidos)
    let cab = null;
    for (const l of linhas) {
      const nums = l.itens.filter((c) => /^\d{1,2}$/.test(c.t));
      let seq = [];
      nums.forEach((c) => { if (Number(c.t) === seq.length + 1) seq.push(c); else if (Number(c.t) === 1) seq = [c]; });
      if (seq.length >= 28 && seq.length <= 31) { cab = { y: l.y, cols: seq.map((c) => c.x) }; break; }
    }
    if (!cab) return { erro: 'Não encontrei a linha com os dias do mês (1, 2, 3, …). Confirme que é o horário mensal.' };
    const nDias = cab.cols.length, passo = nDias > 1 ? (cab.cols[nDias - 1] - cab.cols[0]) / (nDias - 1) : 1;
    const tol = origem === 'xlsx' ? 0.1 : passo * 0.5;
    const diaDe = (x) => { let m = -1, d = Infinity; cab.cols.forEach((cx, i) => { const k = Math.abs(cx - x); if (k < d) { d = k; m = i; } }); return d <= tol ? m + 1 : 0; };

    // 2) Mês e ano (texto acima do cabeçalho)
    let mes = 0, ano = 0;
    linhas.filter((l) => (origem === 'xlsx' ? l.y <= cab.y + 1 : l.y >= cab.y - 30)).forEach((l) => l.itens.forEach((c) => {
      const s = semAcento(c.t.slice(0, 200));
      MESES.forEach((m, i) => { if (!mes && new RegExp('\\b' + semAcento(m) + '\\b').test(s)) mes = i + 1; });
      const a = s.match(/\b(20[2-9]\d)\b/); if (!ano && a) ano = Number(a[1]);
    }));

    // 3) Legenda: turnos "M (08:00 -> 15:30" e ausências "DS-Descanso Semanal"
    const turnos = Object.create(null), ausLegenda = Object.create(null), duplicados = new Set();
    linhas.forEach((l) => {
      const txt = l.itens.map((c) => c.t).join('  ').slice(0, 4000);
      let m; RE_TURNO.lastIndex = 0;
      while ((m = RE_TURNO.exec(txt))) {
        const hi = Number(m[2]), mi = Number(m[3]), hf = Number(m[4]), mf = Number(m[5]);
        if (hi > 23 || mi > 59 || hf > 24 || mf > 59 || (hf === 24 && mf !== 0)) continue;
        if (turnos[m[1]]) { duplicados.add(m[1]); continue; }
        if (Object.keys(turnos).length >= LIMITES.turnosLegenda) continue;
        turnos[m[1]] = { codigo: m[1], inicio: pad(hi) + ':' + pad(mi), fim: pad(hf) + ':' + pad(mf) };
      }
      l.itens.forEach((c) => { const a = c.t.match(/^([A-Za-z][\wÀ-ú]{0,5})\s*-\s*([A-ZÀ-Ú][^()]{2,})$/); if (a && Object.keys(ausLegenda).length < 40) ausLegenda[a[1]] = a[2].trim().slice(0, 60); });
    });
    // Noites partidas na meia-noite: "N (22:00 -> 24:00)" + continuação "D (00:00 -> 08:30)" = N 22:00–08:30
    const continuacoes = Object.values(turnos).filter((t) => t.inicio === '00:00');
    const partidos = Object.values(turnos).filter((t) => t.fim === '24:00');
    const ignorar = new Set();
    if (continuacoes.length && partidos.length) {
      const c = continuacoes[0]; ignorar.add(c.codigo); delete turnos[c.codigo];
      partidos.forEach((t) => { t.fim = c.fim; t.juntou = c.codigo; });
    }
    Object.values(turnos).forEach((t) => { if (t.fim === '24:00') t.fim = '00:00'; });

    // 4) Pessoas: linhas com nome à esquerda e códigos nos dias
    const pessoas = [];
    linhas.forEach((l) => {
      if (pessoas.length >= LIMITES.pessoas || l.y === cab.y) return;
      const esquerda = l.itens.filter((c) => c.x < cab.cols[0] - tol);
      const nome = (esquerda.find((c) => /[A-Za-zÀ-ú]{2,}/.test(c.t) && !RE_T1.test(c.t)) || {}).t;
      if (!nome) return;
      const dias = {};
      l.itens.forEach((c) => { if (c.x >= cab.cols[0] - tol) { const d = diaDe(c.x); if (d) dias[d] = (dias[d] ? dias[d] + ' ' : '') + c.t.slice(0, 40); } });
      const valores = Object.values(dias);
      if (valores.length < 5) return;
      if (valores.every((v) => /^[DSTQ]$/.test(v))) return; // linha dos dias da semana
      if (valores.some((v) => /\(|->/.test(v))) return; // legenda
      pessoas.push({ nome: nome.slice(0, 80), dias });
    });
    if (!pessoas.length) return { erro: 'Encontrei os dias do mês, mas nenhuma linha com turnos.' };

    // 5) Traduzir os códigos de cada dia
    const codAus = (tok) => {
      const lista = ausenciasApp.map((a) => a.codigo);
      if (lista.includes(tok)) return tok;
      return lista.find((c) => tok.startsWith(c)) || lista.find((c) => c.toLowerCase() === tok.toLowerCase()) || null;
    };
    function traduzir(dias, turnosPerfil) {
      const conhecidos = Object.assign(Object.create(null), turnosPerfil, turnos);
      const out = {}, desconhecidos = new Set();
      Object.entries(dias).forEach(([d, v]) => {
        const toks = String(v).split(/[\s\/+,]+/).filter(Boolean).filter((t) => !ignorar.has(t));
        const sh = toks.filter((t) => conhecidos[t]);
        const au = toks.map(codAus).filter(Boolean);
        toks.forEach((t) => { if (!conhecidos[t] && !codAus(t) && desconhecidos.size < 40) desconhecidos.add(t.slice(0, 20)); });
        const reg = {};
        if (sh[0]) reg.t1 = { codigo: sh[0], extra: false };
        if (sh[1]) reg.t2 = { codigo: sh[1], extra: false };
        if (!sh.length && au[0]) reg.t1 = { codigo: au[0], extra: false };
        if (reg.t1) out[Number(d)] = reg;
      });
      return { dias: out, desconhecidos: Array.from(desconhecidos) };
    }
    return { ano, mes, nDias, turnos: Object.values(turnos), ausLegenda, pessoas, traduzir, duplicados: Array.from(duplicados) };
  }

  // ---------- Talão ----------
  function tipoDesconto(descricao) {
    const d = semAcento(descricao);
    if (/irs/.test(d) && /suplementar|extraordinario/.test(d)) return 'irs-suplementar';
    if (/irs/.test(d)) return 'irs-dependente';
    if (/adse/.test(d)) return 'adse';
    if (/sind|quota/.test(d)) return 'sindicato';
    if (/s\.?\s?s\.?\b|seg\.?\s*social|seguranca social|cga/.test(d)) return 'ss';
    return 'outro';
  }
  function analisarTalao(paginas) {
    const linhas = (paginas && paginas[0]) || [];
    const todas = (paginas || []).flat();
    if (!todas.length) return { erro: 'Este PDF não tem texto: parece uma fotografia ou digitalização. Use o PDF original que recebe dos recursos humanos.' };
    const txt = todas.map((l) => l.itens.map((c) => c.t).join(' ')).join('\n').slice(0, LIMITES.pdfCaracteres);
    const out = { linhas: [], descontos: [] };
    let m;
    if ((m = txt.match(/Relativo a\s+(\d{4})\s*\/\s*([A-Za-zçÇ]+)/i))) {
      const ano = Number(m[1]), mes = MESES.indexOf(m[2].toLowerCase()) + 1;
      if (ano >= 2020 && ano <= 2099 && mes >= 1) { out.ano = ano; out.mes = mes; }
    }
    if ((m = txt.match(/Taxa IRS Mensal\s+([\d.,]+)/i))) { const v = numPT(m[1]); if (isFinite(v) && v >= 0 && v <= 100) out.taxaIRS = v; }
    if ((m = txt.match(/SITUA[ÇC][ÃA]O:\s*(Casado|N[ãa]o casado)\s*N\.D\.:\s*(\d+)\s*TIT\.:\s*(\d)/i))) {
      out.irs = { casado: /^casado/i.test(m[1]), dependentes: Math.min(15, Number(m[2])), titulares: Math.min(2, Math.max(1, Number(m[3]))) };
    }
    // Abonos: coluna da esquerda. Formato: cód cód Descrição  AA/MM  [a)]  [quantidade]  [valor unitário]  valor
    // Descontos: coluna da direita. Formato: Descrição [(pct %)]  AA/MM  incidência  desconto
    const RE_PER = /^\d{2}\/\d{2}$/, RE_VAL = /^-?[\d.]+,\d{2}$/;
    let meio = Infinity;
    // início da coluna de descontos: descrição tipo "Irs…/Seg. Social/Adse" com um período (AA/MM) à direita na mesma linha
    linhas.forEach((l) => l.itens.forEach((c) => {
      if (c.x > 150 && /^(Irs|Seg|S\.\s?Social|Adse|CGA|Quota|Sind)/i.test(c.t) && l.itens.some((q) => q.x > c.x && RE_PER.test(q.t))) meio = Math.min(meio, c.x - 50);
    }));
    let ultimo = null;
    linhas.forEach((l) => {
      const esq = l.itens.filter((c) => c.x < meio);
      const iPer = esq.findIndex((c) => RE_PER.test(c.t));
      if (iPer < 0) {
        // descrição partida em duas linhas (ex.: "TN" + "Sáb>13DomFerDiuOEHosp")
        if (ultimo && esq.length === 1 && /^[A-Za-zÀ-ú>]/.test(esq[0].t) && Math.abs(esq[0].x - ultimo.xDesc) < 8 && Math.abs(l.y - ultimo.y) < 20) { ultimo.descricao += ' ' + esq[0].t; ultimo = null; }
        return;
      }
      const desc = esq.slice(0, iPer).filter((c) => !/^\d{1,4}$/.test(c.t));
      if (!desc.length) return;
      const nums = esq.slice(iPer + 1).filter((c) => RE_VAL.test(c.t));
      if (!nums.length) return;
      const [aa, mm] = esq[iPer].t.split('/').map(Number);
      if (mm < 1 || mm > 12) return; // período impossível: não guardar chaves que o saneador apagaria
      const valor = numPT(nums[nums.length - 1].t);
      if (!isFinite(valor) || Math.abs(valor) > 1000000) return;
      const reg = { descricao: desc.map((c) => c.t).join(' ').slice(0, 120), xDesc: desc[0].x, y: l.y, ano: 2000 + aa, mes: mm, valor };
      if (nums.length >= 3) { const q = numPT(nums[0].t); if (isFinite(q) && q >= 0 && q <= 1000) reg.quantidade = q; }
      if (out.linhas.length < 200) out.linhas.push(reg);
      ultimo = reg;
    });
    // Coluna de descontos (à direita de "meio")
    if (isFinite(meio)) linhas.forEach((l) => {
      const dir = l.itens.filter((c) => c.x >= meio);
      const iPer = dir.findIndex((c) => RE_PER.test(c.t));
      if (iPer <= 0) return;
      const descItens = dir.slice(0, iPer).filter((c) => !/^\d{1,4}$/.test(c.t));
      if (!descItens.length) return;
      const descricao = descItens.map((c) => c.t).join(' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!/^(Irs|Seg|S\.|Adse|CGA|Quota|Sind)/i.test(descricao)) return;
      const nums = dir.slice(iPer + 1).filter((c) => RE_VAL.test(c.t)).map((c) => numPT(c.t)).filter(isFinite);
      if (!nums.length) return;
      const [aa, mm] = dir[iPer].t.split('/').map(Number);
      if (mm < 1 || mm > 12) return;
      const mp = descricao.match(/\(\s*([\d.,]+)\s*%\s*\)/);
      const pct = mp ? numPT(mp[1]) : null;
      const desconto = nums[nums.length - 1];
      const incidencia = nums.length >= 2 ? nums[nums.length - 2] : null;
      if (Math.abs(desconto) > 1000000 || (incidencia != null && Math.abs(incidencia) > 1000000)) return;
      const linha = {
        tipo: tipoDesconto(descricao), descricao,
        periodo: pad(aa) + '/' + pad(mm), ano: 2000 + aa, mes: mm,
        incidencia: incidencia == null ? '' : incidencia,
        pct: pct != null && isFinite(pct) && pct >= 0 && pct <= 100 ? pct : '',
        desconto, origem: 'pdf'
      };
      linha.verificacao = U.verificarDesconto(linha);
      if (out.descontos.length < 60) out.descontos.push(linha);
    });
    const base = out.linhas.find((l) => /Remunera[çc][ãa]o base/i.test(l.descricao));
    const mrc = out.linhas.find((l) => /Mont\.?\s*Remun|MRC/i.test(l.descricao));
    if (base) out.remBase = base.valor;
    if (mrc) out.mrc = mrc.valor;
    out.horas = out.linhas.filter((l) => /^(TN|E)\b/.test(l.descricao) && l.quantidade != null)
      .map((l) => ({ codigo: l.descricao.replace(/\s+/g, ' ').trim(), tipo: /^E\b/.test(l.descricao) ? 'extra' : 'acresc', horas: l.quantidade, valor: l.valor, ano: l.ano, mes: l.mes }));
    // Outros abonos pagos neste talão (ex.: ações de formação): entram no rendimento do mês e afinam o IRS.
    const FIXOS = /Remunera[çc][ãa]o base|Mont\.?\s*Remun|\bMRC\b|Subs[íi]dio de (Natal|F[ée]rias)|Sub\.?\s*(Natal|F[ée]rias)|Subs\.?\s*aliment|Sub\.?\s*aliment|Dedu[çc][ãa]o|\bIHT\b|Suplemento|^(TN|E)\b/i;
    out.outrosLinhas = out.linhas.filter((l) => l.ano === out.ano && l.mes === out.mes && l.valor > 0 && !FIXOS.test(l.descricao)).map((l) => ({ descricao: l.descricao, valor: l.valor }));
    out.outros = Math.round(out.outrosLinhas.reduce((a, l) => a + l.valor, 0) * 100) / 100;
    if (!out.ano && !out.horas.length && !out.remBase) return { erro: 'Não reconheci este PDF como um talão de vencimento.' };
    return out;
  }

  // Normaliza códigos para comparar o talão com as linhas calculadas: "E FerDiu1ªHosp" ≈ "E Fer Diu 1.ª hora"
  function normCodigo(s) {
    return semAcento(s).replace(/oehosp|hosp/g, '').replace(/1\.?\s*a\s*hora|1\.?a\b/g, '1a').replace(/seguintes|seg\b/g, 'seg').replace(/[^a-z0-9>]/g, '');
  }
  // Associa as linhas do talão às linhas calculadas pela app. Devolve { mapa: id → linha do talão, sobra: [...] }
  function casar(linhasApp, linhasTalao, valorHora) {
    const mapa = {}, usadas = new Set();
    linhasApp.forEach((a) => {
      const i = linhasTalao.findIndex((t, k) => !usadas.has(k) && normCodigo(t.codigo) === normCodigo(a.codigo));
      if (i >= 0) { usadas.add(i); mapa[a.codigo + '|' + a.pct] = linhasTalao[i]; }
    });
    // Nomes diferentes noutras instituições: tenta pela percentagem (valor ÷ horas ÷ valor/hora), se não houver dúvida
    if (valorHora) linhasTalao.forEach((t, k) => {
      if (usadas.has(k) || !t.horas) return;
      const pct = Math.round(t.valor / t.horas / valorHora * 100 / 25) * 25;
      const cand = linhasApp.filter((a) => !mapa[a.codigo + '|' + a.pct] && a.pct === pct && (t.tipo === 'extra') === /^E\b/.test(a.codigo));
      if (cand.length === 1) { usadas.add(k); mapa[cand[0].codigo + '|' + cand[0].pct] = t; }
    });
    return { mapa, sobra: linhasTalao.filter((_, k) => !usadas.has(k)) };
  }

  const api = { lerPDF, lerXLSX, analisarHorario, analisarTalao, casar, normCodigo, MESES, LIMITES, tipoDesconto,
    _internos: { abrirZip, inflar } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.IMPORTAR = api;
})(typeof window !== 'undefined' ? window : globalThis);
