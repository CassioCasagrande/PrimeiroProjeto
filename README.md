# PrimeiroProjeto — Sistema do Sítio de Eventos
trabalho do curso AM

Sistema web para organizar os eventos do sítio: clientes, eventos, alimentação, itens alugados,
pagamentos (parcelas) e comissão dos vendedores. Funciona no computador e no celular, com login
para várias pessoas.

O planejamento completo (todos os módulos e as próximas fases) está em [`docs/ESTRUTURA.md`](docs/ESTRUTURA.md).

## Como rodar

Requisito: **Node.js 22.13 ou mais novo** (o banco de dados SQLite já vem embutido no Node).

```bash
npm install
npm start
```

Abra http://localhost:3000 e entre com login **admin** e senha **admin**.
Troque a senha em **Minha senha** e cadastre os outros usuários em **Usuários**.

Os dados ficam no arquivo `dados/sitio.db` — faça cópia de segurança desse arquivo.
Variáveis opcionais: `PORT` (porta), `BANCO` (caminho do arquivo do banco), `FUSO` (fuso horário, padrão `America/Sao_Paulo`).

## O que já funciona (Fase 1)

- **Eventos**: tipo, cliente (quem contrata), vendedor, datas (vários dias para retiros), horário,
  nº de pessoas, valor da locação, desconto, status (Orçamento, Confirmado, Realizado, Cancelado).
  Aviso quando há outro evento nas mesmas datas.
- **Alimentação**: tem/não tem, **valor por pessoa** próprio de cada evento (em retiros, pelo
  pacote inteiro) e cardápio. Total da alimentação = pessoas × valor por pessoa.
- **Itens alugados** (mesas, cadeiras, bancos de cerimônia, aparador, mobiliário): cobrados à parte,
  com **quantidade e valor informados em cada evento**; estoque, bloqueio quando falta item na
  data, registro de avarias.
- **Pagamentos**: geração automática de parcelas (1ª = sinal), data de vencimento, data e
  **forma de pagamento**, parcelas atrasadas.
  Situação do evento calculada sozinha: **A pagar → Pagando → Pago**.
- **Comissão**: **20% do valor total**, liberada quando o cliente paga a **1ª parcela**;
  aviso se o sinal for menor que a comissão; registro do pagamento ao vendedor.
- **Painel**: próximos eventos, parcelas atrasadas, a receber em 30 dias, comissões a pagar.
- **Clientes, Vendedores, Itens, Usuários** (perfis administrador e usuário).

## Fase 2 — Financeiro

- **Caixa**: contas de caixa (dinheiro e banco/Pix) com saldo inicial; saldo de cada conta e total;
  extrato por período com saldo acumulado; resumo por categoria; entradas e saídas manuais;
  transferência entre contas (ex.: depositar o dinheiro no banco).
- **Lançamentos automáticos**: parcela recebida → **entrada**; comissão paga → **saída**;
  conta paga → **saída**. Pagamento em *Dinheiro* vai para o caixa em dinheiro; as demais formas,
  para o banco (ou a conta escolhida). Desfazer o pagamento remove o lançamento.
- **Contas a pagar**: descrição, fornecedor, categoria, valor, vencimento, situação
  (Em aberto, Atrasada, Paga), contas **mensais** (ao pagar, cria a do mês seguinte) e
  ligação opcional a um evento.
- **Lucro por evento**: os custos ligados ao evento e a comissão são descontados do valor total.
- **Painel**: saldo em caixa, contas a pagar atrasadas e dos próximos 7 dias.

## Testes

```bash
npm test
```

## Próximas fases

Funcionários e escalas (gerando diárias em contas a pagar), relatórios (lucro por período,
fluxo de caixa mensal), contrato em PDF. Ver `docs/ESTRUTURA.md`.
