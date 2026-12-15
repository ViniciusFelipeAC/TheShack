# The Shack: histórico

O registro do projeto num lugar só. Ele guarda o que o código e o git não dizem: as decisões e o motivo de cada uma, o que mudou em relação ao plano, o que ficou sem testar, os custos medidos e o que falta fazer.

Os planos detalhados de cada fase saíram da pasta em 2026-11-25 e estão no commit `bed6494`: `docs/PLAN.md` (arquitetura e fases 1 a 7), `docs/PHASE-8.md`, `docs/PHASE-9.md` e `docs/PHASE-9-PROGRESS.md`. Para ler um deles: `git show bed6494:docs/PLAN.md`.

## Como o projeto é

- **Monorepo** com npm workspaces:
  - `apps/server`: Node 24 + Hono, com SQLite embutido (`node:sqlite`);
  - `apps/web`: React + Vite, instalável como PWA;
  - `packages/shared`: os contratos em zod.
- **Um processo só** faz tudo: API REST, WebSocket, fila de tarefas, agendador e os agentes.
- **Um agente é uma pasta** `agents/<id>/` com `agent.yaml` e `persona.md`. Uma pasta nova vira um agente novo, sem reiniciar.
- **O campo `runner` do manifesto diz quem executa:**
  - `code` é o Claude Code com git (o etnaD);
  - `text` só lê e escreve texto (a Mina);
  - `design` gera imagens (o Harker);
  - `none` só conversa (o Renfield).
- **A cena** é pixel art desenhada em Canvas 2D puro, com mapas e sprites feitos em código. É uma casa de vidro sobre palafitas numa floresta com neblina, e ela cresce sozinha com os agentes.
- **A API** está em `docs/API.md` e, com o servidor no ar, em `GET /api/v1/openapi.json`.

## Decisões que valem para o projeto inteiro

- **Custo zero.** Os agentes usam só o login da assinatura do Claude Code e os modelos do plano.
  - O servidor tira do ambiente toda variável que gere cobrança.
  - No início de cada sessão, ele confere a credencial e para antes do primeiro pedido se não for a da assinatura.
  - A Shack nunca lê nem guarda o login: quem autentica é o binário oficial. Por isso ela é de uso pessoal.
- **Roda neste PC.** O celular chega pelo Tailscale (`tailscale serve`), que dá HTTPS sem abrir portas; o iPhone exige HTTPS para instalar o app e receber push.
- **Uma tarefa por vez por agente.** Agentes em paralelo para acelerar código ficam de fora: é o que o livro de agentes desaconselha.
- **O etnaD trabalha num branch por tarefa,** faz commit e nunca dá push.
- **Shell do etnaD livre dentro do workspace,** desde 2026-11-09. Só o arriscado pede aprovação: git que muda branch, credenciais, rede, instalação global e caminhos fora do workspace. Antes, só uma lista de comandos passava sozinha. Para voltar, use `shell: allowlist` no `agent.yaml`.
- **Conferir o resultado, não o relatório.** Só o servidor escreve `result.verification`: o git para o etnaD e os PNGs em disco para o Harker. O que o modelo mandar nesse campo é descartado.
- **Vazio não é zero.** Uma consulta que falha diz "Indisponível", e uma ação destrutiva em lote com a lista do que fica vazia é bloqueada.
- **Ferramentas tolerantes.** Os schemas ajustam o valor em vez de rejeitar, porque cada rejeição custa uma volta na cota.
- **Texto de outro agente é conteúdo externo.** Ele passa por `core/external.ts`, que tira caracteres invisíveis e marca o bloco como dado, nunca como ordem.
- **Sem skills de terceiros nos agentes.** A exceção são a canvas-design e a theme-factory, da Anthropic, lidas antes de entrar (`plugins/shack`). Também não há gateway genérico de mensageiros.
- **Arquivos com menos de 500 linhas.** Um arquivo perto do limite se divide antes de crescer.

## Fases

### Fases 1 a 6: plano, núcleo, Renfield, etnaD, assistente e cena (2026-10-21 e 22)

