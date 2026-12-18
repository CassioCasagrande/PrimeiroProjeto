# Sistema de Gestão do Sítio de Eventos — Estrutura

Documento de planejamento: módulos, cadastros, campos, regras de negócio e fases de desenvolvimento.

---

## 1. Visão geral

O sistema gira em torno do **Evento**. Quase tudo se liga a ele:

```
                 ┌──────────────┐
                 │   CLIENTE    │ (quem contrata)
                 └──────┬───────┘
                        │ 1:N
┌────────────┐   ┌──────▼───────┐   ┌──────────────────┐
│ VENDEDOR   ├──►│    EVENTO    │◄──┤ ITENS ALUGADOS   │ (cadeiras, bancos...)
└─────┬──────┘   └──┬───┬───┬───┘   └──────────────────┘
      │             │   │   │
      ▼             │   │   └──────► CARDÁPIO / ALIMENTAÇÃO
  COMISSÃO          │   │
                    │   └──────────► ESCALA DE FUNCIONÁRIOS
                    ▼
             PARCELAS A RECEBER ──► CAIXA ◄── CONTAS A PAGAR
```

- **Entradas** = pagamentos recebidos dos clientes (e outras receitas).
- **Saídas** = contas a pagar (fornecedores, funcionários, comissões, despesas fixas).
- **Caixa** = onde toda entrada e toda saída efetivamente acontece.

---

## 2. Módulos

| # | Módulo | Para que serve |
|---|--------|----------------|
| 1 | Clientes | Cadastro de quem contrata (pessoa ou igreja/empresa) |
| 2 | Eventos | Coração do sistema: data, tipo, pessoas, valores, status |
| 3 | Alimentação / Cardápio | Se tem alimentação, o cardápio e o valor |
| 4 | Itens para locação | Estoque de cadeiras, bancos, mesas etc. e o que cada evento alugou |
| 5 | Recebimentos | Parcelas, datas, formas de pagamento, situação do pagamento |
| 6 | Vendedores e Comissões | Quem vendeu cada evento e quanto ganha |
| 7 | Funcionários | Cadastro, escala por evento, pagamento |
| 8 | Contas a pagar | Fornecedores, despesas fixas e variáveis |
| 9 | Caixa | Entradas, saídas, saldo, abertura/fechamento |
| 10 | Agenda e Relatórios | Calendário, painel, lucro por evento, inadimplência |
| 11 | Usuários | Login e permissões (admin, financeiro, vendedor) |

---

## 3. Cadastros e campos

### 3.1 Cliente (contratante)
| Campo | Observação |
|-------|-----------|
| Nome / Razão social | |
| Tipo | Pessoa física, Igreja, Empresa, Outro |
| CPF / CNPJ | |
| Telefone / WhatsApp | |
| E-mail | |
| Endereço | |
| Responsável | Útil para igrejas/empresas (ex.: pastor, coordenador) |
| Observações | |

### 3.2 Evento
| Campo | Observação |
|-------|-----------|
| Nome do evento | Ex.: "Retiro Jovens Igreja X" |
| Tipo | Casamento, Aniversário, Retiro de igreja, Corporativo, Formatura, Outro |
| Cliente | Quem contrata |
| Vendedor | Quem fechou a venda |
| Data/hora de início | |
| Data/hora de término | Retiros duram vários dias |
| Nº de pessoas (previsto) | |
| Nº de pessoas (confirmado/final) | Usado para recalcular alimentação |
| Valor da locação | Valor do espaço |
| Tem alimentação? | Sim / Não |
| Valor da alimentação | Calculado pelo cardápio (ver 3.3) |
| Valor dos itens alugados | Soma automática (ver 3.4) |
| Desconto | |
| **Valor total** | Locação + alimentação + itens − desconto |
| Status do evento | Orçamento → Confirmado → Realizado / Cancelado |
| Status do pagamento | **A pagar → Pagando → Pago** (automático, ver 3.5) |
| Contrato | Anexo (PDF) |
| Observações | |

### 3.3 Alimentação e cardápio
Cada evento pode ter um ou mais **serviços de refeição** (essencial para retiros com vários dias):

