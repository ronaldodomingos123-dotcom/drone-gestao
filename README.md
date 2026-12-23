# Protótipo — Gestão de Aplicações com Drones Agrícolas (v1.7)

Protótipo **independente** de plataforma de gestão de aplicações com drones (cana-de-açúcar).
Não tem nenhuma ligação com o aplicativo de Acompanhamento Diário já em uso: outra pasta, outro
armazenamento (chaves `dap-proto-v1:` no navegador), sem servidor, sem banco externo, sem publicação.

> **Todos os dados são fictícios** (unidades, fazendas, pessoas, produtos e números), gerados por
> semente fixa para que a demonstração seja reproduzível.

## Como abrir

- **Uso direto:** abra `dist/index.html` em qualquer navegador (PC, Galaxy Tab, iPhone). Arquivo único, funciona offline.
  A fonte Inter é carregada da internet; sem conexão, usa a fonte do sistema.
- **A partir do código:**
  ```bash
  npm install          # instala typescript e esbuild (únicas dependências)
  npm run build        # checa tipos e gera dist/index.html
  npm test             # testes de regras de cálculo e validação (node:test)
  python3 tests/e2e/fluxo.py     # teste ponta a ponta (requer Playwright para Python)
  python3 tests/e2e/tratamento.py  # tratamento colado da OS, talhões da OS e sequência livre
  python3 tests/e2e/obstaculo.py   # conclusão com saldo = obstáculo; fechamento aplicado × obstáculos
  python3 tests/e2e/lancamento.py  # aplicado editável, ficha diária, desconto no talhão
  python3 tests/fixtures/gerar_pdfs.py tests/fixtures && python3 tests/e2e/pdf.py   # importação por PDF
  python3 tests/fixtures/gerar_pdfs.py tests/fixtures lote 12 && python3 tests/e2e/pdf_lote.py - [OS-real.pdf]   # lote no estilo da OS real
  python3 tests/fixtures/gerar_pdfs.py tests/fixtures replica && LOTE=tests/fixtures/replica python3 tests/e2e/pdf_lote.py - [OS-real.pdf]   # réplica geométrica: 1 a 110 talhões, várias páginas
  python3 tests/e2e/relatorios.py  # central de relatórios + CSV/Excel/PDF (abre os arquivos e confere)
  python3 tests/e2e/analise.py     # análise de produtividade A × B e planejamento
  python3 tests/e2e/rastreio.py    # rastreabilidade de OS e talhão
  python3 tests/e2e/unidade.py     # unidade/empresa opcional e criada na hora
  python3 tests/e2e/screens.py saida/   # capturas em desktop, tablet e iPhone
  ```

## Arquitetura

```
src/
  domain/      regras puras, sem interface (testáveis)
    types.ts        modelo de dados e hierarquias
    calc.ts         fórmulas (divisão protegida, tempos, áreas, doses)
    validation.ts   validação das 5 etapas do registro
    analytics.ts    indicadores e séries do dashboard
  data/
    demo.ts         gerador determinístico de dados fictícios
    repository.ts   interface de persistência + adaptador local (trocável por banco na Fase 4)
  ui/          componentes reutilizáveis (tabela, gráficos SVG, filtros, modal, ícones)
  modules/     telas (dashboard, aplicações, nova aplicação, cadastros, paradas, clima…)
  state.ts     estado da aplicação e filtros globais
  main.ts      menu, rotas e layout
tests/         testes unitários (node:test) e ponta a ponta (Playwright)
scripts/       build (arquivo único) e execução de testes
```

### Regras que evitam erro de cálculo

| Regra | Implementação |
|---|---|
| Área restante = planejada − aplicada acumulada | `calc.areaRestante` — pode ficar negativa; o excesso é **sinalizado**, nunca corrigido |
| % executado = aplicada ÷ planejada × 100 | `calc.percentualExecutado` — planejada 0 → "—" |
| Produtividade efetiva = área ÷ horas efetivas | `calc.produtividadeEfetiva` |
| Produtividade c/ paradas = área ÷ horas totais | `calc.produtividadeOperacional` |
| Divisão por zero | `calc.safeDiv` devolve `null`; a tela mostra "—" |
| Sem dupla contagem de área | A área existe só nos itens **OS × talhão** da operação; produtos e calda não carregam área |
| Dose ≠ volume de calda ≠ quantidade total | Grandezas e unidades separadas; `calc.quantidadeTotal` converte mL/g para L/kg |
| Operação noturna | Hora de término menor que a de início = virada do dia |
| Tempo parado ≠ tempo efetivo | Validação bloqueia efetivo + paradas > tempo total |

## Situação dos módulos (Fase 3)

| Módulo | Situação |
|---|---|
| Dashboard gerencial | Funcional (indicadores, metas, previsão de término, filtros) |
| Registro de campo (boletim do turno) | Funcional |
| Aplicações (lista, registro técnico, **corrigir/excluir com motivo**) | Funcional |
| Nova aplicação (formulário completo) | Funcional |
| Ordens de serviço | **Editável**: tabela de talhões (zona · talhão · área bruta · desconto previsto, com total), colar talhões da planilha, tratamento, concluir manualmente, reabrir, cancelar |
| Campanhas e tratamento | **Editável**: prazo e **tratamento** (conjunto de produtos com dose); colar a tabela da OS; resumo de insumos com totais; herdado pelas OS |
| Turnos e líderes, Fazendas e talhões (com unidades), Aeronaves, Pilotos e colaboradores, Produtos | **Editáveis** (criar, editar, excluir quando sem vínculo ou inativar) |
| Relatórios → Sequência de aplicação | Funcional: importar (colar do Excel **ou PDF da OS**), **sequência livre** (arrastar, digitar a posição, ▲▼), reimportar mantendo a ordem ajustada, concluir, copiar resumo, salvar imagem |
| Relatórios → Diário de aplicações | Funcional: exportar imagem, imprimir, **CSV/Excel/PDF** |
| Relatórios gerenciais e técnicos | **Funcional (Fase 3)**: Resumo por OS · Fazenda e talhão · Desempenho por aeronave · por operador · Planejado × realizado · Clima · Paradas · Evolução da campanha · Relatório técnico da aplicação — com período, filtros, data de geração e responsável; **CSV, Excel (.xlsx) e PDF** |
| Análise de produtividade | **Funcional (Fase 3)**: período A × B (anterior, semana anterior, ano anterior, livre), por aeronave/piloto/turno/fazenda; ha/h × meta, eficiência, tempo parado; exportação |
| Planejamento e metas | **Funcional (Fase 3)**: metas vigentes; por campanha: falta aplicar, dias até o prazo, término na meta e no ritmo real (faixa pessimista), ha/dia e drone-turnos/dia necessários |
| Fechamento do dia | **Funcional (v1.2)**: registra o dia pela ficha diária (janela, paradas, área por drone, real por fazenda/OS, clima); toda área vira voo com drone, piloto fixo e horário; rateio fazenda × drone estimado e editável que fecha os dois totais; bloqueia se o total não fecha ou se o clima é implausível |
| Estações meteorológicas | **Funcional (v1.1)**: importa o relatório **horário** e/ou **diário** da plataforma da estação (Excel/CSV), liga fazenda ↔ estação (automático pelo FN), gráficos e registros por estação, clima de cada aplicação com alertas; entra no detalhe da operação, no Diário e nos relatórios Clima e Técnico |
| Histórico e auditoria | Funcional: toda alteração com data, usuário, motivo e antes/depois; **rastreabilidade** de OS e talhão (voos, paradas, lançamentos, alterações, acumulado), exportável |
| Configurações | Metas, limites, **base própria**, **backup/restauração** |

## Fase 3 — gestão e relatórios

- **Um relatório = um objeto de dados** (`src/domain/relatorios.ts`): seções com colunas tipadas e números crus. A tela, o CSV, o Excel e o PDF só formatam, então mostram os mesmos números — e os números vêm das mesmas funções do painel (teste automático confere programado, aplicado, obstáculos, área do período, ha/h e tempo parado).
- **CSV**: padrão do Excel brasileiro (";" e vírgula decimal, UTF-8 com BOM); horas em minutos.
- **Excel (.xlsx)**: números como números (somáveis), datas como data, % como percentual, horas em [h]:mm; cabeçalho e totais formatados.
- **PDF**: A4 paisagem (retrato no relatório técnico), cabeçalho com período/filtros/gerado em/responsável, cabeçalho de tabela repetido a cada página, totais e "Página X de Y".
- Responsável: campo na tela do relatório (fica salvo no aparelho). Sem login, é um nome digitado — não é identificação verificada (isso é Fase 4).
- Bibliotecas, embutidas e carregadas só ao exportar: **jszip** 3.10 (MIT) e **pdf-lib** 1.17 (MIT). Nada é enviado pela internet.
- Toda área vem de voo (Fechamento do dia ou Registro de campo). Aplicado lançado sem voo em versões anteriores (v0.9.3–v1.1) continua contando na área, fora do ha/h.

## Paradas e tempos no relógio (v1.7.7)

- Paradas, Dashboard (tempo efetivo, total, parado e "Motivos de parada") e Relatório de paradas passam a mostrar o tempo no RELÓGIO: paradas de drones diferentes no mesmo horário contam uma vez (ex.: "Problemas de equipe" 13:20–18:30 = 5h10, e não 7h50 somando os dois drones). A soma por drone (horas-drone) continua ao lado e é a base das porcentagens sobre o tempo dos voos e do ha/h por drone.
- Quando um drone para e o outro segue aplicando, esse horário conta como efetivo (alguém aplicava) e também como parado (houve parada registrada).

## Tempo efetivo da operação (v1.7.6)

- No Diário, "Efetivo da operação" = tempo em que pelo menos um drone estava aplicando (drones trabalhando ao mesmo tempo contam uma vez: união dos intervalos de voo menos paradas). "Parado" = tempo dentro da janela dos voos em que nenhum drone aplicava. A soma por drone aparece à parte (é a base do ha/h por drone).