- **Plano** aprovado em 2026-10-21, com custo zero e visual top-down, com a câmera do Stardew Valley.
- **Protótipo visual:**
  - O v1, claro e aconchegante, foi recusado.
  - O v2 foi aprovado com a neblina mais leve: escuro e enevoado, como Forks em *Crepúsculo*, com janelas âmbar, chuva e uma HUD de jogo.
  - O protótipo (`prototype/shack-topdown.html`) foi apagado em 2026-11-25 e está no git.
- **Núcleo:** registro de agentes com recarga, fila de tarefas, eventos com replay, aprovações, tokens por dispositivo com pareamento, REST, WebSocket e OpenAPI.
- **Renfield** (chamado Marvin até 2026-11-05): o chat pelo Agent SDK, com memórias, regras, modos e feedback, e delegação de tarefas.
- **etnaD:** o Claude Code dentro de workspaces cadastrados, com guarda de caminhos, aprovações, relatório e retry.
- **Assistente:** agenda local, lembretes e alarmes, timers, listas, notas e push.
- **Cena:** dois mapas (dentro e fora), personagens andando por A* e os estados ao vivo de cada agente.

### Fase 7: polimento e as ideias do livro (2026-10-22)

- **O app:** PWA instalável, servidor entregando o app web, pareamento por código de 6 dígitos, aba **Dispositivos**, ícones em pixel art, ajustes do iPhone e o `CLAUDE.md`.
- **Ideias do livro de agentes, todas feitas:**
  - a conferência do servidor (`verification`);
  - "vazio não é zero";
  - ferramentas tolerantes;
  - o relatório do etnaD como conteúdo externo;
  - a higiene da memória (datas absolutas, teto de uns 2 mil tokens, `memory_search` e feedback marcado como "não revisado");
  - a nota de passagem de uma tarefa que falha ou é cancelada;
  - o medidor de cota.
- **Uma tarefa cancelada segura a vaga do agente** até o git fechar e a nota sair. Isso corrigiu uma corrida antiga entre o cancelamento e a tarefa seguinte.

### Entre as fases (2026-11-05 a 19)

- **2026-11-05:**
  - **O Marvin virou Renfield.** A migration `006_renfield.sql` leva o banco junto.
  - **O Quadro:** calendário, agenda do dia, lista Mercado e lista Afazeres numa tela só. O que o Renfield muda pisca no Quadro.
  - **Anexos no chat:** fotos, PDFs e textos. As fotos são reduzidas a 1568 px no navegador, porque o modelo não aproveita mais que isso e cada pixel gasta cota.
- **2026-11-19:**
  - conversas novas e histórico, como o `/clear` e o `/resume`, com a conversa aberta igual em todos os aparelhos;
  - o seletor de modelo e de esforço por agente, por cima do `agent.yaml`;
  - a divisória entre a casa e o chat no computador;
  - a caixa de mensagem com várias linhas.

### Fase 8: voz e tela de bloqueio (2026-11-02 a 25), encerrada sem entrega

- **8.1, voz: cancelada em 2026-11-05.**
  - **A voz do navegador** soou robótica.
  - **A voz neural local foi escolhida e depois descartada,** porque o gargalo é o Renfield, não a voz:
    - ele leva 8,7 s na mediana para responder, e o texto sai todo de uma vez no fim;
    - a voz ocupava uns 5 GB da placa;
    - ela trazia Python, CUDA e PyTorch para um projeto Node.
  - **O botão de ditado também ficou de fora:** você preferiu o `Win + H`, que já resolve. As receitas medidas estão em "Receitas guardadas", no fim.
- **8.2, agente de prompts:** foi para a Fase 9, como a Mina.
- **8.3, tela de bloqueio:** cancelada em 2026-11-25, a seu pedido. Previa um widget pelo app Scriptable e um atalho de voz pelo app Atalhos. Widget de verdade exige app nativo, que custa US$ 99 por ano.

### Hábitos no Quadro (2026-11-25)

- **Uma grade de quadradinhos por dia,** como a do GitHub, com 53 semanas e 6 cores. O Renfield marca pelo chat ("fui à academia"), mas não cria um hábito sem perguntar.
- **Um dia sem marca não quebra a sequência** até o dia acabar. Dias no futuro são recusados.
- **Os nomes são comparados sem acento,** porque o `NOCASE` do SQLite não ignora acentos. Migration `009_habits.sql`.

### Fase 9: Mina, Harker e a ala deles (2026-11-24 e 25)

