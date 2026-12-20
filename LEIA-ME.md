# Talão Claro (versão 1)

App local para perceber e verificar o talão de vencimento a partir dos turnos. Os dados ficam só no dispositivo (localStorage).

## Como abrir
- No computador: abra `index.html` no navegador (Chrome, Safari ou Edge). Funciona sem internet.
- Para instalar no telemóvel como app, é preciso publicá-la num endereço https (por exemplo GitHub Pages, como o Rotor). Os dados continuam só no telemóvel de cada pessoa.

## Ficheiros
- `rules.js`: tabela salarial 2026 (AE e SRAP), regras do DL 62/79, tabelas de IRS 2026 e feriados nacionais. Os turnos e o feriado municipal são definidos por cada pessoa no perfil.
- `engine.js`: motor de cálculo (acréscimos, extraordinário, descontos estimados).
- `app.js`, `index.html`, `styles.css`: interface.
- `sw.js`, `manifest.json`, `icon.svg`: funcionamento sem internet e instalação.

## Ao alterar
Aumente `VERSAO` em `sw.js` para que quem já tem a app instalada receba a atualização.

## Privacidade
- A app não contém dados de ninguém: começa vazia e cada pessoa preenche o seu perfil.
- Não faz pedidos à internet: tudo é calculado e guardado no próprio dispositivo.
- Os testes com dados reais ficam fora desta pasta (`../testes-privados`) e não devem ser publicados.

## Importar o talão e o horário

- **Talão (PDF):** o PDF original enviado pelos recursos humanos (com texto). A app lê a remuneração base e o MRC (deduz a categoria e o escalão), a situação para o IRS, a taxa mensal e as linhas de acréscimos e trabalho extraordinário, que ficam no separador Comparar do mês a que respeitam. Fotografias ou digitalizações não funcionam.
- **Horário (Excel .xlsx ou PDF com texto):** a app procura a linha dos dias (1, 2, 3…), a legenda dos turnos ("M (08:00 -> 15:30") e as ausências ("DS-Descanso Semanal"). Noites partidas na meia-noite (N até às 24:00 + continuação a partir das 00:00) juntam-se num só turno. Se o ficheiro tiver a equipa toda, a pessoa escolhe o seu nome e as outras linhas são ignoradas. O horário não diz quais turnos foram extra: marcam-se à mão.
- Tudo é lido em memória neste dispositivo e descartado. Só fica guardado o que a pessoa confirmar. Nomes, NIF, NISS e IBAN nunca são guardados.
- O PDF é lido com o pdf.js (Mozilla, licença Apache-2.0, `lib/LICENSE-pdfjs.txt`), com `isEvalSupported: false`. O Excel é lido por código próprio (`importar.js`), sem bibliotecas externas.