## Linha do tempo editável (v1.7.4)

- Cada evento da linha do tempo do Diário é clicável, com o ícone ⚙ (Líder/Gestor; v1.7.5: o evento inteiro abre a edição e o painel mostra a dica; o mesmo evento nos dois drones aparece uma vez mesmo quando intercalado): muda a hora de início/fim do voo, a hora/motivo/observação da parada ou a hora da retomada, nos drones marcados (dá para corrigir só um drone). "Excluir parada" remove a parada inteira. Início e fim do voo não se excluem por aqui.
- O tempo efetivo do voo é ajustado pela diferença (parada mais longa = menos efetivo), sem passar da jornada. Horários fora do voo são recusados. Tudo vai para a auditoria e, com a nuvem, sobe para a equipe.

## Correção: dois turnos no mesmo dia; recuperar voos; observações editáveis (v1.7.3)

- **Correção importante:** gravar o fechamento de um turno substituía os voos já gravados na MESMA data para os MESMOS drones, mesmo de OUTRO turno (ex.: o 2º turno apagava o 1º com o mesmo drone). Agora só é substituído o fechamento do mesmo dia, mesmo turno e mesmos drones (regravar = corrigir); voos de outro turno são mantidos e a prévia avisa que o fechamento soma.
- **Recuperar voos** (Nuvem e acesso → Versões anteriores, Gestor): lista os voos que existiam numa versão anterior e não existem mais hoje; devolve só os marcados (com as paradas), sem mexer no resto; fica na auditoria. Requer a função `ler_versao` no banco (`supabase/atualizacao-v1.7.3.sql`, já incluída no `schema.sql`).
- **Observações do Diário**: botões Editar e Excluir (Líder/Gestor); vale para todos os voos do dia com o mesmo texto; as notas técnicas automáticas ficam como estão. Na importação do app de acompanhamento, observação que já está em outro turno do mesmo dia não é repetida.
- **Linha do tempo**: o mesmo evento, na mesma hora, nos dois drones aparece uma vez (com os dois drones).

## Diário: imagem e observações (v1.7.2)

- Imagem exportada: o cabeçalho (data, campanha, turno · líder) não quebra linha, para não sobrepor os cartões quando a imagem usa a fonte do sistema.
- Observações: só o que foi digitado (ficha / app de acompanhamento). As notas técnicas automáticas ("Fechamento do dia…", "Data corrigida…") continuam no registro de cada voo, mas não aparecem no Diário; texto igual em vários drones aparece uma vez.
- Rodapé: "Dados fictícios" só aparece com a base de demonstração.

## Menu lateral recolhível (v1.7.1)

- No computador, o botão **‹** no topo do menu lateral recolhe o menu: o conteúdo passa a usar a largura toda da tela. O **☰** no topo abre o menu por cima (gaveta) e o botão **›** fixa de novo. A escolha fica gravada no aparelho.
- As imagens exportadas (Diário, Sequência, Dashboard) usam a largura da tela quando ela é maior que a mínima de exportação; com o menu recolhido a imagem sai mais larga (ex.: Diário de 1.200 para 1.392 px de conteúdo numa tela de 1.440 px, em resolução 2×).

## Nuvem e acesso pela equipe (Fase 4 · v1.7)

**Como funciona**
- Um link (GitHub Pages, pasta `docs/`) abre sempre a versão mais nova do app, no celular ou no computador.
- Os dados ficam numa tabela do Supabase (projeto próprio do protótipo). Cada aparelho guarda uma cópia e funciona sem internet; ao voltar a conexão, o que ficou pendente é enviado.
- **Sem login: só leitura.** Para gravar, entra-se com e-mail/senha. Perfis: **Gestor** (tudo, inclusive usuários e restaurar versões), **Líder** (lança o dia a dia; não altera campanhas, metas, safra, aeronaves, colaboradores, turnos, produtos, unidades, limites nem troca a base inteira), **Visualizador** (só vê).
- As regras valem **no banco** (`supabase/schema.sql`: RLS + funções), não só na tela: quem não tem permissão não grava mesmo chamando a API direto.
- Cada gravação leva a versão-base: se outra pessoa gravou antes, as alterações são **mescladas item a item** (`src/domain/mesclar.ts`) e reenviadas; o mesmo item alterado pelos dois fica com a versão de quem enviou por último e o app avisa.
- Histórico: as últimas 60 versões ficam guardadas; o Gestor pode voltar a qualquer uma (a atual também é guardada antes).
- A auditoria passa a registrar a parte do e-mail antes do @ de quem estava logado (informado pelo app; o controle de quem PODE gravar é do banco).
- Modo local (`?modo=local`): o app não usa a nuvem (testes ou uso isolado), com aviso na faixa.

**Configurar (uma vez)**
1. Supabase → SQL Editor → colar `supabase/schema.sql` com o e-mail do Gestor no lugar de `__EMAIL_GESTOR__` → Run.
2. Authentication → Users → Add user → Create new user (e-mail do Gestor, senha, **Auto Confirm User**). O plano grátis só envia e-mail para membros da equipe do projeto (2 por hora), então as contas da equipe são criadas assim, com senha provisória; a pessoa troca a senha no app.
3. Authentication → URL Configuration → Site URL = endereço do GitHub Pages.
4. GitHub → Settings → Pages → Deploy from a branch → `main` / `/docs`.
5. Abrir o link, entrar como Gestor, "Nuvem e acesso" → **Enviar dados deste aparelho** (no aparelho que tem a base real) → **Testar segurança da nuvem** (precisa dar 12/12).

**Testes**
- `bash tests/sql/rodar_teste_rls.sh` — 45 verificações das regras do banco num PostgreSQL 16 local (sem login, visualizador, líder, gestor, e-mail não confirmado, conflito de versão, histórico, último gestor).
- `python3 tests/e2e/nuvem.py` — 34 verificações de tela com o mesmo schema.sql num PostgreSQL local (só o login e o gateway HTTP são simulados): dois aparelhos, leitura sem login, Líder lançando, Gestor recebendo, conflito com aparelho sem internet, teste de segurança, restauração, modo local.
- Os demais testes de tela rodam em modo local.

**Limites conhecidos desta etapa**
- A sincronização envia a base inteira a cada gravação (adequado para equipe pequena; o tamanho atual é de centenas de KB).
- A atualização entre aparelhos é por verificação a cada 10 s (não é instantânea).
- O projeto grátis do Supabase pausa após cerca de 1 semana sem uso (reativar no painel).
- Ainda não testado contra o projeto real a partir deste ambiente (a rede daqui não alcança o Supabase): o botão "Testar segurança da nuvem" faz essa conferência no navegador do usuário.

## Diário mais enxuto na imagem/PDF (v1.18.1)

- "Exportar imagem" e "Exportar PDF" do Diário vão só até "Para onde foi o tempo de cada drone": saem a linha do tempo, a nota do rodapé, os subtítulos explicativos das seções, as legendas dos cartões (início/término/jornada) e as fórmulas dos cartões de ha/h. Observações só entram se houver alguma digitada. Os cartões do resumo operacional ocupam a largura toda. Na tela nada muda. Com os dados de 17/12, a página do PDF ficou ~27% mais curta.

## Relatórios → Caderno de calda (v1.18.0)

- Novo item em Relatórios: registro de cada calda do turno (ha com atalhos 4/8/12/20/40/60, OS, receita, horário, real acumulado do DJI, temperatura, umidade, vento e Delta T de Stull 2011 com faixa 2–8), sobra do turno anterior e sobra na bomba.
- Abas OS do turno (taxa = volume ÷ área, insumos somados das caldas — calda com várias OS é dividida igualmente —, erro %), Relatório (mensagem do WhatsApp, informativo e tabela para o Excel, com Copiar) e Turnos (abrir, excluir, fechar turno levando a sobra para o próximo).
- Turnos salvos no dataset (`cadernoCalda`), sincronizados com a nuvem como o resto (Líder/Gestor gravam; Visualizador só lê). OS sugeridas a partir das OS cadastradas.
- Testes: `tests/caderno.test.ts` (4), `tests/e2e/caderno_calda.py` (15).

## PDF sem borda (v1.17.2)

- "Salvar PDF" da Sequência, do Diário e da Programação: a página tem a largura do A4 e a altura proporcional à imagem, que ocupa a folha inteira (sem margem branca); a moldura cinza da imagem caiu de 16 para 8 px. O Mapa de aplicação continua em A4 deitado exato, com margem, para impressão. Testes: `imagem_pdf.py` (10), `mapa_aplicacao.py` (28).

## Sequência: cartões compactos na imagem/PDF (v1.17.1)

- Na imagem/PDF, cada OS dos cartões Concluídas / Em andamento / A seguir ocupa uma linha só (número · fazenda · selo da OS · área; obstáculo logo abaixo da área), com espaçamento menor; a dica "Mude em Concluídas na lista" fica só na tela. Testes: `seq_imagem.py` (10), `seq_todas.py` (25), `imagem_pdf.py` (10).

## Imagens mais nítidas, Salvar PDF e OS em destaque (v1.17.0)

- "Salvar imagem" (Sequência, Diário, Programação, Dashboard) gera em resolução 3× e com letras um pouco maiores (rótulos e legendas pequenos crescem mais); cabeçalho do Diário e tabela da Sequência mantêm o tamanho da tela para não cortar.
- Novo "Salvar PDF" na Sequência, no Diário e na Programação: 1 página com a imagem em alta resolução — A4 deitado para imagem larga, A4 em pé até 1,5× mais alta, ou uma página da largura do A4 e da altura do conteúdo (Diário longo), sem cortar.
- Na imagem/PDF: campo de data como dd/mm/aaaa; subtítulo do Diário inteiro; trecho estreito da barra de paradas mostra só o tempo; detalhe da fazenda na Sequência quebra linha em vez de "…"; sem espaço vazio no fim; cabeçalho do Diário com turno/líder comprido passa os cartões para a linha de baixo; linha do tempo longa quebra em linhas.
- Sequência: número da OS em selo azul ao lado da fazenda (tabela) e abaixo do nome (cartões), também na tela.
- Testes: `tests/e2e/imagem_pdf.py` (10, novo); `prog_imagem.py` (12) e `seq_todas.py` (25) ajustados à nova resolução/botões.