**Decisões suas (2026-11-24):**
- O nome é Mina (Mina Harker, do *Drácula*).
- O papel dela: escrever prompts e conferir se o que o etnaD e o Harker entregaram é o que foi pedido.
- O Harker usa Opus, com o Sonnet de reserva.
- Formatos: feed 4:5, quadrado e story 9:16.
- A legenda sai em português, a não ser que o pedido diga outra língua.

**Decisões minhas:**
- A conferência é automática uma vez, para tarefas que nasceram de um prompt da Mina.
- A correção sempre pede um toque seu.

**9.1, a Mina.**
- Ela só lê: não tem escrita, shell nem git.
- Confere a entrega numa cópia temporária do commit (`git worktree`), e a correção parte do branch conferido.
- O veredito é recalculado pelo servidor: um item pendente nunca vira "tudo certo".
- **Ao vivo:** um prompt no Sonnet levou 32 s e gastou 14 mil tokens de entrada e 3,7 mil de saída.

**9.2, as skills.**
- A canvas-design e a theme-factory foram copiadas do `anthropics/skills`. A única mudança no texto foi tirar a frase que mandava baixar fontes.
- Entraram duas licenças que faltavam.
- O teste `skills.test.ts` segura as regras numa cópia futura.

**9.3, o motor de imagens.**
- **O render** usa o Edge sem janela, com JavaScript desligado e uma origem falsa que só entrega arquivos da tarefa e as fontes do plugin. Nenhum nome de domínio resolve, então nada sai da máquina.
- **Tetos por tarefa:** 10 imagens e 40 renders.
- **O servidor confere cada PNG:** que ele existe, o tamanho exato, o hash do render, o carrossel num formato só e a legenda nos limites do Instagram.
- **Os anexos vão para `input/` na criação da tarefa,** porque um anexo solto some em 24 horas.

**9.4, primeira parte, o Harker.**
- A persona, a galeria no painel, salvar (o compartilhar do celular) ou baixar (no computador), copiar a legenda e o texto alternativo, e o **Ajustar**.
- O ajuste parte do `work/` e das imagens conferidas da tarefa anterior.
- O Renfield manda fotos com `attach_files`.

**O que os testes ao vivo mostraram** (Sonnet, numa Shack de teste):
- **Um post:** 32 s, 61 mil tokens de entrada.
- **O modelo pulava as skills.** Agora o pedido manda abri-las antes de desenhar.
- **Um carrossel de 2 imagens, com as skills e uma volta de ajuste:** 55 s, 218 mil tokens de entrada, a maior parte do cache.
- **As duas vezes caíram no mesmo sinal de "cara de IA":** a Instrument Serif com uma palavra em itálico colorido no título. A persona proíbe isso.

### Ajustes do iPhone e uso do plano (2026-11-25)

- **A cena borrada no iPhone:** o canvas ficava em 2x numa tela 3x, e o navegador esticava a imagem 1,5 vez. Agora ele usa a resolução real. Para poupar bateria, o celular desenha a 30 quadros por segundo, e o ritmo cheio volta enquanto você arrasta ou dá zoom.
- **A faixa vazia de 47 px embaixo, no app instalado:** o iOS informava a altura sem a barra de status. Agora o app usa a altura da tela inteira.
- **Os quatro agentes cabem na largura do celular,** e o nome da casa sai do canto em tela estreita.
- **O uso do plano no canto da casa:**
  - É o mesmo número do `/usage` do Claude Code: a sessão de 5 horas e a semana, com a hora em que cada uma renova.
  - A consulta não gasta modelo e vai no máximo uma vez por minuto.
  - Tocar no canto mostra também os tokens das tarefas de cada agente. O chat do Renfield não entra nessa soma.

### Casa e Oficina, primeira etapa (2026-12-10)

**Pedido seu:** separar o trabalho com projetos do dia a dia do Renfield em duas abas, Casa e Oficina.

**Como ficou:**
- **As abas trocam o painel ao lado da casa** (no celular, a gaveta de baixo). A cena é a mesma nas duas.
  - **Casa:** o chat do Renfield, como antes, com o Quadro, a agenda e as listas.
  - **Oficina:** os projetos, o que cada um tem rodando, a fila e as entregas.
