# Rachid Head Shop

Loja online feita com Next.js, React, TypeScript e Prisma. O catálogo, os pedidos e as contas são persistidos em PostgreSQL gerenciado pelo Supabase.

## Requisitos

- Node.js 22.5 ou superior
- npm

## Executar localmente

Copie o exemplo, configure `DATABASE_URL` (pooler de transação do Supabase) e `DIRECT_URL` (pooler de sessão) no `.env`, depois rode:

```powershell
npm install
Copy-Item .env.example .env
npm run db:setup
npm run dev
```

Abra <http://localhost:3000>. Para uma instalação nova, `db:setup` aplica as migrações e carrega os produtos iniciais. Para preservar os dados do SQLite que já estava em `prisma/dev.db`, rode `npm run db:deploy`, confira o arquivo com `npm run db:import-sqlite -- --dry-run` e depois rode `npm run db:import-sqlite` (não rode `db:setup` antes, pois o importador exige um destino vazio). O importador lê o arquivo diretamente, não cria exportação com dados pessoais e aborta se o destino já contiver registros. Não apague o arquivo SQLite até confirmar os dados no Supabase.

## Recursos

- Catálogo vindo do banco de dados, busca e filtros por categoria
- Carrinho salvo no navegador
- Área do cliente com conta, endereço salvo e histórico de pedidos
- Entrega local por bairro (valor cadastrado por bairro no admin), com entrega terceirizada cotada pelo WhatsApp para qualquer outro CEP
- Busca de endereço por CEP com reservas (ViaCEP → BrasilAPI) e integração oficial dos Correios opcional, desligada até a loja ter contrato
- Resumo do pedido preparado para envio ao WhatsApp cadastrado pela empresa
- Registro persistente de pedidos, com preço recalculado no servidor
- Consulta de saúde em `/api/health`
- Upload de imagens de produtos para o Supabase Storage, sem digitar URLs no painel
- Painel administrativo protegido para gerenciar produtos e acompanhar pedidos

## Área administrativa

Acesse `/admin` e entre com a senha definida em `ADMIN_PASSWORD`. Para habilitar o acesso localmente, gere uma senha forte com pelo menos 12 caracteres e um segredo aleatório com pelo menos 32 caracteres para `ADMIN_SESSION_SECRET`, e defina ambos no arquivo `.env`. Por exemplo, no PowerShell:

```powershell
$bytes = [byte[]]::new(32)
[Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
[Convert]::ToBase64String($bytes)
```

Use o valor gerado para `ADMIN_SESSION_SECRET` e configure a senha administrativa separadamente. Gere outro segredo aleatório para `CUSTOMER_SESSION_SECRET`. Em produção, configure essas variáveis como segredos no provedor de hospedagem — nunca as publique no repositório. A sessão administrativa expira após 8 horas e a sessão do cliente após 30 dias. O painel permite gerenciar produtos, categorias (crie uma categoria no próprio formulário de produto), imagens, clientes cadastrados (com busca e exportação CSV), custo, estoque mínimo, bairros e valores de entrega local, dados da empresa e pedidos. A seção Clientes mostra somente nome, e-mail, telefone e data do cadastro; utilize os contatos apenas conforme a autorização dos clientes. Para imagens, escolha arquivos JPEG, PNG, WebP ou AVIF de até 4 MB no computador; o envio ao bucket do Supabase Storage é feito pelo servidor e só pode ser iniciado no painel autenticado. O bucket `product-images` precisa estar configurado como público para exibir as imagens no catálogo; a chave de serviço fica apenas no servidor. Em Estoque, produtos ativos com quantidade igual ou inferior ao mínimo aparecem como alerta. Ao registrar um pedido, o estoque é reservado; ao cancelar, a quantidade é devolvida. Reativar um pedido tenta reservar o estoque novamente.

