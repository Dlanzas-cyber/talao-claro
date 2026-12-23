# Talão Claro (versão 1.1.2)

App local para perceber e verificar o talão de vencimento a partir dos turnos. Os dados ficam só no dispositivo (localStorage). Sem contas, sem pagamentos, sem analítica, sem pedidos à rede.

## Aviso importante — leia antes de utilizar

O Talão Claro é uma ferramenta pessoal de estimativa e verificação. **Não é uma aplicação oficial**, não está ligado a nenhuma instituição, aos Recursos Humanos, à Autoridade Tributária, à Segurança Social ou à ADSE, e **não substitui o talão de vencimento oficial**.

Os valores apresentados são estimativas calculadas a partir dos dados introduzidos e das tabelas e regras incluídas na app. Podem existir erros de introdução, dados incompletos, regras específicas da instituição, regularizações de meses anteriores ou alterações legais ainda não refletidas. **Nenhum valor deve ser assumido como garantido** nem usado, por si só, para reclamar, decidir ou assumir compromissos financeiros.

Confirme sempre o resultado no talão oficial. Se encontrar diferenças, peça esclarecimentos aos Recursos Humanos, ao sindicato ou a um profissional qualificado. **A utilização da app e as decisões tomadas com base nela são da sua exclusiva responsabilidade.**

Os dados ficam no dispositivo/navegador onde a app é usada. Faça cópias de segurança regulares e guarde-as em local seguro.

**Aceitação obrigatória:** ao abrir a app, a pessoa tem de ler estes termos, assinalar «Li, compreendi e aceito estes termos e condições» e carregar em «Aceitar e continuar» antes de poder utilizá-la. Sem aceitar, a app não continua. A aceitação (versão dos termos e data/hora) fica guardada só neste dispositivo/navegador; apagar todos os dados na app apaga também essa aceitação e volta a pedi-la.

## Como abrir
- No computador: abra `index.html` no navegador (Chrome, Safari ou Edge). Marcar turnos, calcular e importar Excel/cópia funciona sem internet e a partir do ficheiro local.
- A **importação de PDF** (talão/horário) usa um Web Worker e módulos ES: precisa da app servida por http(s) — a versão publicada ou instalada. A partir de `file://` o navegador bloqueia o leitor de PDF e a app explica isso.
- Para instalar no telemóvel como app, é preciso publicá-la num endereço https (por exemplo GitHub Pages). No Android/Chrome: menu ⋮ → "Adicionar ao ecrã principal". No iPhone/Safari: Partilhar → "Adicionar ao ecrã principal". Instalada, abre sem internet (o pdf.js e as fontes extra ficam em cache depois do primeiro uso).

## Ficheiros
- `rules.js`: tabela salarial 2026 (AE e SRAP), regras do DL 62/79, tabelas de IRS 2026, feriados nacionais, versão da app e proveniência das tabelas.
- `util.js`: parser numérico pt-PT, verificação de descontos do talão e saneamento do estado (partilhado com os testes).
- `engine.js`: motor de cálculo (acréscimos, extraordinário, descontos estimados).
- `importar.js`: leitura do talão (PDF) e do horário (Excel/PDF), com limites de trabalho para ficheiros enormes/hostis.
- `app.js`, `index.html`, `styles.css`: interface.
- `sw.js`, `manifest.json`, `icon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`: funcionamento sem internet e instalação.
- `lib/`: pdf.js vendorizado (versão, origem e SHA-256 em `lib/README.md`).
- `tests/`: testes automatizados (`node --test`). `.github/workflows/test.yml`: CI.

## Ao alterar
- Corra `node --test` antes e depois.
- Aumente `VERSAO` em `sw.js` sempre que alterar ficheiros do núcleo (HTML/CSS/JS/manifest/ícone): quem já tem a app instalada recebe o aviso de versão nova. O CI falha se o núcleo mudar sem o bump.
- Reveja atualizações do pdf.js de poucos em poucos meses (ver `lib/README.md`).

## Privacidade
- A app não contém dados de ninguém: começa vazia, com o perfil por confirmar, e cada pessoa preenche o seu.
- Não faz pedidos à internet: tudo é calculado e guardado no próprio dispositivo. A CSP é estrita (`script-src 'self'`, `style-src 'self'`, `connect-src 'none'`, `worker-src 'self'`).
- Os dados vivem no `localStorage` da **origem** onde a app está publicada. Se essa origem for partilhada com outros projetos (por exemplo, `utilizador.github.io`, onde vivem todos os projetos GitHub Pages dessa conta), qualquer página desse domínio poderia, em teoria, ler os dados do Talão Claro. **Recomendação: publicar num domínio/subdomínio dedicado** para isolamento real.
- A cópia exportada contém dados salariais. Por defeito é JSON legível; a opção **cifrada com palavra-passe** (AES-GCM + PBKDF2, WebCrypto) protege o ficheiro e pode ser reimportada. Cópias antigas em claro continuam a importar, com revisão e opção de desfazer.
- Importar uma cópia mostra primeiro o que contém e guarda os dados anteriores durante 7 dias (desfazer no Perfil).
- Os testes com dados reais ficam fora desta pasta e não devem ser publicados.

## Importar o talão e o horário

- **Talão (PDF):** o PDF original enviado pelos recursos humanos (com texto). A app lê a remuneração base e o MRC (deduz a categoria e o escalão; se o valor corresponder a mais do que uma categoria, pede para escolher), a situação para o IRS, a taxa mensal, as linhas de acréscimos/trabalho extraordinário **e as linhas de desconto** (incidência, percentagem impressa e desconto), verificando cada uma: se desconto ÷ incidência não bater com a percentagem impressa, marca **A rever** com a diferença em euros. Fotografias ou digitalizações não funcionam; PDF com palavra-passe é recusado com explicação.
- **Horário (Excel .xlsx ou PDF com texto):** a app procura a linha dos dias (1, 2, 3…), a legenda dos turnos ("M (08:00 -> 15:30") e as ausências ("DS-Descanso Semanal"). Noites partidas na meia-noite (N até às 24:00 + continuação a partir das 00:00) juntam-se num só turno. Se o ficheiro tiver a equipa toda, a pessoa escolhe o seu nome e as outras linhas são ignoradas. O horário não diz quais turnos foram extra: marcam-se à mão.
- Também dá para **arrastar e soltar** ficheiros na janela ou **colar** um ficheiro copiado.
- Tudo é lido em memória neste dispositivo e descartado. Só fica guardado o que a pessoa confirmar. Nomes, NIF, NISS e IBAN nunca são guardados.
- O PDF é lido com o pdf.js (Mozilla, licença Apache-2.0, `lib/LICENSE-pdfjs.txt`), em Web Worker isolado. O Excel é lido por código próprio (`importar.js`), sem bibliotecas externas, com limites anti-zip-bomb e de trabalho (linhas, células, cadeias, pessoas).

## Código-fonte e versão publicada

- Esta pasta (`app`) é o código-fonte legível, incluindo testes e CI.
- Licença: todos os direitos reservados (ver LICENSE). Componentes de terceiros mantêm as suas licenças (pdf.js Apache-2.0, IBM Plex OFL).
