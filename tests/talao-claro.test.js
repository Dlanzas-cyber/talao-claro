/* Testes do Talão Claro: node --test
   Cálculo dourado, saneador hostil, parser numérico, verificação de descontos
   (incluindo uma linha anómala), parser do talão, limites XLSX/PDF. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const R = require('../rules.js');
const M = require('../engine.js');
const U = require('../util.js');
const I = require('../importar.js');

// Perfil e valores inventados: nenhum número destes testes vem de um talão de uma pessoa.
const PERFIL = {
  tabela: 'AE', categoria: 'Enfermeiro Especialista', escalao: 3,
  irsTabela: 'I', irsDependentes: 0, ssPct: 11, adse: true, adsePct: 3.5,
  sindicato: true, sindicatoPct: 1, subsidioDia: 6.15, turnos: R.TURNOS_PADRAO
};

test('cálculo dourado: dezembro de 2026 (noite de sábado, extra à 2.ª, feriado a 8)', () => {
  const r = M.calcular(PERFIL, {
    ano: 2026, mes: 12, outros: 0,
    dias: {
      '2026-12-05': { t1: { codigo: 'N', extra: false } }, // sábado 22:00 → domingo 08:30
      '2026-12-07': { t1: { codigo: 'M', extra: true } },  // segunda, extraordinário
      '2026-12-08': { t1: { codigo: 'M', extra: false } }  // feriado (Imaculada Conceição)
    }
  });
  assert.ok(Math.abs(r.valorHora.valor - 16.454615384615384) < 1e-9);
  assert.deepEqual(r.linhasAcresc.map((l) => [l.codigo, l.horas, l.valor]), [
    ['TN Sáb>13DomFerDiu', 9, 74.05],   // 1,5 h domingo de manhã + 7,5 h do feriado
    ['TN SábDomFerNot', 9, 148.09]      // 2 h sábado à noite + 7 h domingo de madrugada
  ]);
  assert.deepEqual(r.linhasExtra.map((l) => [l.codigo, l.horas, l.valor]), [
    ['E DU Diu 1.ª hora', 1, 20.57],
    ['E DU Diu seguintes', 6.5, 160.43]
  ]);
  assert.equal(r.totalAcresc, 222.14);
  assert.equal(r.totalExtra, 181);
  assert.equal(r.bruto, 403.14);
  assert.deepEqual(r.descontos, { ss: 44.35, irsAcresc: 85, irsExtra: 17 });
  assert.equal(r.liquido, 256.79);
  assert.deepEqual(r.subsidio, { dias: 2, diasExtraUnico: 1, valorDia: 6.15, total: 12.3 });
  assert.equal(r.base.total, 2566.92);
  assert.equal(r.base.ss, 282.36);
  assert.equal(r.base.adse, 89.84);
  assert.equal(r.base.sindicato, 25.67);
  assert.equal(r.base.irs, 497);
});

test('cálculo: redução de novembro de 2026 recuperada nos acréscimos de dezembro', () => {
  const r = M.calcular(PERFIL, {
    ano: 2026, mes: 11, outros: 0,
    dias: { '2026-11-07': { t1: { codigo: 'N', extra: false } } }
  });
  assert.equal(r.irs.mes.retencao, 497);
  assert.equal(r.irs.mes.retido, 248); // metade retida em novembro, arredondada por defeito
  assert.ok(r.irs.acresc.valor > r.totalAcresc); // recupera a metade em falta: é o comportamento documentado
});

test('cálculo: sobreposição de turnos seguidos conta uma só vez', () => {
  const r = M.calcular(PERFIL, {
    ano: 2026, mes: 12, outros: 0,
    dias: { '2026-12-07': { t1: { codigo: 'T', extra: false }, t2: { codigo: 'N', extra: false } } }
  });
  assert.equal(r.sobreposicoes.length, 1);
  assert.equal(r.sobreposicoes[0].minutos, 30); // T até 22:30, N desde 22:00
});

test('cálculo: percentagens inválidas nunca produzem NaN', () => {
  const r = M.calcular({ ...PERFIL, ssPct: 'abc', adsePct: NaN, subsidioDia: 'x', valorHoraManual: 'abc' },
    { ano: 2026, mes: 12, outros: 0, dias: { '2026-12-07': { t1: { codigo: 'N', extra: false } } } });
  assert.ok(isFinite(r.liquido) && isFinite(r.descontos.ss) && isFinite(r.subsidio.total));
});

test('parser numérico pt-PT', () => {
  const ok = [['1.234,56', 1234.56], ['1234,56', 1234.56], ['1234', 1234], ['-50,00', -50],
    ['1.234.567,89', 1234567.89], [' 20,35 ', 20.35], ['0', 0], ['+3,5', 3.5]];
  ok.forEach(([s, v]) => assert.equal(U.parseNumeroPT(s).valor, v, s));
  ['12.34', 'abc', '1,2,3', '1.23,4', '12,34.56', '--5', '1 234,56x', '€5'].forEach((s) =>
    assert.equal(U.parseNumeroPT(s).ok, false, s));
  assert.equal(U.parseNumeroPT('').vazio, true);
  assert.equal(U.parseNumeroPT(null).vazio, true);
  assert.equal(U.fmtNumeroPT(2666.92), '2.666,92');
  assert.equal(U.fmtEUR(305.73), '305,73 €');
  assert.equal(U.fmtCampo(20.35), '20,35');
});

test('verificação de descontos: a linha anómala e as restantes do caso', () => {
  const caso = [
    // [incidência, % impressa, desconto, estado esperado]
    [512.40, 20.35, 410.00, 'rever'],   // 80 % real: 305,73 € por explicar
    [2666.92, 18.75, 500.00, 'certo'],
    [240.15, '', 22.00, 'incompleto'],  // IRS suplementar sem % impressa
    [2566.92, 3.5, 89.84, 'certo'],     // ADSE
    [812.40, 11, 89.36, 'certo'],      // SS 26/11
    [2566.92, 11, 282.36, 'certo'],     // SS 26/12
    [2566.92, 1, 25.67, 'certo']        // sindicato
  ];
  caso.forEach(([incidencia, pct, desconto, estado]) => {
    assert.equal(U.verificarDesconto({ incidencia, pct, desconto }).estado, estado, JSON.stringify([incidencia, pct, desconto]));
  });
  const v = U.verificarDesconto({ incidencia: 512.40, pct: 20.35, desconto: 410.00 });
  assert.equal(Math.round(v.pctReal * 10) / 10, 80);
  assert.equal(v.esperado, 104.27);
  assert.equal(v.diferenca, 305.73);
  assert.equal(U.verificarDesconto({}).estado, 'vazio');
  assert.equal(U.verificarDesconto({ incidencia: 100, pct: 10, desconto: 10.50 }).estado, 'rever'); // >0,1 pp
  assert.equal(U.verificarDesconto({ incidencia: 10000, pct: 10, desconto: 1000.50 }).estado, 'certo'); // arredondamento
});

test('saneador: entradas hostis não contaminam protótipos nem injetam valores', () => {
  const hostil = JSON.parse('{"perfil":{"tabela":"AE","categoria":"__proto__","escalao":"x","ssPct":9999,' +
    '"municipal":{"data":"99-99","nome":"<script>"},"turnos":[{"codigo":"M","inicio":"08:00","fim":"15:30"},' +
    '{"codigo":"M","inicio":"09:00","fim":"17:00"},{"codigo":"<b>","inicio":"99:99","fim":""}]},' +
    '"meses":{"2026-13":{"dias":{}},"2026-12":{"dias":{"2026-12-32":{"t1":{"codigo":"M"}},"2026-12-07":{"t1":{"codigo":"M","extra":true}}},"outros":-50}},' +
    '"__proto__":{"poluido":true},"atual":{"ano":1800,"mes":99}}');
  const e = U.limparEstado(hostil);
  assert.equal({}.poluido, undefined);
  assert.equal(e.perfil.categoria, '');
  assert.equal(e.perfil.ssPct, '');
  assert.equal(e.perfil.municipal.data, '');
  assert.equal(e.perfil.turnos.filter((t) => t.codigo === 'M').length, 1); // duplicado removido
  assert.deepEqual(Object.keys(e.meses), ['2026-12']);
  assert.deepEqual(Object.keys(e.meses['2026-12'].dias), ['2026-12-07']);
  assert.equal(e.meses['2026-12'].outros, -50); // negativos permitidos (correções)
  assert.ok(e.atual.ano >= 2020 && e.atual.mes >= 1 && e.atual.mes <= 12);
});

test('saneador: perfil novo vazio; estado antigo configurado migra confirmado', () => {
  const novo = U.limparEstado(null);
  assert.equal(novo.perfil.categoria, '');
  assert.equal(novo.perfil.escalao, '');
  assert.equal(novo.perfil.adse, false);
  assert.equal(novo.perfil.confirmado.categoria, false);
  const antigo = U.limparEstado({ perfil: { tabela: 'AE', categoria: 'Enfermeiro Especialista', escalao: 5, configurado: true, adse: true, adsePct: 3.5, ssPct: 11, subsidioDia: 6.15, irsTabela: 'I', irsDependentes: 0 } });
  assert.equal(antigo.perfil.categoria, 'Enfermeiro Especialista');
  assert.equal(antigo.perfil.escalao, 5);
  assert.equal(antigo.perfil.confirmado.categoria, true);
  assert.equal(antigo.perfil.confirmado.adse, true);
});

test('parser do talão: extrai descontos e marca a linha anómala', () => {
  const L = (y, itens) => ({ y, itens: itens.map(([x, t]) => ({ x, t })) });
  const pag = [[
    L(800, [[50, 'Relativo a 2026 / dezembro']]),
    L(780, [[50, 'Remuneração base'], [200, '26/12'], [260, '2.566,92']]),
    L(760, [[350, 'Irs-dependente (20,35 %)'], [520, '26/11'], [560, '512,40'], [620, '410,00']]),
    L(740, [[350, 'Irs-dependente (18,75 %)'], [520, '26/12'], [555, '2.666,92'], [620, '500,00']]),
    L(720, [[350, 'Irs - Trabalho Suplementar'], [520, '26/11'], [560, '240,15'], [620, '22,00']]),
    L(700, [[350, 'Adse (3,5 %)'], [520, '26/12'], [555, '2.566,92'], [620, '89,84']]),
    L(680, [[350, 'S.S. regime geral (11 %)'], [520, '26/11'], [560, '812,40'], [620, '89,36']]),
    L(660, [[350, 'S.S. regime geral (11 %)'], [520, '26/12'], [555, '2.566,92'], [620, '282,36']]),
    L(640, [[350, 'Sindicato (1 %)'], [520, '26/12'], [555, '2.566,92'], [620, '25,67']]),
    L(620, [[50, 'SITUAÇÃO: Casado N.D.: 1 TIT.: 2']])
  ]];
  const d = I.analisarTalao(pag);
  assert.equal(d.ano, 2026); assert.equal(d.mes, 12);
  assert.equal(d.remBase, 2566.92);
  assert.equal(d.descontos.length, 7);
  assert.equal(d.descontos[0].verificacao.estado, 'rever');
  assert.equal(d.descontos[0].verificacao.diferenca, 305.73);
  assert.equal(d.descontos[0].periodo, '26/11');
  assert.equal(d.descontos.filter((l) => l.verificacao.estado === 'certo').length, 5);
  assert.equal(d.descontos[2].tipo, 'irs-suplementar');
});

test('parser do talão: período impossível e dependentes absurdos são contidos', () => {
  const L = (y, itens) => ({ y, itens: itens.map(([x, t]) => ({ x, t })) });
  const d = I.analisarTalao([[
    L(800, [[50, 'Relativo a 2026 / dezembro']]),
    L(780, [[50, 'TN DUNot'], [200, '26/99'], [240, '10,00'], [270, '16,45'], [300, '164,55']]),
    L(760, [[50, 'SITUAÇÃO: Casado N.D.: 99 TIT.: 9']])
  ]]);
  assert.equal(d.horas.length, 0);
  assert.equal(d.irs.dependentes, 15);
  assert.equal(d.irs.titulares, 2);
});

// ZIP mínimo em memória para os testes de limites XLSX
function fazerZip(entradas) {
  const locais = [], centrais = [];
  let offset = 0;
  entradas.forEach(([nome, dados, metodo]) => {
    const nomeBuf = Buffer.from(nome);
    const corpo = metodo === 8 ? zlib.deflateRawSync(dados) : dados;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(metodo, 8);
    local.writeUInt32LE(corpo.length, 18); local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    locais.push(local, nomeBuf, corpo);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(metodo, 10);
    central.writeUInt32LE(corpo.length, 20); central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrais.push(central, nomeBuf);
    offset += 30 + nomeBuf.length + corpo.length;
  });
  const centralBuf = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8); fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(centralBuf.length, 12); fim.writeUInt32LE(offset, 16);
  return Buffer.concat([...locais, centralBuf, fim]);
}

test('XLSX: zip-bomb nas cadeias partilhadas é rejeitado com erro claro', async () => {
  const enorme = Buffer.alloc(25 * 1024 * 1024, 'a'); // descomprime para 25 MB > limite de 20 MB
  const zip = fazerZip([['xl/sharedStrings.xml', enorme, 8]]);
  await assert.rejects(() => I.lerXLSX(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength)),
    /grande-demais/);
});

test('XLSX: demasiadas entradas zip é rejeitado', async () => {
  const entradas = Array.from({ length: 600 }, (_, i) => ['f' + i + '.xml', Buffer.from('<x/>'), 0]);
  const zip = fazerZip(entradas);
  await assert.rejects(() => I._internos.abrirZip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength)),
    /grande-demais/);
});

test('horário: legenda com duplicados e pessoas a mais são contidos', () => {
  const linhas = [];
  linhas.push({ y: 100, itens: [{ x: 0, t: 'Nome' }, ...Array.from({ length: 31 }, (_, i) => ({ x: i + 1, t: String(i + 1) }))] });
  linhas.push({ y: 90, itens: [{ x: 0, t: 'M (08:00 -> 15:30) M (09:00 -> 17:00) N (22:00 -> 24:00) D (00:00 -> 08:30)' }] });
  for (let p = 0; p < 250; p++) {
    linhas.push({ y: 80 - p, itens: [{ x: 0, t: 'Pessoa ' + p }, ...Array.from({ length: 10 }, (_, i) => ({ x: i + 1, t: 'M' }))] });
  }
  const d = I.analisarHorario(linhas, R.AUSENCIAS, 'xlsx');
  assert.ok(d.pessoas.length <= 200);
  assert.deepEqual(d.duplicados, ['M']);
  const noite = d.turnos.find((t) => t.codigo === 'N');
  assert.equal(noite.fim, '08:30'); // noite partida junta-se
});

test('PDF sintético: pdf.js atual lê o talão e a verificação marca a anomalia', async () => {
  const linhas = [
    [50, 800, 'Relativo a 2026 / dezembro'],
    [50, 780, 'Remunera\\347\\343o base'], [200, 780, '26/12'], [260, 780, '2.566,92'],
    [350, 740, 'Irs-dependente \\(20,35 %\\)'], [520, 740, '26/11'], [560, 740, '512,40'], [620, 740, '410,00'],
    [350, 720, 'Adse \\(3,5 %\\)'], [520, 720, '26/12'], [555, 720, '2.566,92'], [620, 720, '89,84']
  ];
  const conteudo = linhas.map(([x, y, t]) => `BT /F1 10 Tf ${x} ${y} Td (${t}) Tj ET`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 700 850] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(conteudo, 'latin1')} >>\nstream\n${conteudo}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  ];
  let pdf = '%PDF-1.4\n'; const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
    + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const buf = Buffer.from(pdf, 'latin1');
  const paginas = await I.lerPDF(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const d = I.analisarTalao(paginas);
  assert.equal(d.remBase, 2566.92);
  assert.equal(d.descontos.length, 2);
  assert.equal(d.descontos[0].verificacao.estado, 'rever');
  assert.equal(d.descontos[0].verificacao.diferenca, 305.73);
  assert.equal(d.descontos[1].verificacao.estado, 'certo');
});

test('disclaimer claro e direto está visível na app e no LEIA-ME', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const index = ler('index.html');
  const app = ler('app.js');
  const leia = ler('LEIA-ME.md');
  for (const texto of [index, app, leia]) {
    assert.match(texto, /Aviso importante/);
    assert.match(texto, /Não é uma aplicação oficial/);
    assert.match(texto, /não substitui o talão de vencimento oficial/);
    assert.match(texto, /exclusiva responsabilidade/);
  }
  assert.match(index, /class="wrap disclaimer"/);
});

test('aceitação obrigatória dos termos antes de utilizar a app', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const index = ler('index.html');
  const app = ler('app.js');
  assert.match(index, /Termos e condições de utilização/);
  assert.match(index, /Li, compreendi e aceito estes termos e condições/);
  assert.match(index, /id="aceite-sim" disabled>Aceitar e continuar/);
  assert.match(index, /Sem aceitar os termos e condições, não pode utilizar o Talão Claro/);
  assert.match(app, /talaoClaro\.aceiteTermos\.v1/);
  assert.match(app, /mostrarAceiteTermos\(\);/);
  assert.match(app, /sim\.disabled = !confirmo\.checked/);
});