| Campo | Observação |
|-------|-----------|
| Evento | |
| Dia | Ex.: 1º dia do retiro |
| Refeição | Café da manhã, Almoço, Lanche, Jantar, Coffee break, Buffet |
| Cardápio | Lista de pratos/itens |
| Nº de pessoas | Padrão = nº de pessoas do evento |
| Forma de cobrança | **Por pessoa** ou **valor fechado** |
| Valor | Por pessoa ou total |
| Custo estimado | Opcional: para saber o lucro da alimentação |

Sugestão: manter **cardápios-modelo** (ex.: "Buffet Simples", "Café Colonial") que podem ser copiados para o evento e ajustados.

### 3.4 Itens para locação (cadeiras, bancos etc.)

**Catálogo / estoque**
| Campo | Observação |
|-------|-----------|
| Item | Cadeira, Banco, Mesa redonda, Toalha, Colchão, Som, Tenda... |
| Quantidade total em estoque | |
| Valor de locação por unidade | |
| Valor de reposição | Para cobrar avaria/perda |

**Itens de cada evento**
| Campo | Observação |
|-------|-----------|
| Evento | |
| Item | |
| Quantidade | O sistema avisa se não houver estoque **naquela data** |
| Valor unitário / total | |
| Entregue em / Devolvido em | Controle de saída e retorno |
| Qtd. devolvida / avariada | Avarias podem gerar cobrança extra |

### 3.5 Recebimentos (pagamentos do cliente)
O valor total do evento é dividido em **parcelas**:

| Campo | Observação |
|-------|-----------|
| Evento | |
| Nº da parcela | Ex.: Sinal, 2/4, 3/4... |
| Valor | |
| Data de vencimento | |
| Data do pagamento | Vazia enquanto não pago |
| Forma de pagamento | Pix, Dinheiro, Cartão de crédito, Cartão de débito, Transferência, Boleto, Cheque |
| Comprovante | Anexo |
| Situação | Em aberto, Pago, Atrasado (automático) |

**Regra do status de pagamento do evento (automático):**
- **A pagar** → nenhuma parcela paga
- **Pagando** → pelo menos uma paga, mas ainda há saldo
- **Pago** → saldo = 0

Ao marcar uma parcela como paga, o sistema lança automaticamente uma **entrada no caixa**.

### 3.6 Vendedores e comissões
**Vendedor**: nome, contato, % de comissão padrão, ativo/inativo (pode ser funcionário ou externo).

**Comissão** (gerada por evento):
| Campo | Observação |
|-------|-----------|
| Evento / Vendedor | |
| Base de cálculo | Valor total, ou só locação (a definir) |
| % | Padrão do vendedor, editável por evento |
| Valor | |
| Situação | Pendente → Liberada → Paga |

Regra sugerida: a comissão é **liberada proporcionalmente ao que o cliente já pagou** (evita pagar comissão de evento cancelado ou não pago). Ao pagar a comissão, gera uma **saída no caixa**.

### 3.7 Funcionários
| Campo | Observação |
|-------|-----------|
| Nome, CPF, contato | |
| Função | Cozinheira, Garçom, Limpeza, Segurança, Caseiro, Recepção... |
| Vínculo | Fixo (salário mensal), Diarista, Freelancer |
| Valor | Salário ou valor da diária |
| Chave Pix / dados bancários | |

**Escala por evento**: funcionário, evento, dia(s), função, valor a pagar, presença confirmada.
A escala gera automaticamente **contas a pagar** (diárias). Salários fixos entram como despesa mensal recorrente.

### 3.8 Contas a pagar
| Campo | Observação |
|-------|-----------|
| Descrição | |
| Fornecedor / Favorecido | Mercado, açougue, energia, funcionário, vendedor... |
| Categoria | Alimentação, Pessoal, Comissão, Manutenção, Energia/Água, Impostos, Outros |
| Evento vinculado | Opcional — permite calcular o **lucro por evento** |
| Valor | |
| Vencimento | |
| Data do pagamento / Forma | |
| Recorrente? | Mensal (aluguel, luz, internet, salários) |
| Situação | Em aberto, Paga, Atrasada |