## Sequência: cartão "Concluídas" compacto na imagem/PDF (v1.16.9)

- Como o "A seguir", o cartão "Concluídas (no período)" mostra só as 6 primeiras na imagem/PDF, com "e mais N concluídas · X ha — lista completa na tabela abaixo"; a folha fica menor e mais legível. Teste: `tests/e2e/seq_todas_campanhas.py` (8).

## Correção: editar horas em voo gravadas pelo fechamento (v1.16.8)

- Editar um registro de horas em voo criado pelo Fechamento do dia (que guarda o turno) acusava "já tem registro … que cruza este período" — o próprio registro. Agora a edição substitui o registro pelo id e mantém o turno; no Diário, com dois turnos no dia, abre o do turno filtrado. Teste: `tests/e2e/diario_editar_tempo.py` (8).

## Diário: editar o tempo de cada drone (v1.16.7)

- No quadro "Para onde foi o tempo de cada drone", botão **Editar** por drone: abre as horas em voo (app do drone) do dia — no ar, área, voos, calda —, pré-preenchidas com o que está no quadro (KML) ou com o registro existente; salvar grava/atualiza o registro e o quadro recalcula. Teste: `tests/e2e/diario_editar_tempo.py` (7).

## Sequência: "Todas as campanhas" (v1.16.6)

- Nova opção no seletor de campanha (padrão quando não há escolha salva): OS de todas as campanhas, em andamento e concluídas, na ordem única. Com "Concluídas de/até": as concluídas no período (de qualquer campanha) + as em aberto; cada linha mostra a campanha; vale para tabela, cartões, imagem e exportações. Teste: `tests/e2e/seq_todas_campanhas.py` (7).

## Diário: Editar turno — data, turno e líder (v1.16.5)

- "Trocar turno" vira **Editar turno**: muda a **data**, o turno e/ou o líder de um turno já lançado; voos (`data` e `fechamentoDia`), paradas (mesma hora, novo dia) e "turno sem aplicação" vão juntos. Recusa se a nova data já tem voos do mesmo turno com os mesmos drones. Fica no Histórico. Testes: `tests/calc.test.ts` (87), `tests/e2e/turno_noturno.py` (13).

## Insumos por talhão também com 1 produto (v1.16.4)

- O quadro "Insumos por talhão" (Fechamento do dia e Aplicado da OS) aparece para toda OS com produto na calda (antes só com 2+); OS com calda vazia mostra o aviso "sem produtos" para cadastrar a calda. Teste: `tests/e2e/insumo_fechamento.py` (12).

## Turno noturno sem depender do turno cadastrado; Trocar turno no Diário (v1.16.3)

- A madrugada de um fechamento que passou da meia-noite é reconhecida mesmo com o turno errado (ex.: gravado como 1º turno): o fechamento passa a marcar `diaSeguinte` no voo e, nos já gravados, vale o próprio fechamento (voo que atravessa a meia-noite → os que começam antes do horário dele são da madrugada). Diário mostra 18:40 → 05:00 +1 dia, jornada e clima certos.
- **Trocar turno** no Diário (ao lado de Excluir turno): muda turno e líder dos voos de um turno lançado no dia, sem mexer em áreas e horários; fica no Histórico. Teste: `tests/e2e/turno_noturno.py` (9).

## Diário: horas reais do turno noturno (v1.16.2)

- Com os voos da madrugada no dia da ficha (v1.15.1), o Diário mostrava a hora inicial/final pelo menor horário (ex.: 01:08 / 01:08 +1 dia). Regra única em `src/domain/turnoNoturno.ts` (turno que passa da meia-noite e voo que começa antes do início do turno = madrugada, +24 h): o Diário mostra 18:40 → 05:00 +1 dia, a linha do tempo fica na ordem real, a edição de pausas usa o dia certo e o clima da estação usa a mesma regra. Teste: `tests/e2e/turno_noturno.py` (5).

## Fechamento do dia: insumos por talhão na prévia (v1.16.1)

- Na **Prévia e conferência**, para cada OS do dia com 2+ produtos, quadro **"Insumos por talhão · OS …"** com a área estimada do fechamento por talhão: desmarca o produto onde não entrou e o rodapé mostra a área com cada produto. Ao gravar o fechamento, a marcação vai para a OS (`gravarSemProdutos`, com Histórico); a janela Aplicado da OS usa o mesmo dado. Teste: `tests/e2e/insumo_fechamento.py` (10).

## Insumos por talhão ao fechar a área (v1.16.0)

- Na janela **Aplicado da OS**, com 2+ produtos na calda, quadro **"Insumos por talhão"**: desmarca o produto nos talhões em que não foi aplicado (ex.: OS com 2 tratamentos, talhões sem ALTACOR). Grava em `ItemOS.semProdutos`, registra no Histórico e aparece no detalhe da OS. Relatório "Produtos aplicados", ficha da operação, Diário, consumo/dose de Produtos e insumos e o Mapa (quadro do talhão e filtro por produto) contam o produto só nos talhões que o receberam (`src/domain/insumoTalhao.ts`). A área aplicada da OS não muda. Testes: `tests/calc.test.ts` (86), `tests/e2e/insumo_talhao.py` (9).

## Ordens de serviço: filtro "Situação da OS" (v1.15.2)

- Novo campo na barra de filtros das Ordens de serviço: Todas, **Em aberto (a aplicar)** = aberta + em execução, Aberta (não iniciada), Em execução, Concluída, Cancelada. "Limpar" volta a Todas. Teste: `tests/e2e/os_situacao.py` (9).

## Fechamento: turno que passa da meia-noite (v1.15.1)

- Ficha de turno noturno (ex.: 16/12 18:40 → 17/12 05:00) não acusa mais "A data não pode estar no futuro" no voo depois da meia-noite, e **todos os voos do turno entram no dia da ficha** (Diário, Painel e relatórios contam no dia em que o turno começou). O clima da estação para o voo da madrugada continua buscado no dia seguinte (turno noturno pelo cadastro do turno). Teste: `tests/e2e/turno_noturno.py` (4).

## Sequência: concluídas saem da lista e botão Renumerar (v1.15.0)

- "Concluídas na lista" (substitui "Só o que falta fazer"): todas, últimos 3/7/15/30 dias ou nenhuma; padrão **últimos 7 dias** (conta do último dia com aplicação). Em aberto sempre aparecem; tabela, cartões, imagem e exportações seguem a regra; a escolha fica guardada. Botão **Renumerar**: refaz 1..N na ordem atual, em aberto primeiro, sem mudar a ordem. Testes: `tests/calc.test.ts` (85), `tests/e2e/seq_periodo.py` (15), `obstaculo.py` (28).

## Sequência: ordem única e fixa (v1.14.0)

- Uma só ordem para todas as campanhas (número fixo em `sequenciaGeral`): a tela da campanha e "Todas em andamento" mostram a mesma ordem e o mesmo número; filtros (período, campanha, só o que falta, busca) só escondem linhas. OS nova ganha o próximo número, no fim; campanha concluída não muda os números das outras. Ao reordenar, renumera com as em aberto primeiro e as concluídas depois. A posição dentro da campanha (`sequencia`) acompanha a ordem única. Testes: `tests/calc.test.ts` (ordem única), `tests/e2e/seq_todas.py` (25), `seq_periodo.py` (13).

## Mapa: imagem em alta resolução e Salvar PDF (v1.13.2)

- **Salvar imagem** redesenha o mapa fora da tela, maior e em dobro de resolução (linhas nítidas, satélite um nível mais detalhado), espera o satélite carregar e acrescenta escala gráfica; mostra a mesma região da tela. Novo **Salvar PDF**: página A4 deitada com o mapa e a coluna lateral (montado no motor de exportação, carregado só ao usar). Teste: `tests/e2e/mapa_aplicacao.py` (28).

## Mapa: foco nos talhões pintados (v1.13.1)

- Com talhões pintados (campanha, produto, período), o mapa abre aproximado neles (opção "Aproximar nos talhões pintados"), os demais talhões ficam com contorno apagado, só aparecem os nomes das fazendas pintadas e a restrição de voo só nelas (opção "em todas as fazendas" para o mapa inteiro). Teste: `tests/e2e/mapa_aplicacao.py` (27).

## Mapa: filtro por produto (v1.13.0)

- Novo filtro **Produto** no Mapa de aplicação (ou clique na linha do produto na tabela): o mapa pinta só os talhões onde aquele produto foi aplicado (calda da operação; nos lançamentos, a da OS) ou está programado (OS cuja calda o leva). Combina com fazenda e período; a legenda, a tabela e a imagem salva mostram o produto. Teste: `tests/e2e/mapa_aplicacao.py` (25).

## Mapa: dose usada no bloco de produtos (v1.12.3)

- A coluna **Dose** dos produtos no Mapa passa a ser a dose **usada** nas aplicações (quantidade ÷ área); antes mostrava a dose da calda cadastrada na campanha, que pode estar diferente. Teste: `tests/e2e/mapa_aplicacao.py` (18).

## Mapa: só os produtos usados (v1.12.2)

- No Mapa de aplicação, o bloco de produtos mostra só os **usados no período** (ou na campanha, sem período); os da calda sem uso não aparecem e a nota diz quantos são. Teste: `tests/e2e/mapa_aplicacao.py` (17).

## Mapa: filtro de período (v1.12.1)

