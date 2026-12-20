# Gael Control Center

Painel administrativo do Discord que opera com a aplicação **Aegis**, um bot independente. O painel usa Next.js App Router, TypeScript, Tailwind CSS, componentes shadcn/ui, Lucide, Discord.js v14 e SQLite. A estrutura de navegação e cartões usa o [Studio Admin](https://github.com/arhamkhnz/next-shadcn-admin-dashboard) como referência.

## Executar

Use Node.js 24.13 ou superior da série 24. Em um Codespace próprio para este projeto, o devcontainer instala as dependências e encaminha a porta 3000.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Localmente, abra [http://localhost:3000](http://localhost:3000). Para produção, configure `APP_URL` com a origem HTTPS definitiva e execute:

```bash
npm run build
npm start
```

## Configurar a aplicação Aegis

1. Entre no [Discord Developer Portal](https://discord.com/developers/applications) e crie uma aplicação chamada **Aegis**. Use o Application ID em `DISCORD_CLIENT_ID`. O PKCE permite fazer a troca do código sem Client Secret. Preencha `DISCORD_CLIENT_SECRET` apenas se quiser autenticar a aplicação também com um segredo. Na seção **Bot**, gere o token do Aegis e coloque-o em `DISCORD_BOT_TOKEN`.
2. Adicione o callback `/api/oauth/callback` no OAuth2 do Aegis. Em desenvolvimento local, o endereço completo padrão é `http://localhost:3000/api/oauth/callback`. Em Codespaces, copie a origem da porta 3000 no painel **Ports** e registre esse endereço com o sufixo do callback. Com `APP_URL` vazio, o app calcula a origem a partir de `CODESPACE_NAME` e `GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN`, ou usa `http://localhost:3000` fora do Codespaces. Ajuste `APP_URL` explicitamente se estiver usando outro endereço. A porta privada exige acesso do operador no GitHub. Uma implantação HTTPS estável é adequada para acesso compartilhado.
3. Ative apenas **Server Members Intent** entre os intents privilegiados do Aegis. A API REST de membros exige essa opção. No gateway, o código usa `Guilds`, suficiente para a conexão, informações de servidores e eventos de operação.
4. Configure a instalação em servidor com o escopo `bot` e permissões iniciais em zero. Um proprietário autorizado instala o Aegis em **Ꝭĝatum** e **Aegis**. Para cada canal de publicação, permita ao cargo do bot **Ver canal** e **Enviar mensagens**. Conceda **Inserir links** nos canais em que embeds serão usados. O operador precisa dessas mesmas permissões pessoais no canal e de **Gerenciar servidor** no servidor.
5. Defina os IDs dos servidores e canais aprovados. Use o modo desenvolvedor do Discord para copiar os IDs. Use uma lista de IDs de usuários autorizados, separada por vírgulas, em `AUTHORIZED_DISCORD_IDS`. A branch pública de [Salabimsgoat/Aegis](https://github.com/Salabimsgoat/Aegis) expôs somente um README no momento da implementação. Confira os IDs na configuração original ou confirme-os separadamente antes de habilitar o login.
6. Reinicie o app depois de editar o ambiente. A tela **Integrações** mostra o callback e o estado da conexão.

| Variável | Conteúdo |
| --- | --- |
| `APP_URL` | Origem pública do painel, sem caminho |
| `DISCORD_CLIENT_ID` | Application ID do Aegis |
| `DISCORD_CLIENT_SECRET` | Client Secret opcional do OAuth2 do Aegis |
| `DISCORD_BOT_TOKEN` | Token do bot Aegis |
| `AUTHORIZED_DISCORD_IDS` | IDs Discord de operadores, separados por vírgulas |
| `LEGATUM_GUILD_ID`, `AEGIS_GUILD_ID` | IDs dos dois servidores |
| `LEGATUM_CHANNEL_IDS`, `AEGIS_CHANNEL_IDS` | IDs dos canais de publicação aprovados, separados por vírgulas |
| `DATABASE_PATH` | Arquivo SQLite, por padrão `./data/aegis.sqlite` |

Mantenha credenciais no ambiente do servidor, em `.env.local` ou em secrets do Codespace. A aplicação inicia com o login bloqueado até a configuração do OAuth2 e da lista de operadores. Uma lista vazia de canais bloqueia publicações.

## Operação

- **Membros** consulta o diretório por servidor, com filtros por cargo, tipo de conta e pesquisa por nome, apelido ou ID. Os membros ficam em cache temporário na memória para paginação.
- **Mensagens** exige confirmação, restringe o destino e desativa menções automáticas. O histórico exibe canal, estado, data e operador. Se a entrega aparecer como incerta, confira o canal antes de criar outra publicação.
- **Logs** reúne eventos internos, incluindo login, recusa, logout, publicações, exportações, participação voluntária e erros de integração. O CSV segue o filtro e aceita até 10.000 registros por exportação. Os horários do painel seguem o navegador, e o CSV grava UTC.
- **Rankings** agrega publicações dos operadores que aderiram, por servidor e mês UTC. Apenas publicações posteriores à adesão contam. Sair remove o operador do ranking.
- O OAuth2 solicita apenas `identify`. A sessão dura oito horas e o SQLite guarda apenas o hash do identificador de sessão. Cookies são `HttpOnly` e `Secure` em HTTPS. O fluxo usa state descartável e PKCE. Operações de escrita validam a origem e têm limites por operador. A aplicação utiliza sessões HTTP próprias e descarta os tokens OAuth após a identificação.
- Use um processo Node por instância e um diretório de dados persistente. O banco é inicializado automaticamente em modo WAL. Para copiar o banco enquanto estiver em uso, use uma ferramenta de backup do SQLite. Um Codespace interrompido fica offline e seu arquivo local acompanha o ciclo de vida desse Codespace.

## Testes

```bash
npm run typecheck
npm test
npm run build
npm run test:smoke
```

O teste HTTP usa um SQLite temporário e respostas simuladas do Discord. Ele verifica login autorizado e recusado, proteção de rotas, origem, replay do callback, auditoria, CSV e logout. A validação em servidores reais exige o aplicativo Aegis, a instalação autorizada, os segredos e os canais configurados.