Clientes criam conta em `/cliente` com e-mail, CPF válido, telefone e senha, salvam o endereço e consultam seus próprios pedidos. Na busca do CEP, rua, bairro, cidade e UF são preenchidos automaticamente; se o bairro identificado pelo CEP tiver entrega local cadastrada, ele é selecionado, e se não tiver (bairro sem cadastro ou outra cidade), o bairro fica editável e o endereço salva normalmente — o pedido usa a entrega terceirizada pelo WhatsApp (ou os Correios, se um dia a integração for ativada). O CPF é armazenado como HMAC, não em texto simples; contas existentes precisam cadastrá-lo no perfil após entrar. O Supabase Auth gerencia as senhas. A recuperação exige e-mail e CPF correspondentes, envia um token de uso único por SMTP e invalida as sessões anteriores ao redefinir a senha.

Visitantes também podem informar o CEP na landing page para consultar as opções de frete. A consulta de endereço tenta, nesta ordem: API oficial dos Correios (só se configurada, ver abaixo), ViaCEP e BrasilAPI; só retorna “CEP não encontrado” quando todos os provedores dizem que o CEP não existe — falha de provedor vira pedido para tentar de novo. Para concluir um pedido, ainda é necessário entrar na conta. Em `/admin` → Entregas, cadastre só o bairro e o valor da entrega (um a um ou vários de uma vez, um por linha, com valor padrão) — sem CEP de entrada e saída: o cliente digita o CEP, o sistema identifica o bairro e cobra o valor dele. Bairro duplicado é rejeitado nomeando o cadastro existente. A entrega local só é oferecida na cidade da empresa e para bairro cadastrado ativo; zonas antigas por faixa de CEP seguem como fallback de transição. Bairro sem cadastro usa a opção terceirizada, com frete pendente de cotação pelo WhatsApp. Após registrar um pedido, o site abre um link do WhatsApp da empresa com os itens, endereço, pagamento, subtotal, frete e total preenchidos. O cliente ainda precisa tocar em **Enviar** no WhatsApp; o site não envia mensagens em nome do usuário.

Em `/admin` → Produtos, use **Promoção** no card para aplicar um desconto de 5% a 90%. A promoção altera o preço calculado pelo servidor e permanece ativa até ser removida pelo admin. O desconto aparece no card do catálogo e na seção Promoções. Ao entrar na área do cliente, o cliente também verá promoções de produtos associados a pedidos anteriores não cancelados.

Em `/admin` → Receita, selecione os últimos 7, 15, 30, 120 ou 240 dias ou um intervalo personalizado. A análise exclui pedidos cancelados e frete; representa pedidos registrados, não pagamentos confirmados. O lucro e as margens ficam indisponíveis se faltar custo em qualquer item vendido no período. Custos de novos pedidos são preservados como histórico no momento da compra; pedidos anteriores sem esse registro não são tratados como lucro integral.

## Pagamentos e produção

O site **não processa nem confirma pagamentos**. Para pedidos em Pix, gera um QR code e um código copia-e-cola com a chave configurada em `PIX_CHAVE`; o valor considera o desconto e o frete conhecido. Quando o frete estiver a combinar, o QR não fixa um valor e o cliente precisa informar no banco o total combinado. A confirmação continua manual pela loja. Cartão e boleto são registrados somente como preferência; não envie nem armazene dados de cartão neste aplicativo. Para confirmação automática, integre um provedor de pagamentos e confirme o resultado por webhook.