- No **Mapa de aplicação**, campos **De / Até** e atalhos (Campanha toda, Últimos 30 dias, Últimos 7 dias). Com período, só contam as aplicações dentro dele e as OS que saíram nele ou foram aplicadas nele: separa a 1ª da 2ª aplicação da mesma campanha (a 2ª precisa estar numa OS própria). No talhão, quando a última aplicação ficou fora do período, aparece a data dela. Teste: `tests/e2e/mapa_aplicacao.py` (15).

## Mapa de aplicação com satélite (v1.12.0)

- Aba **Mapa de aplicação** (grupo Operação): os talhões de **todas as fazendas** do mapa da safra (KML) sobre a imagem de satélite (**Esri World Imagery**, com a fonte citada no mapa), com zoom e arrastar no computador e no celular. Cada talhão é pintado pela situação na campanha: aplicado (≥ 95%), em parte, programado a aplicar, OS concluída com saldo (obstáculo) ou sem OS; restrição de voo do KML com contorno vermelho tracejado. Camadas com liga/desliga (satélite, situação, restrição, nomes).
- Ao tocar no talhão: campanha, OS, aplicado × programado, última aplicação e drone, produtos e doses (ou os previstos), área plantada, estágio, último corte e variedade (do KML). Ao lado: legenda com nº de talhões e ha, **Produtos da campanha** (dose e quantidade usada = dose × área) e o aplicado por fazenda.
- **Importar mapa (KML)** (Gestor): o mapa (~3 MB) fica **à parte da base de dados**, numa tabela própria na nuvem (`mapa_talhoes`, lida só por quem tem acesso e gravada só pelo Gestor, via `salvar_mapa`) e numa cópia no aparelho (IndexedDB), baixada de novo só quando muda. Os talhões do app são ligados pela zona (= código da fazenda) + número do talhão. **Precisa rodar `supabase/atualizacao-v1.12.0-mapa.sql`.**
- **Salvar imagem** monta o PNG por partes (satélite + talhões + nomes, e a lateral com legenda e produtos).
- Testes: `tests/e2e/mapa_aplicacao.py [mapa.kml]` (10), RLS `tests/sql/rodar_teste_rls.sh` (64, com 9 do mapa).

## Relatório "Produtos aplicados — base para filtro" (v1.11.0)

- Novo relatório em **Relatórios**: uma linha por produto × talhão × operação (e lançamentos sem horário, com a calda da OS), com data, turno, início/fim, OS, campanha, unidade, FN, fazenda, talhão, zona, drone, operador, área, **área única**, produto, código, classe, dose (real ou planejada), quantidade (dose × área), lote, calda (L/ha) e volume de calda. Usa os filtros de período, campanha, unidade, fazenda, OS, aeronave e operador, mais um filtro de **Produto**.
- **Excel**: abre direto na aba "Produtos aplicados" com **filtro pronto e cabeçalho congelado**; abas "Por OS x produto" e "Por fazenda x produto" (área, quantidade, dose média) e "Sobre" (período, filtros, notas). O PDF traz os indicadores e os dois resumos; a base linha a linha sai no Excel e no CSV.
- Excel com várias abas: qualquer seção pode ir para uma aba própria (`aba`), com filtro e cabeçalho congelado. Teste: `tests/e2e/rel_produtos.py` (quantidades conferidas por conta própria).

## Sequência: período mostra também as em aberto (v1.10.4)

- Com **Concluídas de / até** preenchido, a tabela (e o CSV, Excel e PDF da Sequência) mostra as OS concluídas no período **e todas as que estão em aberto** (em andamento e a seguir), na ordem da sequência. Teste: `tests/e2e/seq_periodo.py`.

## Sequência: fechamento só na tela (v1.10.3)

- O bloco "Fechamento — aplicado × obstáculos" da Sequência continua na tela, mas não sai mais no **Salvar imagem** nem na impressão (o PDF da Sequência já não tinha esse bloco). Teste: `tests/e2e/seq_imagem.py` (10).

## Diário: drone que não operou (v1.10.2)

- **Adicionar observação** ganhou a opção **Drone que não operou no dia**: escolhe o drone sem voo naquele dia, o motivo (manutenção, quebra/falha, falta de piloto, sem programação para os dois, reserva, clima, outro) e um detalhe opcional. Aparece nas Observações com o nome do drone parado ("DR-02 · Não operou — Manutenção: …"), na imagem, no PDF e no Excel do dia; editar e excluir como as outras. Fica guardada no 1º voo do dia, sem mudar o banco. Teste: `tests/e2e/obs_drone_parado.py`.

## Programação: salvar imagem (v1.10.1)

- Botão **Salvar imagem** na aba Programação: PNG da aba inteira (cabeçalho com safra, meta e data de geração, cartões, "Ver mais indicadores" aberto, tabela mês a mês completa, gráficos, diagnóstico e premissas), sempre em largura de computador (1.200 px, resolução 2×), também quando gerado no celular. No celular abre o compartilhamento.
- Correção: a área invisível de "passar o mouse" dos gráficos podia sair preta nas imagens. Teste: `tests/e2e/prog_imagem.py`.

## Programação: potencial de aplicação (v1.10.0)

- Gráfico novo **Potencial de aplicação por mês**: uma barra por mês da safra com o que dá para programar e a equipe dá conta (dias do mês − horas médias paradas por vento e chuva nas Uniports ÷ 24, × ha/dia realista do drone), valor fixo em cima e o potencial acumulado embaixo; programado e aplicado do mês ao lado.
- **Acumulado da safra** ganha a linha "Potencial de aplicação" até hoje e os cartões potencial × programado × aplicado (% do potencial), com aviso quando o aplicado passa do programado (data de saída das OS a conferir).
- O histórico das Uniports entra só como fonte de dias perdidos por clima; produtividade e aproveitamento são do drone. Teste: `tests/e2e/programacao.py` (23).

## PDF: indicadores legíveis (v1.9.1)

- No PDF dos relatórios, os cartões de indicadores ficam em grade (até 6 por linha, 3 no retrato), com o nome em até duas linhas e o valor inteiro (a letra diminui se precisar). Antes, os 14 indicadores da "Programação e ritmo" ficavam numa linha só e saíam cortados ("APLICADO...", "3.05..."). Teste: `tests/e2e/pdf_indicadores.py`.

## Programação (v1.9.0)

- Nova aba **Programação** (Operação): meta da safra mês a mês. Dias que faltam − dias perdidos por clima (vento + chuva, histórico das Uniports ÷ 24) = dias aptos; dias aptos × ha/dia realista (drones × horas × ha/h × aproveitamento = 302 ha) = meta programável; o que falta distribuído pela capacidade = meta necessária.
- Real automático: **programado** = área das OS pela data em que saíram; **aplicado** = lançamentos; OS liberadas ainda por aplicar e quanto falta programar.
- Ritmo atual (30 dias), dias necessários e data prevista de término × prazo; gráfico acumulado (aplicado, programado, caminho necessário); diagnóstico (2 turnos × 1 turno, parados por motivo).
- Premissas editáveis só pelo Gestor (guardadas junto das metas, já protegidas no banco). Relatório "Programação e ritmo" em Relatórios (CSV, Excel, PDF). Teste: `tests/e2e/programacao.py`.
- Correção: Configurações não abria se as metas tivessem campos a mais.

## Sequência: números sem "S" e imagem mais curta (v1.8.4)

- A posição na sequência aparece só com o número (18, 19…), sem o "S", na tela, nos cartões, no fechamento e no "Copiar resumo".
- Em "Salvar imagem", o cartão "A seguir" mostra só as 6 primeiras e "e mais N fazendas · X ha"; a lista completa continua na tabela. Na tela nada muda. Teste: `tests/e2e/seq_imagem.py`.

## Sequência: período de concluídas não fica guardado (v1.8.3)

- O filtro "Concluídas de / até" virou só consulta: não fica guardado ao sair da tela. Ao voltar, a Sequência abre de novo só com o que falta fazer.
- Marcar "Só o que falta fazer" limpa o período; com o período preenchido, a caixa aparece desmarcada (os dois não ficam ativos juntos).

## Aplicações: exportar Excel (v1.8.2)

- Botão "Exportar Excel" na tela Aplicações: baixa, com os filtros da tela, a base completa — uma linha por operação (data, dia da semana, turno, líder, início, fim, duração, tempo efetivo, tempo parado, tempo em voo do KML, área, ha/h efetivo, aeronave, operador, OS, fazenda, campanha, talhões, status), cada parada e os dias sem aplicação (e áreas lançadas sem horário, se houver).
- O mesmo conteúdo está em Relatórios → "Registros de aplicação (base completa)", também em CSV e PDF. Teste: `tests/e2e/aplicacoes_excel.py`.

## Dashboard: área por mês (v1.8.1)

- O cartão "Área aplicada × planejado" ganha a chave Dia | Mês. Em Mês: uma barra por mês e a meta do mês (meta diária × dias do mês dentro do período e da campanha; meses incompletos proporcionais). O detalhe do mês mostra % atingido, dias com aplicação, dias sem aplicação com o motivo mais comum e dias sem registro.
- "Mês" só fica disponível quando o filtro cobre dois meses ou mais; a escolha fica lembrada no aparelho. Teste: `tests/e2e/dashboard_mes.py`.

## Acesso restrito (v1.8.0)

- Sem login o app não mostra nada: abre a tela "Acesso restrito" com e-mail e senha. Nenhum dado da nuvem fica no aparelho de quem não entrou.
- Só lê os dados quem o Gestor liberou em "Usuários e perfis" (Gestor, Líder ou Visualizador). Conta criada sem liberação vê "ainda não foi liberado" e nada mais.
- No banco: a leitura pública foi retirada; a tabela só é lida por conta logada, com e-mail confirmado e liberada (`meu_papel()` devolve `sem_acesso` para as demais). Banco já existente: rodar `supabase/atualizacao-v1.8.0-acesso-restrito.sql` no SQL Editor depois de publicar esta versão.
- Sair, ou perder a liberação, apaga a cópia dos dados da nuvem guardada no aparelho.
- Recomendado no Supabase: desligar o cadastro livre de contas (Authentication → Sign In / Providers → "Allow new users to sign up").

