# Recolixo

App de recolha de lixo para Maputo: o cliente marca a localização (ou chega por QR code), vê as empresas da zona com preços e dias, e paga no app. O Recolixo retém a comissão (10%) e repassa o resto à empresa de recolha.

## UI (Civic Ops)
Redesenho baseado no export do Stitch (`lixoapp_design_system.md`): tokens de cor claro/escuro, Outfit + Hanken Grotesk + Spline Sans Mono, navegação em pílulas (sem hambúrguer), dock flutuante de ação, cartões com bordas `outline-variant`.

## Ecrãs
- **Entrada**: escolha de perfil (Empresa de Recolha / Cliente)
- **Cliente**: Início · Empresas (mapa/GPS/zona + preços) · Faturas · Perfil · Checkout (M-Pesa / e-Mola, repasse + comissão)
- **Empresa**: Dashboard (KPIs, repasses) · Clientes · Rotas · Veículos

## QR codes
Cada brochura pode apontar para uma zona: `https://kceryeus.github.io/lixo-app/?zona=polana`
Zonas: `polana`, `sommerschield`, `baixa`, `costa-do-sol`, `matola` (ver `data.js`).

## Correr
Sem build: abrir `index.html` (apresentação) ou `cliente.html` (app) ou `python3 -m http.server`. Estado guardado em `localStorage` (chave `recolixo.v1`).

## Estado atual / por ligar
- Pagamentos **simulados** (nenhum valor é cobrado). Falta integrar M-Pesa/e-Mola e cartão no backend.
- Dados (empresas, clientes, veículos, zonas) são de demonstração em `data.js`.
- Para App Store / Play Store: embrulhar com Capacitor e embarcar as fontes localmente.

## Duas apps

- **App Cliente** — `cliente.html` (QR `cliente.html?zona=<zona>`): login por telemóvel + código SMS, escolha da empresa, pagamento da mensalidade.
- **App Recolhedor** — `recolhedor.html`: conta da empresa (email + palavra-passe), dashboard, clientes, rotas e veículos.

As duas partilham `data.js`, `backend.js`, `app.js` e `styles.css`; o modo vem de `window.RECOLIXO_APP` em cada HTML.

**SMS:** ligue um fornecedor em Supabase → Authentication → Sign In / Providers → Phone. Depois ponha `smsObrigatorio: true` em `data.js` para remover o "Continuar sem código (modo de demonstração)".

## SuperAdmin

`superadmin.html` (tema escuro, desenho do Stitch) — só para a equipa Recolixo. A autorização está no servidor (funções `admin_*`, só para quem está em `public.superadmins`); a página não está ligada às apps e tem `noindex`.

- **Resumo:** totais, comissão, valor a repassar e tabela de repasses por empresa.
- **Transferir:** modal com cálculo (cobrado − comissão), escolha da conta de destino (M-Pesa, e-Mola, NIB) e comprovativo com referência `REC-AAAA-NNNN`. Regista o repasse e marca as faturas como repassadas; **o envio do dinheiro faz-se fora da app**. Com `modo_demo` ativo o comprovativo fica marcado como demonstração.
- **Utilizadores:** todas as contas das duas apps, suspender/reativar, dar/retirar superadmin.
- **Empresas:** ativar/suspender, contas de acesso e contas de destino do repasse.
- **QR Codes:** gera brochuras (`?zona=<zona>&b=<código>`) com QR real, conta leituras e subscrições por brochura e imprime em A5.
- **Registo:** últimas 100 ações.

## Ocorrências, retenção de repasse e confirmação de recolha
- **Cliente**: "Reportar falha" (camião não passou / recolha incompleta / atraso) retém o repasse da fatura do mês; "Alertas" guarda preferências de WhatsApp/SMS (o envio real ainda não está ligado); código de recolha pessoal.
- **Recolhedor**: "Confirmar recolha" valida o código do cliente, com foto opcional (bucket privado `provas`).
- **SuperAdmin**: separador "Ocorrências" — Libertar repasse ou Reembolsar (a devolução do dinheiro é feita fora da app).

- **Comissão por empresa**: editável no SuperAdmin (Empresas → Comissão %); vazio = taxa padrão (10%). Só as faturas por pagar assumem a nova taxa.

- **Prazos**: a empresa tem 48 h para reagendar após uma falha (aviso no painel do recolhedor).
- **Validação**: uma recolha só fica validada com uma foto cujos metadados (EXIF) sejam do próprio dia, ou com a confirmação do cliente. Não há confirmação automática.
- **Alertas**: dentro da app, o gestor e o motorista veem os clientes com lixo marcado há mais de 24 h sem recolha validada. Não há notificações com a app fechada.
- **Fotos**: apagam-se ao fim de 60 dias. A função `limpar-provas` corre todos os dias às 02:00 (UTC) através do `pg_cron`.

## Segurança (base de dados)
- RLS em todas as tabelas **e** privilégios mínimos por tabela/coluna (anon/authenticated só têm o que a app usa). O código de recolha do cliente só se lê com `meu_codigo()`; ninguém edita `suspenso` nem `codigo`.
- Tudo o que mexe em dinheiro, repasses e retenções passa por funções `SECURITY DEFINER` com verificação (`_exige_admin`, membro da empresa ou dono da conta).
- Pendente antes de clientes reais: CAPTCHA nas contas anónimas, proteção contra palavras-passe vazadas e SMS/palavra-passe em vez de login anónimo.

## Mapa de paragens (app do recolhedor → Rotas)
O cliente toca em "Tenho lixo para recolher"; o ponto marcado aparece no mapa do recolhedor. A ordem das paragens é calculada em `rota.js` (exata até 12 paragens; aproximada acima), em linha reta. "Navegar" abre o Google Maps do telefone (sem chave de API). Confirmar a recolha com o código do cliente fecha a marcação.

## Funções e privacidade
- **Gestor**: vê clientes, finanças, frota e rotas. **Motorista**: vê apenas as paragens ativas, a frota e as rotas (leitura). A função é escolhida no SuperAdmin ao associar a conta.
- A morada, o telefone e o ponto exato só são enviados à empresa enquanto a paragem está ativa (lixo marcado, dia agendado ainda por recolher, ou falha por reagendar).
- Limites: 10 códigos errados em 15 minutos; 5 pedidos por cliente em 24 horas; 60 leituras de QR por minuto (no total).

## Ligar o SMS (quando houver fornecedor)
1. Supabase → Authentication → Providers → Phone: activar e colocar as credenciais do fornecedor (nunca no código).
2. Testar a entrada por código num telemóvel real.
3. Em `data.js`, passar `smsObrigatorio` para `true`: desaparece o "continuar sem código" e as sessões anónimas da app do cliente terminam.
4. Desactivar "Anonymous sign-ins" no Supabase.