### 3.9 Caixa
| Campo | Observação |
|-------|-----------|
| Data | |
| Tipo | Entrada / Saída |
| Conta | Caixa físico (dinheiro), Banco, Conta Pix... |
| Valor | |
| Origem | Parcela de evento, Conta a pagar, Comissão, Lançamento avulso |
| Descrição | |

Funções: **abertura e fechamento diário**, saldo por conta, conferência do dinheiro em espécie, transferências entre contas (ex.: depósito do dinheiro no banco).

---

## 4. Fluxo de trabalho de um evento

```
1. ORÇAMENTO      Cliente pede orçamento → cadastra evento (status Orçamento)
                  com data, pessoas, alimentação, itens. Sistema checa se a data está livre.
2. FECHAMENTO     Cliente aceita → status Confirmado, gera parcelas, gera comissão (pendente),
                  emite contrato.
3. RECEBIMENTOS   Cada parcela paga → entrada no caixa; status do pagamento muda
                  (A pagar → Pagando → Pago); comissão é liberada proporcionalmente.
4. PREPARAÇÃO     Confirma nº final de pessoas, fecha cardápio, monta escala de
                  funcionários, separa itens alugados, lança compras (contas a pagar).
5. REALIZAÇÃO     Evento acontece → status Realizado. Registra devolução/avarias dos itens.
6. FECHAMENTO     Paga funcionários e comissão; relatório de lucro do evento
                  (recebido − custos vinculados).
```

---

## 5. Painel e relatórios

**Painel inicial**
- Próximos eventos (semana/mês) e calendário de ocupação
- Valores a receber nos próximos 30 dias / parcelas atrasadas
- Contas a pagar da semana / atrasadas
- Saldo atual do caixa (por conta)

**Relatórios**
- Eventos por status (A pagar / Pagando / Pago) e por tipo (retiros, casamentos...)
- Lucro por evento (receita − custos de alimentação, pessoal, comissão)
- Fluxo de caixa (diário/mensal) e projeção
- Comissões por vendedor e período
- Pagamentos por funcionário
- Itens mais alugados e disponibilidade de estoque por data
- Inadimplência (clientes com parcelas atrasadas)
- Ficha do evento para a cozinha/equipe (cardápio, nº de pessoas, horários, itens)

---

## 6. Modelo de dados (tabelas)

```
clientes            (id, nome, tipo, documento, telefone, email, endereco, responsavel, obs)
vendedores          (id, nome, telefone, perc_comissao, ativo)
eventos             (id, nome, tipo, cliente_id, vendedor_id, inicio, fim,
                     pessoas_previstas, pessoas_final, valor_locacao, tem_alimentacao,
                     valor_alimentacao, valor_itens, desconto, valor_total,
                     status_evento, obs)
cardapios_modelo    (id, nome, descricao, valor_por_pessoa)
refeicoes_evento    (id, evento_id, dia, refeicao, cardapio, pessoas,
                     tipo_cobranca, valor, custo_estimado)
itens_locacao       (id, nome, qtd_estoque, valor_unitario, valor_reposicao)
itens_evento        (id, evento_id, item_id, quantidade, valor_unitario,
                     entregue_em, devolvido_em, qtd_devolvida, qtd_avariada)
parcelas            (id, evento_id, numero, valor, vencimento, pago_em,
                     forma_pagamento, comprovante)
comissoes           (id, evento_id, vendedor_id, base, percentual, valor, situacao, pago_em)
funcionarios        (id, nome, cpf, telefone, funcao, vinculo, valor, pix, ativo)
escalas             (id, evento_id, funcionario_id, data, funcao, valor, presente)
fornecedores        (id, nome, documento, telefone, categoria)
contas_pagar        (id, descricao, fornecedor_id, categoria, evento_id, valor,
                     vencimento, pago_em, forma_pagamento, recorrente)
contas_caixa        (id, nome, tipo)                -- caixa físico, banco, pix
movimentos_caixa    (id, data, tipo, conta_caixa_id, valor, origem, origem_id, descricao)
usuarios            (id, nome, email, senha_hash, perfil)
```

Status de pagamento do evento **não precisa ser gravado**: é calculado a partir das parcelas.

---

## 7. Fases de desenvolvimento