## Diário: adicionar observação (v1.7.38)

- Cartão Observações ganha "Adicionar observação" (Gestor e Líder): escolhe os drones e escreve o texto (anomalias, ocorrências). Grava num voo de cada drone do dia, de preferência um sem texto digitado, mantendo as notas automáticas. Aparece no Diário, na imagem, no PDF e no Excel; edita e exclui como as demais. Registro no Histórico.

## Sequência: "Todas concluídas" (v1.7.37)

- No seletor de campanha, grupo Concluídas, a opção "Todas concluídas" junta as OS de todas as campanhas já terminadas (cada linha diz a campanha). Funciona com a consulta "Concluídas de / até" e com as exportações. É só consulta: subir, descer e arrastar não mudam a ordem nessa visão.

## Sequência: consultar concluídas por período (v1.7.36)

- Campos "Concluídas de / até" na Sequência: mostram só as OS concluídas nesse intervalo (tabela, cartão "Concluídas no período" e fechamento aplicado × obstáculos), com um aviso que resume quantas OS, aplicado e obstáculo. O topo continua com a campanha inteira. Botão "Limpar período"; o período fica guardado no aparelho.
- Data da conclusão = último dia com aplicação na OS (voo ou lançamento). Aparece na linha ("concluída dd/mm/aaaa"), no fechamento e na coluna "Concluída em" de CSV/Excel/PDF, que também seguem o período.

## Relatório "Conferência de área no período" (v1.7.35)

- Novo relatório só com a área aplicada entre a data inicial e a final (voos + áreas do Fechamento do dia/lançamentos): por OS (área no período, dias, 1º e último dia, com programado e acumulado só de referência), por dia e por dia × OS (talhões, origem e aeronaves). Serve para bater com o lançamento do prestador. Respeita os filtros de campanha, unidade, fazenda e OS. CSV, Excel e PDF como os demais.
- Resumo por OS ganha a coluna e o indicador "Aplicado no período" (o "Aplicado" continua sendo o acumulado até a data final).

## Produtos: classe editável direto na tabela (v1.7.34)

- Em Produtos e insumos, a coluna Classe virou um seletor (Inseticida, Fungicida, Fertilizante foliar, Adjuvante, Maturador, Herbicida). Trocar grava na hora e registra no Histórico. Fora do perfil Gestor o seletor fica bloqueado.
- Motivo: produto criado pela importação da OS recebe a classe do tipo da campanha (ex.: adjuvante e fertilizante de uma campanha de fungicida entram como Fungicida); agora a correção é feita numa tela só.

## Produtos: dose por hectare e área aplicada (v1.7.33)

- Tabela de Produtos e insumos ganha "Área aplicada" (soma das operações do período que usaram o produto) e "Dose por hectare" (média ponderada pela área, com a dose real ou, sem ela, a planejada). Quando a dose variou no período, aparece "de X a Y".
- Segue os filtros da tela (período, campanha, unidade, fazenda). A unidade da dose aparece junto do número (substitui a coluna "Unidade de dose").

## Motivo "Temperatura acima do limite" (v1.7.32)

- Novo motivo de parada e de dia sem aplicação, contado junto com vento, umidade, chuva e orvalho como parada climática. Nome curto nos gráficos: "Temperatura".
- Na leitura do texto: "temperatura", "temp" ou "calor" vira esse motivo.

## Diário: progresso das campanhas em linhas (v1.7.31)

- Resumo operacional e Progresso das campanhas ficam um embaixo do outro, cada um na largura toda (sem o espaço vazio ao lado do progresso).
- Progresso: uma linha por campanha com barra, %, feito, falta, programado, dias de operação e término (previsão no ritmo real até o dia). Cerca de um terço da altura do formato anterior com anéis.
- Campanhas sem aplicação no dia, quando outra aplicou, ficam numa linha recolhida que já resume % / falta / término e abre ao tocar.
- Nome de campanha repetido ganha "OS de dd/mm" (início da campanha) para diferenciar.
- No celular, cada campanha vira nome, barra e os números em duas linhas.

## Motivo "Aguardando programação" (v1.7.30)

- Novo motivo de parada e de dia sem aplicação: "Aguardando programação" (sem OS liberada para aplicar). Nome curto nos gráficos: "Programação".
- Na leitura do texto: "aguardando programação/OS/ordem" vira esse motivo.

## Diário: ha/h em voo abaixo da meta em vermelho (v1.7.29)

- Na tabela de produtividade por drone, o ha/h em voo e o "% da meta" ficam em vermelho quando o drone fica abaixo da meta de ha/h no ar (antes: laranja só abaixo de 95%). Na meta ou acima, verde.

## Diário: campanha e área de cada produto (v1.7.28)

- Em "Produtos aplicados", cada produto mostra em letra pequena a campanha em que entrou e a área onde foi usado (ex.: "Inseticida 26/27 · em 185,35 ha"). Produto usado em duas campanhas no dia: "Inseticida 26/27 / Fungicida · em …".
- A dose já era a média só das operações que usaram o produto; agora a área fica visível para não parecer que foi usado no dia inteiro.
- Excel/PDF do diário: colunas "Campanha" e "Área (ha)" na tabela de produtos.

## Paradas: "Aguardando equipe" e "Carregamento de insumo" (v1.7.27)

- Dois motivos novos em todas as listas de parada (Fechamento do dia, Campo, Diário, Nova aplicação).
- Na leitura do texto da linha do tempo: "carregamento/carregando…" (sem "bateria") vira Carregamento de insumo; "aguardando (a) equipe" vira Aguardando equipe.
- Nomes curtos nos gráficos: "Ag. equipe", "Carregamento" e "Liberação".

## Sequência: "Só o que falta fazer" e data em que a OS saiu (v1.7.26)

- Caixa "Só o que falta fazer", marcada por padrão: esconde as OS concluídas da tabela, da lista do cartão Concluídas e do quadro de fechamento. A escolha fica guardada no aparelho.
- O topo (programado, aplicado, obstáculos, falta aplicar, executado) continua com a campanha inteira; a tabela indica quantas concluídas estão ocultas.
- A imagem segue a tela; CSV, Excel, PDF e "Copiar resumo" continuam com a sequência completa.
- Cada linha mostra a data em que a OS saiu ("saiu dd/mm/aaaa", campo Emissão da OS; na importação é a data do dia). Em "Todas em andamento" a linha mostra o nome da campanha e essa data no lugar do "início". CSV, Excel e PDF ganham a coluna "OS saiu em".

## Tempo de cada drone e horas em voo opcionais no Fechamento (v1.7.25)

- Diário de aplicações: quadro "Para onde foi o tempo de cada drone" — barra por drone com no ar, no chão (abastecer, trocar bateria, manobrar) e paradas lançadas; tabela com ha/h em voo (e % da meta), ha/h efetivo, ha/h da jornada, voos, ha por voo, chão por voo e calda real (L/ha).
- Fechamento do dia: bloco recolhido "Horas em voo do app do drone (opcional)", com horas, voos e litros por drone. Em branco, o fechamento grava como antes.
- As horas aceitam decimal (3,36) ou hh:mm (3:22). Acima de 80 ha/h o fechamento é bloqueado (horas provavelmente em minutos).
- Grava um registro por drone, dia e turno; turnos diferentes no mesmo dia se somam. Um registro de vários dias lançado em Aeronaves tem precedência e o Fechamento avisa que não grava por cima.

## Sequência: títulos dos grupos inteiros (v1.7.24)

- "Em andamento" (e os outros títulos dos grupos) não é mais cortado com "…": o título não encolhe; se faltar espaço, o contador desce para a linha de baixo. Testado em telas de 360, 700 e 1000 px e na imagem.

## Sequência: imagem sem cortes (v1.7.23)

- "Salvar imagem" da Sequência sai com no mínimo 1200 px de largura (como o Diário), mesmo em tela estreita: os cinco números do topo numa linha só (antes "Executado" caía e sumia), títulos dos grupos sem quebrar ("Em andamento"), lista "A seguir" e tabela inteiras, sem barra de rolagem.
- Números como −0,001 não aparecem mais como "-0,00".

## OS: trocar de campanha (v1.7.22)

- No formulário da OS, campanhas de mesmo nome aparecem com início e nº de OS.
- Trocar a campanha de uma OS: ela entra no fim da sequência da campanha nova (se a posição não foi mudada à mão) e os voos e lançamentos já feitos nela passam junto para a campanha nova. A calda da OS (produtos do PDF) não muda.

## Sequência: "Todas em andamento" (v1.7.21)

- A opção "Todas as campanhas" virou **"Todas em andamento"**: deixa de fora as campanhas concluídas (todas as OS não canceladas concluídas). A campanha volta se ganhar OS nova. Posições renumeradas a partir de 1 na hora.
- No seletor, as concluídas ficam num grupo **"Concluídas"** no fim, ainda consultáveis sozinhas.
- Campanhas com o **mesmo nome** aparecem com o início e o nº de OS para diferenciar (no seletor, nas linhas de "Todas" e na importação).

## Horas em voo: área sem registro e conferência com os lançamentos (v1.7.20)

- No registro de horas em voo, campo opcional **"Área sem registro no app do drone"** + motivo (padrão "perda de sinal"): área aplicada que o drone não gravou. Entra só na **conferência**, não no ha/h em voo (as horas desse trecho também não foram gravadas).
- Coluna **Conferência com os lançamentos**: compara área do drone + área sem registro com os voos lançados no app para o mesmo drone e período. "bate" até 0,05 ha de diferença; senão "lançado a mais/a menos X ha".

## Horas em voo do app do drone (v1.7.19)

