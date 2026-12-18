# PrimeiroProjeto — Sistema do Sítio de Eventos
trabalho do curso AM

Sistema web para organizar os eventos do sítio: clientes, eventos, alimentação, itens alugados,
pagamentos (parcelas) e comissão dos vendedores. Funciona no computador e no celular, com login
para várias pessoas.

O planejamento completo (todos os módulos e as próximas fases) está em [`docs/ESTRUTURA.md`](docs/ESTRUTURA.md).

## Como rodar no Windows (mais fácil)

1. Instale o **Node.js** versão **LTS** em https://nodejs.org (avançar, avançar, concluir).
2. Baixe o sistema: no GitHub, abra este repositório, escolha o branch do sistema,
   clique em **Code → Download ZIP** e extraia a pasta.
3. Dê **dois cliques em `iniciar.bat`**. Na primeira vez ele instala o que falta (precisa de internet).
4. O navegador abre em http://localhost:3000. Login **admin**, senha **admin**.

A janela preta precisa **ficar aberta** enquanto o sistema estiver em uso; fechar a janela desliga o sistema.

## Como rodar (qualquer sistema)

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

## Fase 3 — Funcionários

- **Cadastro**: nome, contato, CPF, Pix, função, vínculo **Fixo** (salário mensal e dia do pagamento)
  ou **Diarista**, e o **valor da diária de cada pessoa** (cada uma pode ter o seu).
- **Escala do evento**: escolhe-se a pessoa e os dias (em retiros, vários dias de uma vez); o valor
  vem do cadastro e pode ser trocado só naquele evento. Presença/falta por dia.
  Aviso quando a pessoa está em outro evento no mesmo dia.
- **Diárias automáticas**: cada dia escalado com valor vira uma conta a pagar (categoria Pessoal)
  ligada ao evento, e entra nos custos e no lucro dele. Falta remove a diária.
- **Ficha do funcionário**: quanto há a pagar, eventos trabalhados, pagamentos feitos e
  **pagar várias diárias de uma vez** (sai do caixa).
- **Salários**: botão que gera, para o mês escolhido, uma conta a pagar com o salário de cada fixo
  (vencimento no dia de pagamento do mês seguinte), sem duplicar.
- Vendedores continuam em cadastro separado.

## Testes

```bash
npm test
```

## Próximas fases

Relatórios (lucro por período, fluxo de caixa mensal, comissões por vendedor), contrato em PDF,
ficha do evento para a cozinha/equipe. Ver `docs/ESTRUTURA.md`.
