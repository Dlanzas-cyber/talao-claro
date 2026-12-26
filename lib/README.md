# lib/ — dependências vendorizadas

## pdf.js (Mozilla)

- **Versão:** 6.5.438 (build `legacy`, para compatibilidade com navegadores mais antigos)
- **Origem:** pacote npm oficial `pdfjs-dist`, descarregado de
  `https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz`
  (integridade do tarball verificada contra o registo npm: sha512
  `vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==`).
- **Ficheiros copiados do tarball** (`package/legacy/build/` → `lib/`):
  - `pdf.min.mjs` — SHA-256 `522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42`
  - `pdf.worker.min.mjs` — SHA-256 `b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31`
  - `LICENSE-pdfjs.txt` — licença Apache-2.0 do pacote.
- **Como é usado:** módulo ES carregado só ao importar um PDF
  (`import('lib/pdf.min.mjs')`), com Web Worker real
  (`GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.mjs'`). O parser corre
  fora do hilo principal e sem acesso ao `localStorage` da página.
- **Notas de segurança:** a opção `isEvalSupported` já não existe nesta versão
  (foi removida do pdf.js); mantém-se `disableFontFace: true` e a CSP da app
  continua sem `unsafe-eval`. A versão anterior (3.11.174) tinha o
  CVE-2024-4367 mitigado por `isEvalSupported: false`; esta atualização
  remove a dependência antiga.
- **Limitação:** módulos ES e workers não carregam a partir de `file://` na
  maioria dos navegadores; a importação de PDF precisa da app servida por
  http(s) (por exemplo, a versão publicada/instalada). Marcar turnos à mão e
  importar Excel/cópia continuam a funcionar a partir do ficheiro local.
- **Manutenção:** rever atualizações do pdf.js de poucos em poucos meses,
  substituir os dois ficheiros, atualizar versão e SHA-256 aqui, subir
  `VERSAO` em `sw.js` e correr `node --test`.