- **Aeronaves e equipamentos → "Horas em voo (app do drone)"** (Líder e Gestor): por drone e período (um dia ou vários), as horas no ar e a área do relatório do app do drone; voos e calda (L) opcionais. Aceita horas como o app mostra (22,62) ou hh:mm (22:37) e números com ponto ou vírgula. A tabela mostra ha/h em voo, min/voo e L/ha.
- Recusa período cruzado no mesmo drone (a hora contaria duas vezes) e área ÷ horas acima de 80 ha/h (horas digitadas em minutos). Mesmo período exato = edição. Tudo vai para a auditoria.
- **ha/h em voo por drone** (Dashboard e Diário) = área ÷ horas no ar: usa os registros do app cujo período inteiro está dentro do filtro, e o KML de voo nos drones/dias que nenhum registro cobre. Com filtro de operador, turno ou líder, só KML (o registro do app é do drone, não da pessoa). É o número comparado com a meta por drone (hora pulverizando).

## Indicadores de produtividade: máquina × frente (v1.7.18)

Base: auditoria de 03/11/2026 contra a literatura (Hanna, Iowa State PM 696 / ASABE; Mialhe 1974; Qin et al. 2023).
- **Máquina · por drone** (horas de cada drone somadas): **ha/h em voo por drone** = área dos voos com KML ÷ tempo no ar (KML) — é a base da meta por drone, definida como **hora pulverizando** (23 ha/h); **ha/h efetivo por drone** = área ÷ (jornada − paradas lançadas) = tempo de campo; **ha/h por drone com paradas**; **aproveitamento do tempo do drone** = efetivo ÷ jornada.
- **Frente · no relógio** (drones juntos contam uma vez): **ha/h efetivo da frente** = área ÷ tempo com algum drone aplicando; **ha/h da jornada da frente** = área ÷ jornada (1º início ao último fim de cada dia, como no Diário); **frente parada** = jornada − efetivo, com o % na mesma base (antes o cartão "Tempo parado" mostrava o valor no relógio e o % somando os drones); **drones simultâneos** = efetivo somado ÷ efetivo no relógio.
- **Meta do período** limitada ao que havia para aplicar (programado − obstáculos − aplicado antes do período); o texto mostra quanto seria no ritmo de ha/dia.
- **Diário**: mesmos nomes ("ha/h efetivo da frente", "ha/h da jornada da frente"), com efetivo por drone, em voo por drone (com a meta) e frente parada.

## Motivos de parada: "Demais motivos" aberto (v1.7.17)

- A rosca continua com 6 cores (mais que isso não se distingue), mas a fatia cinza agora se chama **"Demais motivos (N)"** e cada motivo que está nela aparece **na legenda, logo abaixo**, com tempo e %; o detalhe (toque/hover) lista os mesmos motivos com tempo e ocorrências.

## Diário: campanhas em andamento e progresso por campanha (v1.7.16)

- **Cabeçalho "Campanhas"** do Líder do turno: mostra as campanhas **em andamento** no dia — as que aplicaram no dia (em destaque) e as que já começaram e ainda não terminaram, com "(sem aplicação)". Campanha terminada (todas as OS concluídas e nada aplicado depois do dia) some. Com filtro de campanha, só a filtrada.
- **Progresso das campanhas:** um bloco por campanha (anel %, concluído, restante, programado, dias de operação e previsão de término no ritmo **dela**), com o selo "aplicou X ha no dia" ou "sem aplicação no dia". Campanhas diferentes **não se somam** (produtos, metas e prazos diferentes). Campanha sem aplicação ainda mostra "sem aplicação ainda" na previsão.
- Dias antigos: a campanha aparece se já tinha começado naquele dia (início da campanha ou primeira aplicação) e ainda estava em andamento.
- Com duas campanhas aplicadas no mesmo dia, o cartão do resumo passa a se chamar "Acumulado das campanhas do dia".

## Sequência: Todas as campanhas (v1.7.15)

- **Relatórios → Sequência → Campanha → "Todas as campanhas"** (aparece com 2 ou mais campanhas): uma sequência só com as OS de todas as campanhas, com a campanha escrita em cada linha. Totais, cartões, próxima, copiar resumo, imagem e CSV/Excel/PDF valem para a lista toda.
- A ordem de "Todas" é própria (campo `sequenciaGeral` da OS): arrastar, digitar a posição ou ▲▼ reordena só ela — a ordem dentro de cada campanha não muda (e vice-versa).
- **OS nova entra no fim** da ordem geral, venha de qual campanha vier (importar por tabela ou PDF, Nova OS, fechamento). Ponto de partida: campanha mais antiga primeiro, cada uma na sua ordem. Importando com "Todas" aberto, a tela continua em Todas.

## ha/h do Diário no relógio da operação (v1.7.14; corrige a v1.7.13)

- **ha/h efetivo** = área com voo ÷ **efetivo da operação** (tempo em que pelo menos um drone aplicava; drones juntos contam uma vez). Ex.: 162,34 ÷ 5h20 (5,33 h) = 30,44.
- **ha/h da jornada** = área com voo ÷ **jornada** no relógio (1º início ao último fim, com paradas). Ex.: 162,34 ÷ 10h = 16,23.
- O ha/h por drone (área ÷ soma das horas aplicando dos drones) continua só como referência embaixo do efetivo e no relatório exportado.
- A v1.7.13 tinha passado a jornada para "por drone" (8,12) — errado para o que o cartão representa; desfeito aqui.

## Excluir turno do dia (v1.7.12)

- **Líder do turno → barra do dia → "Excluir turno"** (Líder e Gestor): escolhe o turno da data e vê a prévia (voos com drone, horário, OS e ha; total de ha; paradas; registro de "turno sem aplicação"). Pede motivo e a confirmação "esses hectares saem do acumulado até eu lançar de novo".
- Apaga só aquele turno naquela data: voos que começaram no dia, suas paradas e observações, e o "turno sem aplicação" do mesmo turno. Outros turnos e outros dias não mudam. Lançamentos de área sem voo (sem turno) não entram.
- Fica na auditoria com tudo o que saiu e nas versões anteriores da nuvem. Ao terminar, oferece ir para **Fechamento do dia** para lançar de novo.

## Linha do tempo: excluir voo e ordem no mesmo minuto (v1.7.11)

- Tocar em **Início** ou **Fim da aplicação** agora mostra **"Excluir voo"**: apaga o voo inteiro dos drones marcados (área, horário e paradas), com confirmação que lista voo e área e pede o motivo. Fica na auditoria (com o registro anterior) e nas versões anteriores da nuvem.
- **Ordem no mesmo minuto:** retomada → fim do voo anterior → início do voo seguinte → parada que começa junto. Antes, "Início 12:34" aparecia antes de "Fim 12:34".

## Adicionar parada na linha do tempo (v1.7.10)

- **Líder do turno → Linha do tempo → "Adicionar parada"** (Líder e Gestor): escolhe os drones, hora da parada, hora da retomada, motivo e observação. A parada entra no voo do drone que passa pelo horário (o drone pode ter mais de um voo no dia). **Retomada em branco = parou até o fim do voo** (fim de tarefa, troca de turno).
- Recusa hora fora do voo e parada sobreposta a outra do mesmo voo. O tempo da parada sai do tempo efetivo do voo; excluir devolve. Tudo vai para a auditoria.
- Editar e excluir continuam no toque sobre o evento (engrenagem).
- **Motivos novos:** Fim de tarefa, Troca de turno, Refeição/intervalo, Aguardando liberação (também reconhecidos na importação do app de acompanhamento). Não são climáticos.

## Turno sem aplicação e datas no gráfico diário (v1.7.9)

- **Fechamento do dia → "Dia/turno sem aplicação"** (ou o link "Este turno não aplicou? Lançar parada" embaixo do Turno da ficha): lançamento manual com **Abrangência** = dia inteiro ou só um turno. Só um turno pode ser lançado mesmo que o outro turno tenha aplicado no dia (ex.: vento no Turno A, Turno B aplicou); só é recusado se o próprio turno já tem voo gravado na data. Dia inteiro continua recusado em dia com aplicação.
- Gravado em `diasParados` com o campo opcional `turnoId` (registros antigos sem ele = dia inteiro). Nada existente é alterado.
- **Gráfico diário:** dia com aplicação e turno parado mantém a barra e ganha ícone do motivo acima do valor e "½ Vento" embaixo da data; o detalhe mostra o turno, o motivo e a observação. Dia sem área com só um turno registrado conta como parado.
- **Datas do eixo:** todas as datas aparecem quando cabem (antes saía uma sim, uma não em períodos curtos); quando não cabem, o espaçamento termina sempre no último dia do período.
- **Planejamento → Dias da campanha:** a célula do dia mostra "Turno A: Vento" abaixo da área.

## Motivo nos dias sem aplicação (v1.7.8)

- **Gráfico "Área aplicada × planejado por dia"** (Dashboard): dia registrado como "Dia sem aplicação" ganha faixa laranja clara e ícone do motivo (chuva, vento, umidade/orvalho, manutenção/equipamento; outros = pausa). Dia passado sem nada lançado ganha "?" cinza ("sem registro"). Hoje ainda sem lançamento não é marcado. Só conta a janela da campanha filtrada.
- Até 31 dias no período: motivo escrito embaixo da data e valor em todas as barras (no celular a letra do motivo diminui para caber). Período longo: só os ícones, para não poluir. O toque/hover mostra o motivo completo e a observação.
- **Planejamento → Dias da campanha** (até 31 dias): uma célula por dia com a data e "x ha", o motivo ou "sem registro"/"hoje"; acima disso continua a faixa de quadrados.
- Nada novo é gravado: usa os registros que já existem em "Dia sem aplicação".

## Checape do painel e imagem (v1.6.1)