| Fase | Entrega |
|------|---------|
| **1 — MVP** ✅ | Clientes, Eventos (com alimentação e locação), Parcelas com status A pagar/Pagando/Pago, Agenda |
| **2 — Financeiro** ✅ | Caixa, Contas a pagar, painel financeiro |
| **3 — Pessoas** ✅ | Vendedores e comissões, Funcionários e escalas |
| **4 — Operação** | Itens alugados com estoque por data, cardápios-modelo, ficha do evento |
| **5 — Extras** | Relatórios, contrato em PDF, lembretes de cobrança por WhatsApp, login com perfis |

---

## 8. Decisões tomadas

| Tema | Decisão |
|------|---------|
| **Comissão** | **20% sobre o valor total do evento**. A comissão é liberada quando o cliente paga a **primeira parcela** — esse primeiro pagamento é o que paga o vendedor. |
| **Alimentação** | Cobrada **por pessoa**. Cada evento tem seu próprio valor por pessoa (casamentos inclusive). Valor da alimentação = nº de pessoas × valor por pessoa. |
| **Itens alugados** | Usados **somente dentro do sítio** (sem entrega). Itens: mesas, cadeiras, bancos de cerimônia, aparador e mobiliário do sítio. |
| **Usuários** | **Várias pessoas** vão usar → sistema web com login, acessível pelo computador e pelo celular. |

Consequências no sistema:
- O % de comissão do vendedor vem preenchido com 20% (editável por evento, se um dia for preciso).
- Situação da comissão: **Pendente** (cliente ainda não pagou nada) → **Liberada** (primeira parcela paga) → **Paga** (vendedor recebeu).
- Recomendação: o **sinal (1ª parcela) deve ser de pelo menos 20%** do total, para cobrir a comissão. O sistema avisa quando a 1ª parcela for menor que a comissão.
- Como não há entrega, o controle de itens é de **quantidade reservada por data** (para não faltar mesa/cadeira se houver dois eventos no mesmo dia) e de **avarias**.

### Decisões complementares
- **Retiros de vários dias**: o valor da alimentação por pessoa é **pelo pacote inteiro** do retiro (não por dia).
  Valor da alimentação = nº de pessoas × valor do pacote por pessoa.
- **Itens alugados são cobrados à parte**, somente se o contratante quiser. **Cada evento tem seu próprio valor**:
  ao adicionar um item ao evento informa-se a **quantidade** e o **valor unitário** combinado (o total é calculado).
  O valor cadastrado no catálogo é apenas uma sugestão.

---

## 9. Como ficou o financeiro (Fase 2)

- **Contas do caixa**: "Caixa (dinheiro)" e "Banco / Pix" vêm criadas; dá para cadastrar outras (ex.: cada banco).
- **Conta automática por forma de pagamento**: *Dinheiro* → caixa em dinheiro; Pix, cartão, transferência, boleto e cheque → banco.
  Em contas a pagar é possível escolher outra conta no momento do pagamento.
- **Lançamentos automáticos** não podem ser apagados no Caixa: desfaz-se o pagamento na origem (parcela, comissão ou conta),
  para que evento, comissão e caixa nunca fiquem diferentes entre si.
- **Comissão**: o valor lançado no caixa é o do momento do pagamento. Se o valor do evento mudar depois, o sistema avisa a diferença.
- **Transferências** não contam como receita nem despesa.
- **Lucro previsto do evento** = valor total − custos ligados ao evento (contas a pagar) − comissão.

---

## 10. Como ficou a parte de pessoal (Fase 3)

Decisões: há **funcionários fixos e diaristas**; **o valor da diária varia por pessoa**; **vendedores ficam separados**.

- Cada funcionário tem seu **valor de diária** (fixos podem ter uma diária extra por evento, ou zero).
- **Escala**: uma linha por pessoa por dia do evento. O valor pode ser diferente naquele evento.
- Cada linha com valor (e sem falta) gera uma **conta a pagar** "Diária …", categoria Pessoal, ligada ao evento.
  Essa conta só é alterada pela escala (não por Contas a pagar), para não ficarem diferentes.
- Diária já paga não pode ser removida nem ter o valor mudado sem antes desfazer o pagamento.
- **Salários**: gerados por mês trabalhado, com vencimento no dia de pagamento do mês seguinte.
