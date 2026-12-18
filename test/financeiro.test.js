const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { abrir } = require('../src/db');
const { criarApp } = require('../src/server');
const { proximoMes } = require('../src/financeiro');

let srv, base, cookie;
const chamar = async (metodo, url, corpo) => {
  const r = await fetch(base + url, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, corpo: await r.json() };
};
const ok = async (...a) => {
  const r = await chamar(...a);
  assert.ok(r.status < 300, `${a[0]} ${a[1]} → ${r.status} ${JSON.stringify(r.corpo)}`);
  return r.corpo;
};
const caixa = (q = '') => ok('GET', '/caixa?de=2027-01-01&ate=2027-12-31' + q);

before(async () => {
  const log = console.log; console.log = () => {};
  srv = criarApp(abrir(':memory:')).listen(0);
  console.log = log;
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}/api`;
  const r = await fetch(base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin', senha: 'admin' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(() => srv.close());

test('próximo mês ajusta fim de mês', () => {
  assert.equal(proximoMes('2027-01-31'), '2027-02-28');
  assert.equal(proximoMes('2027-12-10'), '2028-01-10');
});

test('recebimento, comissão e contas geram lançamentos no caixa', async () => {
  const [dinheiro, banco] = await ok('GET', '/contas-caixa');
  assert.equal(dinheiro.tipo, 'Dinheiro');
  await ok('PUT', `/contas-caixa/${dinheiro.id}`, { saldo_inicial: 500 });

  const cli = await ok('POST', '/clientes', { nome: 'João' });
  const vend = await ok('POST', '/vendedores', { nome: 'Carla' });
  let ev = await ok('POST', '/eventos', { nome: 'Aniversário', cliente_id: cli.id, vendedor_id: vend.id, inicio: '2027-06-01', valor_locacao: 10000 });
  ev = await ok('POST', `/eventos/${ev.id}/gerar-parcelas`, { quantidade: 2, primeiro_vencimento: '2027-03-01' });

  // Parcela paga em Pix → entra no banco; em dinheiro → entra no caixa físico
  ev = await ok('PUT', `/parcelas/${ev.parcelas[0].id}`, { pago_em: '2027-03-01', forma_pagamento: 'Pix' });
  ev = await ok('PUT', `/parcelas/${ev.parcelas[1].id}`, { pago_em: '2027-04-01', forma_pagamento: 'Dinheiro' });
  let cx = await caixa();
  assert.equal(cx.entradas, 10000);
  assert.equal(cx.contas.find((c) => c.id === banco.id).saldo, 5000);
  assert.equal(cx.contas.find((c) => c.id === dinheiro.id).saldo, 5500);
  assert.equal(cx.saldo_anterior, 500);

  // Desfazer pagamento remove o lançamento
  ev = await ok('PUT', `/parcelas/${ev.parcelas[1].id}`, { pago_em: null });
  assert.equal((await caixa()).entradas, 5000);
  ev = await ok('PUT', `/parcelas/${ev.parcelas[1].id}`, { pago_em: '2027-04-01', forma_pagamento: 'Dinheiro' });

  // Comissão paga → saída
  ev = await ok('PUT', `/eventos/${ev.id}/comissao`, { pago_em: '2027-03-02', forma_pagamento: 'Pix' });
  assert.equal(ev.comissao.valor_pago, 2000);
  cx = await caixa();
  assert.equal(cx.saidas, 2000);
  const movComissao = cx.movimentos.find((m) => m.origem === 'comissao');
  assert.equal((await chamar('DELETE', `/caixa/${movComissao.id}`)).status, 409);

  // Conta a pagar ligada ao evento → custo e lucro
  const conta = await ok('POST', '/contas-pagar', { descricao: 'Buffet', favorecido: 'Mercado X', categoria: 'Alimentação', evento_id: ev.id, valor: 1500, vencimento: '2027-05-20' });
  assert.equal(conta.situacao, 'Em aberto');
  ev = await ok('GET', `/eventos/${ev.id}`);
  assert.equal(ev.total_custos, 1500);
  assert.equal(ev.lucro_previsto, 10000 - 1500 - 2000);

  assert.equal((await chamar('POST', `/contas-pagar/${conta.id}/pagar`, { pago_em: '2027-05-20' })).status, 400);
  await ok('POST', `/contas-pagar/${conta.id}/pagar`, { pago_em: '2027-05-20', forma_pagamento: 'Dinheiro' });
  cx = await caixa(`&conta_id=${dinheiro.id}`);
  assert.equal(cx.saidas, 1500);
  assert.equal(cx.saldo_final, 500 + 5000 - 1500);
  assert.equal((await chamar('DELETE', `/contas-pagar/${conta.id}`)).status, 409);

  // Editar valor de conta paga atualiza o caixa
  await ok('PUT', `/contas-pagar/${conta.id}`, { valor: 1600 });
  assert.equal((await caixa(`&conta_id=${dinheiro.id}`)).saidas, 1600);
  await ok('POST', `/contas-pagar/${conta.id}/desfazer`);
  assert.equal((await caixa(`&conta_id=${dinheiro.id}`)).saidas, 0);
});

test('conta mensal cria a do mês seguinte ao ser paga', async () => {
  const luz = await ok('POST', '/contas-pagar', { descricao: 'Energia', categoria: 'Energia/Água', valor: 300, vencimento: '2027-01-31', recorrente: 1 });
  const r = await ok('POST', `/contas-pagar/${luz.id}/pagar`, { pago_em: '2027-01-30', forma_pagamento: 'Boleto' });
  assert.ok(r.proxima_id);
  const todas = await ok('GET', '/contas-pagar');
  const prox = todas.find((c) => c.id === r.proxima_id);
  assert.equal(prox.vencimento, '2027-02-28');
  assert.equal(prox.recorrente, 1);
  // pagar de novo após desfazer não duplica a próxima
  await ok('POST', `/contas-pagar/${luz.id}/desfazer`);
  const r2 = await ok('POST', `/contas-pagar/${luz.id}/pagar`, { pago_em: '2027-01-30', forma_pagamento: 'Boleto' });
  assert.equal(r2.proxima_id, null);
});

test('lançamento avulso e transferência entre contas', async () => {
  const [dinheiro, banco] = await ok('GET', '/contas-caixa');
  const antes = await caixa();
  await ok('POST', '/caixa/lancamento', { tipo: 'Entrada', data: '2027-07-01', conta_id: dinheiro.id, valor: 200, categoria: 'Venda de bebidas', descricao: 'Bebidas extras' });
  await ok('POST', '/caixa/transferencia', { data: '2027-07-02', de_conta_id: dinheiro.id, para_conta_id: banco.id, valor: 1000 });
  const cx = await caixa();
  assert.equal(cx.saldo_final, antes.saldo_final + 200); // transferência não muda o total
  const t = cx.movimentos.filter((m) => m.origem === 'transferencia');
  assert.equal(t.length, 2);
  assert.ok(!cx.por_categoria.some((c) => c.categoria === 'Transferência'));
  await ok('DELETE', `/caixa/${t[0].id}`);
  assert.equal((await caixa()).movimentos.filter((m) => m.origem === 'transferencia').length, 0);
  assert.equal((await chamar('POST', '/caixa/transferencia', { data: '2027-07-02', de_conta_id: banco.id, para_conta_id: banco.id, valor: 10 })).status, 400);
  assert.equal((await chamar('DELETE', `/contas-caixa/${dinheiro.id}`)).status, 409);
});

test('painel mostra saldo e contas a pagar', async () => {
  const p = await ok('GET', '/painel');
  assert.ok(Array.isArray(p.contas_caixa));
  assert.equal(typeof p.saldo_total, 'number');
  assert.ok('total_pagar_atrasado' in p);
});