- **Janela da campanha:** quando o período filtrado começa antes do início da campanha, os dias anteriores não entram mais no ritmo da previsão, na meta do período, na meta semanal nem no "ritmo planejado" do gráfico de evolução. Antes, um período de 30 dias com campanha de 5 dias dava ritmo de 6,5 ha/dia e "atraso de 72 dias" falso. O Planejamento usa a mesma regra (últimos 14 dias ou desde o início da campanha).
- **Impedidas por clima:** o cartão mostra também os dias sem aplicação registrados por clima.
- **Exportar imagem** (Dashboard, v1.6.2: termina no bloco "Evolução da campanha" + "Área por semana"; resolução 2× no computador e 3× no celular; v1.6.3: letras maiores só na imagem — textos pequenos de 11–12,5 px passam a 13,5–15 px): baixa um PNG do painel com o layout da tela (computador ou celular), em resolução 2×, com período, filtros e data/hora de geração. Gerado no próprio navegador, sem envio para fora. Usa a fonte do sistema (a fonte web não entra na imagem).

## Dias de operação e meta da safra (v1.6)

- **Dia sem aplicação** (Fechamento do dia → botão "Dia sem aplicação"): registra um dia ou período (máx. 62 dias) sem aplicação, com motivo (Chuva, Vento acima do limite, Umidade, Orvalho, Manutenção…), observação e campanhas (nenhuma marcada = todas). Dias que já têm aplicação gravada não são marcados; data futura é recusada; registrar o mesmo dia de novo substitui. Cada registro pode ser removido pela lista. Tudo vai para a auditoria.
- **Dias da campanha** (Planejamento e metas, em cada campanha, e no painel): dias corridos desde o início da campanha até hoje (ou até o fim), dias com aplicação, dias parados (por motivo; também conta dia com operação "impedida por clima" sem área), dias sem registro, ha por dia com aplicação e ha por dia corrido. Faixa com um quadrado por dia.
- **Meta da safra** (Planejamento e metas → "Definir meta e período"): meta fixa, padrão **24.000 ha**, com nome, início e fim definidos pelo usuário; independe das campanhas abertas e dos filtros do painel. Mostra aplicado (todas as campanhas no período da safra), %, falta, dias restantes, ha/dia necessário e projeção no ritmo atual. Os dias da safra contam a partir do início da 1ª campanha da safra. Sem safra gravada, o protótipo assume início = 1ª campanha, 12 meses, 24.000 ha.

## Fechamento do dia (v1.2)

- **Regra**: toda área aplicada vem de um voo. Total do dia = soma dos drones = soma do real das fazendas (tolerância 0,01 ha, para o arredondamento da ficha). Se não fecha, a prévia mostra "faltam/sobram X ha" e não grava.
- **Entrada**: os números da ficha diária — hora inicial/final, paradas da linha do tempo (valem para todos os drones), área de cada drone, real de cada fazenda/OS e clima inicial/final. Drone que parou à parte (ex.: quebrou) tem horário e paradas próprios. O piloto vem do **piloto fixo** cadastrado na aeronave.
- **O que é estimado (e marcado)**: a ficha não diz quanto cada drone fez em cada fazenda, então a matriz fazenda × drone é preenchida por proporção, fechando linhas e colunas exatamente (ajuste proporcional iterativo + arredondamento em centésimos). Ex.: 350 = 145 + 205 → Fazenda X 120,00 = 49,72 + 70,28. Digitar uma célula a fixa e as demais se reajustam. O horário de cada trecho divide o tempo efetivo do drone na ordem das fazendas, pela área; a divisão por talhão segue o saldo de cada talhão.
- **Obstáculo**: ao concluir uma OS com saldo, marque o talhão do desconto (ex.: Aurora I 32,17 de 32,70 → 0,53 no talhão 20). Dá para indicar depois em "Aplicado" da OS: os voos do fechamento são redistribuídos entre os talhões, sem mudar a área de cada drone.
- **Produtividade**: ha/h efetivo = área ÷ (jornada − paradas). Na ficha de 14/10: jornada 10h30, paradas 5h46, efetivo 4h44 → 25,25 ha/h para os dois drones (a ficha mostra 11,38 ha/h porque divide pela jornada inteira).
- **Clima**: valores implausíveis bloqueiam (ex.: temperatura final 68 °C com umidade 17% → "parecem trocadas", com botão para trocar).
- **Reimportar o mesmo dia substitui** os voos do fechamento anterior desses drones (não soma). Tudo fica na auditoria.
- **Importar do app de acompanhamento (v1.3)**: cole o código de Configurações → Exportar dados (`ACOMP1:`) ou abra o .txt. Cada dia fechado vira uma ficha: janela, paradas (pausa → retorno; motivo pelo texto: UR/umidade, vento, chuva, mudança de área…), T70 D/T70 A → aeronaves cadastradas (com piloto fixo), fazenda → OS aberta do protótipo (nome sem acento/maiúscula e sem "Fazenda/Sítio"), "concluída" do app → concluir a OS no último dia da fazenda, clima. Pendências (fazenda sem OS, aeronave não cadastrada) aparecem antes; nada é gravado sem conferir. O código traz só a campanha ativa do app; o dia em andamento não é importado.
- **Data corrigível (v1.3.1)**: a data de cada dia pode ser corrigida na lista de importação (fica salva para as próximas importações). O protótipo avisa quando o dia foi fechado mais de 1 dia depois da data registrada (ex.: registrado 14/10, fechado 20/10). Gravar com a data corrigida substitui o que tiver sido gravado com a data antiga.
- **Desconto previsto por talhão (v1.3.1)**: quando a OS tem a coluna "ñ aplicado" por talhão e o obstáculo do dia é exatamente esse total, o desconto vai para esses talhões com esses valores (igual à coluna "real" da planilha), sem marcar à mão.
- **Volume de calda manual (v1.3.2)**: campo "Volume de calda (L/ha)" no quadro Dia (vale para todas as fazendas) e "Calda (L/ha)" por fazenda, quando uma for diferente. Ordem: o da fazenda, senão o do dia, senão o da OS. Vai para os voos do dia; a OS não é alterada. Fica preenchido para o dia seguinte. Sem volume, não grava.
- **Taxa de aplicação na importação (v1.3.3)**: as abas "Colar tabela" e "PDF da OS" de Importar sequência têm o campo "Taxa de aplicação (L/ha)" (volume de calda por hectare) e o "Início da campanha". A taxa vai para a campanha e para todas as OS importadas; se o PDF trouxer outra taxa, a informada prevalece e a diferença é avisada. Em todas as telas o campo passou a se chamar "Taxa de aplicação (L/ha)".
- **KML de voo (v1.4)**: Fechamento do dia → "Importar KML de voo". Lê as trajetórias (uma por carga) com área, volume, tempo de voo, altura, velocidade e espaçamento; unidades conferidas pela plausibilidade (mL→L, ms→min, m²→ha). Agrupa os voos por local (centros a < 1 km) e sugere a fazenda/OS de cada grupo pela área real da ficha (uma OS, ou duas vizinhas cuja soma bate) ou pelo local já aprendido. A área de cada drone em cada fazenda passa a ser a medida (cada linha fecha com o real da ficha; o centésimo de arredondamento fica no maior resto); a área do drone é a soma das suas células. Os voos gravam cargas, tempo em voo, volume, taxa real, altura, velocidade e espaçamento; a prévia mostra ha/h em voo. Alerta de cargas com taxa fora de ±15% da taxa da OS e do volume acima do esperado. Mapa das trajetórias sem internet. Depois de gravar, o nº de série vai para a aeronave (se vazio) e o local para a fazenda.
  - Limites: o KML não traz data/hora (os voos entram no dia aberto na ficha; horários continuam da ficha) nem o contorno dos talhões (fazendas vizinhas no mesmo grupo são divididas pelo real de cada uma; a divisão por talhão continua estimada). Conferido com o KML real de 19 e 20/10: 84 cargas, 200,04 ha = soma das fazendas; 67 cargas a 14,94 L/ha; 17 fora da taxa.
- **Mapa de talhões + cruzamento (v1.5)**: Fazendas e talhões → "Importar mapa de talhões (KML)" (polígonos com cod_zona, cod_talhao, area_plantada…; ligados pela zona = código da fazenda; guarda só as fazendas do protótipo, contorno simplificado a 0,5 m). No Fechamento do dia, depois do KML de voo, abre o **Cruzamento com os talhões**: faixa de cada carga (largura = espaçamento) sobre o contorno, grade de 1 m; por talhão: % coberto, **medido = % × área plantada** (desconta o carreador na mesma proporção), repasse (2+ cargas), parte de cada drone e mapa de cobertura (aplicado / repasse / falha). O deslocamento base ↔ área é descartado: trecho reto inicial/final da carga (> 60 m) só sai se deixa a faixa mais próxima da área registrada pelo drone (84 cargas reais: 263,8 → 208,9 ha × 200,0 registrados). Talhões fora da OS: < 10% = passagem; ≥ 10% = não lançar / lançar num talhão da OS / adicionar o talhão à OS. Dois modos: **Medido (editável)** — padrão; corrija o aplicado de cada talhão antes de aplicar — ou **Manter o real da ficha** (o cruzamento vira conferência). Validação: TypeScript × Python (mesmo método) com diferença ≤ 0,06 ha por fazenda.
- Leitura da imagem da ficha: ainda não (teste com a ficha real: números corretos após realce de cor, um horário lido errado; depende de biblioteca que não pôde ser incluída).
- "Aplicado" da OS não acrescenta mais área sem voo: o total é o dos voos (somente leitura); serve para concluir e indicar o talhão do desconto.

## Estação meteorológica (v1.1)