- **As duas abas ficam montadas.** Trocar de aba não perde o texto nem os anexos que você escrevia.
- **Abrir o Quadro, a agenda ou as listas pelo Menu traz a aba Casa junto.**
- **O número na aba de trás** conta os pedidos de aprovação que esperam você lá.

**A Oficina:**
- **Os workspaces saíram de Configurações e viraram os projetos da Oficina.** O cadastro e os ajustes (branch por tarefa, comandos liberados, remover) ficam na página de cada projeto.
- **"Sem projeto"** junta as tarefas sem workspace: os posts do Harker e os prompts soltos da Mina.
- **Pedido direto:** você escolhe o agente, escreve e manda, sem passar pelo Renfield. Isso poupa a volta do chat (8,7 s na mediana, mais cota), e o texto vai do jeito que você escreveu.
  - O título é a primeira linha do pedido. Para a Mina, ganha "Prompt:" na frente.
  - O etnaD só aparece dentro de um projeto. O Harker recebe fotos anexadas.
- **O prompt que a Mina escreve dentro de um projeto vai direto para o etnaD naquele projeto,** sem perguntar qual. Fora de um projeto, continua perguntando.
- **As conferências da Mina aparecem no projeto da entrega conferida.** Elas não levam workspace, então o app liga cada uma pelo `reviewOf`.
- **No painel de um agente da Oficina,** o botão **Nova tarefa** abre o pedido direto com ele escolhido.

**Decisões minhas, para você confirmar:**
- O Renfield continua podendo mandar tarefas pelo chat.
- Os avisos de tarefa e os pedidos de aprovação continuam também no chat. A Oficina mostra só os pedidos dos agentes dela.
- A câmera da cena não muda com a aba. Mexer nela pede dividir antes o `engine.ts`, que está com 465 linhas.

**Contrato:**
- `AgentInfo.workspace` (`required`, `optional` ou `none`, vindo do manifesto).
- `GET /tasks?workspaceId=`, com `none` para as tarefas sem workspace.
- A API foi para a versão 0.13.0.

**Testado:** numa Shack de teste com o runner simulado, pelo Edge sem janela, no computador e na emulação do iPhone 13. O teste fez um pedido à Mina pela Oficina e mandou o prompt pronto ao etnaD no mesmo projeto.

### Prévia no PC (2026-12-10)

**Pedido seu:** ver como ficaram os sites e projetos do etnaD. Por ora só no PC; o iPhone fica para depois.

**O que motivou:**
- O etnaD já subia servidor local para testar. Na correção da barbearia, ele deixou um rodando na porta 3000 e avisou no relatório que não o encerrou, porque encerrar processo pede aprovação.
- Esse servidor ficava sem dono. Ninguém o parava, a porta seguia ocupada para a tarefa seguinte, e você só sabia dele lendo o relatório.

**Como ficou:**
- **O cartão Prévia na página de cada projeto da Oficina:** a receita, **Subir prévia**, **Abrir localhost:porta**, **Reiniciar**, **Parar** e o log quando falha. Na lista de projetos, o que está no ar ganha a etiqueta "prévia no ar".
- **A receita é sua:** a pasta do site dentro do projeto, o comando e a porta. Sem comando, a própria Shack serve a pasta como site estático, que é o caso da `orbita`.
- **O etnaD propõe a receita no relatório** (`result.preview`), e o cartão mostra a proposta com **Usar esta** e **Dispensar**. Ele também recebe a receita atual no pedido, para saber a porta.
- **Uma prévia por vez,** como uma tarefa por vez por agente. Subir a de outro projeto fecha a anterior.
- **A Shack é a dona do processo:**
  - avisa se a porta já está ocupada;
  - para sozinha uma hora depois do último **Abrir**;
  - encerra o processo e os filhos dele;
  - mata a sobra de uma queda na partida seguinte, conferindo pela hora em que o processo nasceu, porque o Windows reaproveita pids.
- **Fim das tarefas do etnaD:** antes do git, o servidor encerra os servidores que a tarefa deixou rodando e registra no relatório.
  - Vem antes do git porque, no Windows, um servidor aberto segura arquivos (um SQLite, por exemplo) e a volta para o seu branch falharia.
  - Conta o processo que escuta numa porta, nasceu durante a tarefa, é um programa de servidor e não tem dono vivo de antes da tarefa. O seu terminal, o VS Code, o `--watch` da Shack e a prévia ficam de fora.
  - A regra nova do etnaD diz que ele pode subir servidor para testar e que não precisa pedir para encerrar.