Em produção na Vercel, configure `DATABASE_URL`, `DIRECT_URL`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `CUSTOMER_SESSION_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `CUSTOMER_SMTP_USER` e `CUSTOMER_SMTP_PASSWORD`. A chave anon/public pode ser exposta no navegador; a chave de serviço deve ficar exclusivamente no servidor. Nunca use uma chave `service_role` ou `sb_secret_` no navegador nem a publique no GitHub. Para recuperação sem domínio próprio, use uma conta Gmail com verificação em duas etapas e uma senha de app; configure `CUSTOMER_SMTP_USER` com esse endereço e `CUSTOMER_SMTP_PASSWORD` com a senha de app como segredo na Vercel. O padrão é Gmail SMTP em `smtp.gmail.com:465`; para outro servidor, configure também `CUSTOMER_SMTP_HOST` e `CUSTOMER_SMTP_PORT`. A recuperação não depende do SMTP nem dos templates de e-mail do Supabase Auth. Configure também `SUPABASE_STORAGE_BUCKET=product-images` e crie no Supabase Storage um bucket público com esse nome. Copie os endereços de conexão com pooler do botão **Connect** no Supabase: use o pooler de transação (porta 6543) para `DATABASE_URL` e o pooler de sessão (porta 5432) para `DIRECT_URL`. As senhas na URL precisam estar codificadas para URL. Nunca publique URLs do banco, senhas ou segredos no GitHub. Execute `npm run db:deploy` após configurar as variáveis e antes de abrir o site.

As tarifas locais são definidas por bairro no painel administrativo (Admin → Entregas), casando o bairro que o CEP retorna sem diferenciar acento ou caixa. No bloco **Cálculo do frete** da mesma tela dá para ativar o cálculo automático por distância a partir do endereço da loja (padrão: Rua Dr. Gilberto Studart, 2326, CEP 60191-365): preencha o **consumo do veículo (km/L)** e o **preço do combustível (R$/L)** — a base da fórmula — e, se quiser, ida e volta, taxa fixa, margem, valor mínimo e arredondamento. Com o cálculo ativo, qualquer bairro de Fortaleza identificado pelo CEP é cobrado pela fórmula (distância de rota via OSRM a partir das coordenadas dos CEPs; sem rota, estimativa em linha reta × 1,35); o valor manual de cada bairro vira reserva para quando a distância não puder ser obtida, e bairro cadastrado inativo continua sem entrega local. O frete terceirizado só é confirmado pela loja no WhatsApp.

## Entregas e Correios

**Hoje a loja não tem contrato com os Correios, e nada precisa ser feito:** o fluxo completo sem contrato já funciona sozinho — busca de endereço por CEP (ViaCEP, com BrasilAPI de reserva), entrega local por bairro na cidade da loja e, para qualquer outro CEP, entrega terceirizada com valor a combinar pelo WhatsApp. Cliente de outra cidade consegue salvar o endereço e pedir normalmente.

A integração com as APIs oficiais dos Correios (Busca CEP, Preços e Prazos, em `lib/correios.ts`) já está no código, mas **desligada**: sem contrato ela não ativa, e deixar as variáveis `CORREIOS_*` vazias não quebra nada. Ela só passa a cotar PAC/SEDEX (preço + prazo no checkout, somados ao total do pedido) depois que a loja tiver contrato. Para ativar no futuro:

1. Contratar com os Correios os serviços **86738** (Busca CEP), **38202** (Preços) e **38210** (Prazos), com conta PJ no Meu Correios.
2. No CWS dos Correios, gerar o **código de acesso** (ou a **chave de subdelegação**) e anotar contrato, cartão de postagem e DR.
3. Preencher as variáveis `CORREIOS_*` do `.env.example` na Vercel (nunca no repositório): usuário, código de acesso ou chave, cartão/contrato, DR e `CORREIOS_SERVICOS` com os códigos de serviço **do contrato** no formato `PAC:03298,SEDEX:03220` (códigos apenas de exemplo).
4. Cadastrar o **CEP da loja** em Admin → Dados da empresa (é o CEP de origem da cotação; `CORREIOS_CEP_ORIGEM` é só reserva) e ajustar o **pacote padrão** (`CORREIOS_PESO_GRAMAS`, `CORREIOS_COMPRIMENTO_CM`, `CORREIOS_LARGURA_CM`, `CORREIOS_ALTURA_CM`) medindo a caixa real.
5. Testar antes com `CORREIOS_AMBIENTE="homologacao"` e só depois virar para `"producao"`. Se o contrato de prazos usar outra base de URL, aponte `CORREIOS_PRAZO_URL`.

Limitação atual: os produtos ainda não têm peso/dimensões próprios, então a cotação dos Correios usa um **pacote padrão único** para qualquer pedido. Cadastrar peso e dimensões por produto (e somar o carrinho) é o próximo passo quando a integração for ativada.

### Alternativas sem contrato (não implementadas)

Se a loja quiser cotação nacional automática **sem** contrato direto com os Correios, os caminhos são:

- **Agregador de fretes** (ex.: Melhor Envio, SuperFrete, Frenet): a loja cria conta própria no agregador, que cota Correios e transportadoras pela API dele, sem contrato direto. Depende de escolha e conta da loja — por isso não está implementado.
- **Tabela manual por região**: tarifas fixas por faixa de CEP/UF cadastradas pela própria loja, sem chamada externa. Simples, mas exige manter os valores atualizados na mão.

Até lá, fora da entrega local vale a terceirizada pelo WhatsApp.

## Comandos

| Comando | Uso |
| --- | --- |
| `npm run dev` | Desenvolvimento |
| `npm run build` | Gerar build de produção |
| `npm start` | Servir o build |
| `npm run lint` | Executar ESLint |
| `npm run typecheck` | Verificar tipos TypeScript |
| `npm test` | Testes de CEP/Correios (node --test, sem dependência nova) |
| `npm run db:setup` | Criar o banco e inserir dados iniciais |
| `npm run db:seed` | Recarregar categorias e produtos iniciais |
| `npm run db:studio` | Abrir o Prisma Studio |
| `npm run db:deploy` | Aplicar migrações no PostgreSQL |
| `npm run db:import-sqlite` | Importar o SQLite local para um PostgreSQL vazio |

## API

- `GET /api/health` — estado da aplicação e do banco
- `GET /api/catalogo/produtos` — categorias e produtos ativos
- `GET /api/frete?cep=60000000` — valida o CEP e retorna endereço, bairro identificado, entrega local daquele bairro e opções de entrega (local, Correios se configurado, terceirizada)
- `POST /api/frete` — mesmo retorno, com `{ "cep": "60000000" }` no corpo
- `POST /api/pedido` — registrar um pedido autenticado; os preços e a tarifa local são recalculados no servidor
- `POST /api/admin/categorias` — cadastrar categoria, restrito ao administrador
- `/api/cliente/*` — autenticação, perfil e histórico privado do cliente

O arquivo `.env.example` documenta as variáveis disponíveis. Nunca publique valores reais de chaves ou credenciais.

## Aplicativos instaláveis

A loja, a área do cliente e o admin são três aplicativos instaláveis separados (PWA), cada um com nome, ícone e tela inicial próprios:

| App | Endereço | Manifest |
| --- | --- | --- |
| Rachid (loja) | `/` | `public/manifest-loja.webmanifest` |
| Rachid Cliente | `/cliente` | `public/manifest-cliente.webmanifest` |
| Rachid Admin | `/admin` | `public/manifest-admin.webmanifest` |

Como instalar:

- **Android (Chrome):** abra o endereço do app desejado e toque em **Instalar aplicativo** (no topo da loja ou no botão flutuante do cliente/admin), ou use o menu do Chrome → **Instalar app**. Cada endereço instala um ícone separado na tela inicial.
- **iPhone/iPad (Safari):** abra o endereço, toque em **Compartilhar** e depois em **Adicionar à Tela de Início**. Repita para cada app que quiser instalar.

Os ícones (192/512, versões maskable e apple-touch 180 por app) são gerados no servidor pela rota `app/api/icones/[app]/route.tsx` (`/api/icones/<loja|cliente|admin>?size=180|192|512`, com `&maskable=1` para a versão maskable), sem arquivos binários no repositório. O service worker (`public/sw.js`) é network-first na navegação, cacheia só assets estáticos e nunca cacheia `/api/`.