- **Como trazer os dados**: no site da estação, exporte o *Relatório horário* (ou o diário) em Excel e use **Estações meteorológicas → Importar relatório**. Colunas reconhecidas pelo cabeçalho: PIC, Lat., Lon., Início, Fim, Pic inativa, Chuva, Temp. mín./média/máx., Umidade mín./média/máx., Pressão, Vento médio, Rajada máx., Radiação, ET₀.
- **Horário × diário**: com o horário, cada aplicação usa só as horas que cobrem o voo (inclusive voos que passam da meia-noite), com os **extremos medidos** em cada hora (T máx., UR mín., rajada máx.). Sem o horário, mostra o **resumo do dia** — rotulado como tal, porque não representa o momento da aplicação.
- **Sem dupla contagem**: os dois arquivos podem ser importados juntos; o total do dia usa o registro diário e, sem ele, soma as horas. Reimportar o mesmo período substitui, não duplica. (Conferência com os arquivos reais: chuva da PIC 03 em 15/10 = 16 mm no diário e 16 mm na soma das 24 horas.)
- **Ligação fazenda ↔ estação**: automática quando o código da fazenda (FN) aparece no nome da estação; para fazenda sem estação própria, escolha a mais próxima (tela de estações ou cadastro da fazenda). Fica na auditoria.
- **Alertas** contra os limites configurados: chuva, rajada/vento acima do máximo, UR mínima abaixo do limite, T máxima acima do limite e **ΔT > 8 °C**. ΔT = T − bulbo úmido, com o bulbo úmido pela fórmula de Stull (2011, *J. Appl. Meteor. Climatol.* 50:2267–2269), estimado para a pior combinação (T máx. com UR mín.) — é estimativa, não medição.
- **Qualidade do dado**: a prévia avisa valores implausíveis, agrupados por estação (ex.: PIC 20 com pressão 628 hPa em 179 registros — sensor a conferir). Estações sem anemômetro aparecem como "sem sensor" de vento (12 das 30 têm vento).
- **Conexão automática (API)**: não há API pública documentada da plataforma. Se o fornecedor liberar uma, a chave tem de ficar num servidor (Fase 4), nunca no aplicativo.

## Fase 2 — como carregar os dados reais

1. *Configurações → Exportar backup* (se quiser guardar a demonstração) e **Começar base própria**.
2. *Fazendas e talhões → Nova unidade*.
4. *Relatórios → Sequência → Importar sequência*: cole a tabela do Excel (Sequência · Fazenda · O.S · Área · Título).
   Cria a campanha, as fazendas e as OS; se houver vários títulos, escolha quais importar. Reimportar **atualiza**, não duplica.
5. *Campanhas e calda → Editar → Colar tabela do tratamento*: cole a tabela da OS (TRATAMENTO · DOSE · TOTAL e/ou CÓDIGO · RESUMO DE INSUMOS · TOTAL).
   Os produtos que não existem são criados com o código (classe provisória = tipo da campanha; ajuste em Produtos). A prévia confere dose × área = total.
   OS abertas sem produtos recebem o tratamento automaticamente; marque "aplicar a todas" para substituir também nas que já tinham.
6. Talhões: na própria OS (*Editar → Colar talhões da planilha*: Fazenda · ZONA · Tn · há · ñ aplicado · real) ou em lote em *Fazendas e talhões → Importar talhões*. A soma da área **bruta** é o programado (ex.: 32,70); "ñ aplicado" entra como desconto previsto (informativo). O talhão geral sai quando os talhões reais entram.
7. Cadastre colaboradores (líder e pilotos), turnos e aeronaves. Pronto para o Registro de campo.

### Importar pelo PDF da OS
- *Relatórios → Sequência → Importar sequência → aba **PDF da OS***: escolha (ou arraste) um ou vários PDFs.
- O aplicativo extrai **nº da OS** e **FN** (do texto; na falta, do nome do arquivo "OS 3410 - FN 094-095.pdf"), a **tabela de talhões** (Fazenda/FN · Zona · Talhão/Tn · Área/há · ñ aplicado), o **total** (linha TOTAL, "Área total" ou cabeçalho do tratamento) — conferido com a soma — e o **tratamento** (produtos, doses, códigos).
- OS com mais de uma FN (ex.: 094-095) vira uma OS por fazenda, com os talhões de cada uma. Sem tabela de talhões, entra o talhão GERAL com o total.
- Cada arquivo mostra o que foi lido; o "texto extraído" pode ser corrigido e relido antes de importar. Reimportar atualiza (não duplica).
- PDF digitalizado (imagem, sem texto) não é lido: precisaria de OCR.
- A leitura usa o pdf.js (Mozilla, licença Apache-2.0), embutido no próprio arquivo e carregado só quando a aba é aberta: **nada é enviado pela internet**.
- **Layout da OS real** (calibrado com a OS 3416 · FN 090): quadro **Zonas** ("090 - Fazenda …  32,70") identifica a fazenda; tabela **FN · ZN · TN · AREA OS · AREA TN · GLEBA · TRATAMENTO** (a coluna FN traz outro código, ex.: 1023 — a fazenda é a **zona**); a tabela do tratamento fica **ao lado** e é separada pela posição das colunas; **AREA OS** é o programado e **AREA TN** a área do talhão; usa **"Área Total"** e ignora "Área total do KML".
- **Tabelas longas (v0.9.2):** a leitura usa a **posição das colunas** no PDF (os valores são centralizados sob o cabeçalho). A tabela de talhões é lida até o fim do documento, mesmo quando passa pelo resumo de insumos, divide linhas com a tabela do tratamento ou continua em outra página (com ou sem cabeçalho repetido). Arquivo com soma ≠ total fica marcado **"conferir"**.
- **Vários PDFs de uma vez:** selecione ou arraste quantos quiser; a lista mostra o progresso (lendo X de N), lidos e com erro, e permite remover os com erro. O mesmo PDF escolhido duas vezes é ignorado. Testado com 62 PDFs (1,5 s) e 20 cópias do PDF real de 8,6 MB (0,8 s), em computador e iPhone.

### Aplicado editável e ficha diária (v0.9.3)
- Na Sequência, o **Aplicado** de cada OS é um botão: abre o lançamento com o aplicado total, a data e a tabela de talhões.
- **Importar da ficha diária:** cole as linhas (data · FN/fazenda · área — do app de acompanhamento, planilha ou WhatsApp); o aplicativo pega só as linhas da fazenda da OS e soma (ex.: 20,00 + 12,17 = 32,17).
- **Onde ficou o desconto:** marque o talhão do desconto real; os demais ficam com o programado (ex.: 32,17 de 32,70 → talhão 20 com 11,80 e 0,53 de desconto). Também dá para digitar o aplicado de cada talhão.
- **Concluir** uma OS com saldo abre esse lançamento (não conclui mais com aplicado zero — antes isso transformava os 32,70 inteiros em obstáculo).
- O lançamento não tem drone/horário: conta em aplicado, saldo, obstáculo, evolução e painel, mas **não entra no ha/h** nem nos indicadores por drone/piloto/turno. Nunca fica abaixo do que já foi registrado em voo. Editar de novo substitui (não soma). Tudo vai para a auditoria.

### Sequência livre
- A ordem é sua: arraste pela alça ⠿ (mouse ou dedo), digite a nova posição no número da linha (Enter) ou use ▲▼. Tudo renumera 1..N e vai para a auditoria (posição de → para).
- Ao **reimportar** a planilha numa campanha que já tem OS, escolha: **manter a ordem atual** (padrão — seus ajustes ficam, OS novas entram no fim) ou **usar a ordem da tabela**.

### Unidade / empresa (opcional)
- Fazendas, aeronaves e colaboradores podem ficar **sem unidade**. Nos importadores e no cadastro de fazenda há **"+ Nova unidade / empresa…"**: digite o nome e ela é criada ao salvar (o mesmo nome, ignorando acento/caixa/espaços, reaproveita a existente). Código e município da unidade são opcionais.

### Regras de integridade
- Alterações são feitas numa cópia, validadas e só então gravadas (tudo ou nada); cada uma gera registro de auditoria.
- Exclusão só quando o registro não é usado; com vínculo, oferece **inativar** (colaborador, turno, aeronave).
- OS com aplicações: não troca de fazenda, não remove talhão aplicado, não é cancelada (pode ser concluída manualmente).
- OS **concluída com saldo**: o programado continua bruto, a barra mostra o realmente aplicado (ex.: 32,17 de 32,70 = 98%) e o saldo fica registrado como **obstáculo** (0,53). Obstáculo não entra no "falta aplicar" nem na previsão de término. A Sequência traz o **fechamento aplicado × obstáculos**; o painel mostra o total de obstáculos. Reabrir devolve o saldo para "falta aplicar".
- Status das OS (aberta/em execução/concluída) é recalculado das áreas a cada gravação.
- Bases antigas são **migradas** (nunca apagadas); base própria nunca é substituída automaticamente.
- Período padrão dos filtros: da primeira data da base até hoje.

## Limitações conhecidas

- Sem usuários, login ou permissões (auditoria registra "Gestor (demo)"); sem servidor nem banco centralizado; sem sincronização entre aparelhos — use o backup para levar os dados.
- Dados ficam no `localStorage` do navegador: limpar dados do navegador apaga os registros feitos aqui.
- Sem integração com telemetria do drone ou RTK/NTRIP. Estação meteorológica: só por arquivo exportado (sem conexão automática).
- Limites climáticos são exemplos editáveis, não recomendação técnica.
- Os dados fictícios foram gerados com 14–21 ha/h por drone; por isso ficam abaixo da meta de 32 ha/h. Não representam desempenho real.
- Importação por PDF calibrada com UMA OS real (3416); outras variações de layout (2+ tratamentos, OS com várias zonas reais) foram testadas só com PDFs fictícios no mesmo estilo. Shapefile (.dbf/.shp) ainda não é lido.
- O arquivo único tem ~2,7 MB (leitor de PDF e motor de exportação embutidos para funcionar offline); eles só são carregados quando usados.
- Navegadores suportados: versões atuais de Chrome, Edge, Safari (iOS 15+) e Samsung Internet.