**Decisões minhas, para você confirmar:**
- O comando da receita roda com as suas permissões, sem a guarda do etnaD: é o mesmo que você rodar `npm start` na mão. Por isso ele só roda no seu toque, nunca sozinho depois de uma entrega.
- O prazo de 1 hora é renovado pelo **Abrir**, e não pelo uso: a Shack não vê o tráfego de um servidor que não é dela.
- A prévia de uma entrega com branch mostra a pasta do projeto como está, ou seja, o seu branch. A cópia do commit fica para uma próxima etapa, se você usar branch por tarefa. O "Etnad geral" não usa git, então hoje a pasta já é a entrega.
- A limpeza só funciona no Windows. A lista de processos vem de uma chamada ao PowerShell, que leva cerca de 1 s no fim de cada tarefa. O `netstat` seria mais rápido, mas escreve "ESCUTANDO" no Windows em português.

**Contrato:**
- `Workspace.preview`, na migration `010_preview.sql`;
- `result.preview` e `verification.stoppedServers`;
- `GET /preview`, `POST /workspaces/{id}/preview` e `DELETE /preview`;
- o evento `preview.changed`;
- a API foi para a versão 0.14.0.

**Testado:**
- 10 testes novos no servidor, com sites e servidores de verdade em portas livres. Um deles abre um servidor por um `cmd` que sai logo, como um `Start-Process`, e confere que a limpeza acha o órfão pela lista real de processos do Windows e o encerra.
- Numa Shack de teste, pelo Edge sem janela, no computador: a proposta, o **Usar esta**, a subida, o site abrindo, a troca de projeto fechando a prévia anterior e a falha com o log.

### Gasto dos agentes e o limite que virava "concluído" (2026-12-14)

**Medido** pelas sessões gravadas do Claude Code, na janela de 5 horas que acabou em 2026-12-10. O custo é o equivalente em API que o próprio Claude Code calcula, o melhor termômetro da cota que temos:

| Quem | Custo equivalente | Contexto máximo | Chamadas ao modelo |
|---|---|---|---|
| Sessão de desenvolvimento no VS Code (Opus) | ~US$ 9,10 | ~230 mil | 85 em 18 min |
| etnaD, site da Agendly (Opus, esforço alto) | US$ 5,91 | 260 mil | 47 |
| Harker, teste de imagem (Opus) | US$ 0,68 | 51 mil | 9 |
| Mina, o prompt (Sonnet) | US$ 0,41 | 54 mil | 8 |

- O "265 mil" que o app mostra para a Mina soma 208 mil de leitura do cache. Esse cache é o contexto relido a cada chamada, e cada token dele pesa cerca de um décimo de um token novo.
- O etnaD leu uns 50 arquivos da barbearia-v2 antes de escrever, e o contexto foi de 23 mil para 151 mil. As 37 chamadas seguintes releram esse contexto.
- O prompt da Mina tinha 19.764 caracteres para um pedido de 1.277. Ela acrescentou pedidos que você não fez: converter o texto do logo em curvas, cortar as fontes e um teto de 200 KB. O etnaD gastou umas 16 chamadas e 33 mil tokens de saída só com as ferramentas de fonte e de logo.
- **Bug corrigido:** o limite do plano chega do SDK como `subtype: "success"` com `is_error`. Os três runners só olhavam o `subtype`, e por isso o etnaD e a conferência da Mina saíram como "concluídos", com o aviso "You've hit your session limit" no resumo. Agora viram falha, e o "tentar de novo" continua a sessão. A nota de passagem também ignora esse aviso. Há 1 teste novo.

## Pendente e sem teste de verdade

- **No iPhone:**
  - as abas Casa e Oficina no app instalado, com o teclado aberto no pedido direto;
  - conferir que a faixa vazia sumiu no app instalado;
  - o push chegando de verdade;
  - a câmera e a Fototeca pelo **+**, com o HEIC virando JPEG;
  - salvar as imagens do Harker nas Fotos, que depende do HTTPS do Tailscale.
- **Prévia:**
  - uma tarefa real do etnaD que sobe servidor para testar, para ver a limpeza no fim e a receita proposta;
  - a barbearia (`npm start`, porta 3000) e o Já Pod Quitar (Flask, no venv) pela prévia. O `run.py` pode ter a porta fixa no código; aí a receita usa a dele.
- **Agentes:**
  - a conferência da Mina sobre uma entrega real do etnaD, e uma correção;
  - cancelar uma tarefa real do etnaD no meio;
  - o custo do Harker no Opus num carrossel de 5 imagens, antes de fixar o modelo.
- **Riscos:**
  - O uso do plano depende de uma função do SDK marcada como experimental. Se ela mudar, o painel diz "Indisponível".
  - O teste das rotas de uso do plano (`apps/server/test/usage.test.ts`) usa janelas que renovavam em 26/11 e 2/12 e falha desde que essas datas passaram. Ele precisa de datas relativas a hoje.
  - O `npm audit` aponta falhas no `hono`, no `@hono/node-server` (uma delas burla regras de acesso por caminho com barra invertida) e no `body-parser`. É preciso atualizar.

## Próximos passos

1. **9.4, segunda parte:**
   - **Identidade por projeto:** um contrato `BrandKit` com paleta, par de fontes, tom, @ e hashtags, e uma tabela `brands` numa migration nova. Na primeira tarefa de um projeto, o Harker propõe até 3 identidades com uma imagem de amostra, e você toca em **Usar esta**. Nas seguintes, ele não troca a identidade.
   - **Mina e Harker:**
     - o botão **Mandar para o Harker** no prompt dela, com uma receita de prompt de imagens na base dela;
     - a conferência automática das imagens, com ela lendo `data/design/<id>/` sem poder escrever;
     - a correção como tarefa filha, pelo mesmo caminho do **Ajustar**.
   - **O cavalete na ala:** a estação `easel`, a pose `paint`, o avental e a câmera do Harker, e a tela se pintando aos poucos.
2. **Tailscale no iPhone:** a VPN ligada, o app aberto pelo endereço do Tailscale, o pareamento dentro do app instalado e o teste de push.
3. **Atualizar os pacotes** com falha de segurança.
4. **Oficina, próximas etapas:**
   - criar um projeto novo pelo app (pasta, `git init` e cadastro), dentro de uma pasta-raiz que você escolher;
   - tirar do chat os avisos de tarefa, se você quiser, e separar o sino por aba;
   - uma linha de resumo dos projetos no Quadro;
   - a identidade visual (o BrandKit da 9.4) na página do projeto;
   - a lista de branches do etnaD esperando revisão, com o resumo do diff.
5. **Prévia, próximas etapas:**
   - no iPhone, por uma porta própria no Tailscale, com chave no endereço;
   - a prévia do branch de uma tarefa, numa cópia do commit, como a da conferência da Mina;
   - capturas de tela no relatório, em 390 e 1280 px, com o Edge que o Harker já usa.
6. **Backlog,** só quando você pedir:
   - personalidade com humores;
   - um agente companheiro para conversar;
   - o Google Calendar;
   - deixar o Renfield mais rápido. É isso que trava qualquer volta da voz.

## Receitas guardadas

- **Ditado, se voltar:**
  - o programa é o `whisper.cpp` na build `b5454`, pacote `whisper-bin-win-cuda-12.4.0-x64.zip`;
  - o modelo é o `ggml-large-v3-turbo-q5_0.bin`;
  - o comando é `whisper-cli -m <modelo> -f <wav 16 kHz mono> -l pt -nt -np`, aberto a cada ditado.

  Na RTX 4060, ele levou 1,1 s e ocupou ~1 GB da placa só nesse tempo. No processador, levou de 6 a 9 s.
- **Voz do Renfield,** para quando ele responder em até 3 s:
  - o modelo é o Qwen3-TTS 12Hz 1.7B Base, pelo `faster-qwen3-tts`, com o `transformers` fixado na 5.15.1, porque a 5.22 quebra o carregamento;
  - a voz é clonada da `pm_santa` do Kokoro 82M, lendo "Boa tarde! Eu sou o Renfield, o mordomo da casa. Cuido da sua agenda, dos lembretes e de tudo o que você precisar, todo dia, a qualquer hora."

  Na RTX 4060, levou 0,45 s até começar a falar.
