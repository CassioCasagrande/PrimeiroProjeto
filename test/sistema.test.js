const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { abrir } = require('../src/db');
const { criarApp } = require('../src/server');
const { resumoEvento, gerarParcelas } = require('../src/regras');

// ---------- Regras ----------
test('valor total = locação + pessoas × alimentação + itens − desconto', () => {
  const ev = { pessoas: 100, valor_locacao: 5000, tem_alimentacao: 1, valor_alimentacao_pp: 80, desconto: 500, perc_comissao: 20, vendedor_id: 1 };
  const r = resumoEvento(ev, [{ quantidade: 100, valor_unitario: 2 }], []);
  assert.equal(r.valor_alimentacao, 8000);
  assert.equal(r.valor_itens, 200);
  assert.equal(r.valor_total, 12700);
  assert.equal(r.comissao.valor, 2540);
});

test('sem alimentação não cobra alimentação', () => {
  const r = resumoEvento({ pessoas: 100, valor_locacao: 1000, tem_alimentacao: 0, valor_alimentacao_pp: 80, desconto: 0 });
  assert.equal(r.valor_total, 1000);
  assert.equal(r.comissao, null);
});

test('status do pagamento: A pagar → Pagando → Pago; comissão liberada no 1º pagamento', () => {
  const ev = { pessoas: 0, valor_locacao: 1000, tem_alimentacao: 0, valor_alimentacao_pp: 0, desconto: 0, perc_comissao: 20, vendedor_id: 1 };
  const p = [{ numero: 1, valor: 400 }, { numero: 2, valor: 600 }];
  let r = resumoEvento(ev, [], p);
  assert.equal(r.status_pagamento, 'A pagar');
  assert.equal(r.comissao.situacao, 'Pendente');
  r = resumoEvento(ev, [], [{ ...p[0], pago_em: '2026-01-01' }, p[1]]);
  assert.equal(r.status_pagamento, 'Pagando');
  assert.equal(r.comissao.situacao, 'Liberada');
  r = resumoEvento({ ...ev, comissao_paga_em: '2026-01-02' }, [], p.map((x) => ({ ...x, pago_em: '2026-01-01' })));
  assert.equal(r.status_pagamento, 'Pago');
  assert.equal(r.comissao.situacao, 'Paga');
});

test('avisa quando o sinal é menor que a comissão', () => {
  const ev = { pessoas: 0, valor_locacao: 1000, tem_alimentacao: 0, valor_alimentacao_pp: 0, desconto: 0, perc_comissao: 20, vendedor_id: 1 };
  assert.ok(resumoEvento(ev, [], [{ numero: 1, valor: 100 }]).comissao.aviso);
  assert.equal(resumoEvento(ev, [], [{ numero: 1, valor: 200 }]).comissao.aviso, null);
});

test('gerar parcelas soma o total e ajusta fim de mês', () => {
  const ps = gerarParcelas(1000, 3, '2026-01-31');
  assert.equal(ps.reduce((s, p) => s + p.valor, 0), 1000);
  assert.deepEqual(ps.map((p) => p.vencimento), ['2026-01-31', '2026-02-28', '2026-03-31']);
  assert.equal(ps[0].valor, 333.34);
});

// ---------- API ----------
let srv, base, cookie;
const chamar = async (metodo, url, corpo) => {
  const r = await fetch(base + url, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, corpo: await r.json(), headers: r.headers };
};

before(async () => {
  const log = console.log; console.log = () => {};
  const db = abrir(':memory:');
  console.log = log;
  srv = criarApp(db).listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}/api`;
});
after(() => srv.close());

test('API: fluxo completo de um evento', async () => {
  assert.equal((await chamar('GET', '/eventos')).status, 401);
  assert.equal((await chamar('POST', '/login', { email: 'admin', senha: 'errada' })).status, 401);
  const login = await chamar('POST', '/login', { email: 'admin', senha: 'admin' });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];

  const cli = (await chamar('POST', '/clientes', { nome: 'Igreja Esperança', tipo: 'Igreja' })).corpo;
  const vend = (await chamar('POST', '/vendedores', { nome: 'Carla' })).corpo;
  assert.equal(vend.perc_comissao, 20);
  const itens = (await chamar('GET', '/itens')).corpo;
  const cadeira = itens.find((i) => i.nome === 'Cadeira');
  await chamar('PUT', `/itens/${cadeira.id}`, { nome: 'Cadeira', qtd_estoque: 150, valor_unitario: 0 });

  let ev = (await chamar('POST', '/eventos', {
    nome: 'Retiro Jovens', tipo: 'Retiro de igreja', cliente_id: cli.id, vendedor_id: String(vend.id),
    inicio: '2027-03-10', fim: '2027-03-12', pessoas: 80, valor_locacao: 6000,
    tem_alimentacao: 1, valor_alimentacao_pp: 150, status_evento: 'Confirmado',
  })).corpo;
  assert.equal(ev.valor_total, 18000);
  assert.equal(ev.comissao.valor, 3600);
  assert.equal(ev.status_pagamento, 'A pagar');

  // Estoque por data
  ev = (await chamar('POST', `/eventos/${ev.id}/itens`, { item_id: cadeira.id, quantidade: 100 })).corpo;
  // Itens à parte: valor combinado por evento e editável
  const banco = itens.find((i) => i.nome === 'Banco de cerimônia');
  await chamar('PUT', `/itens/${banco.id}`, { nome: 'Banco de cerimônia', qtd_estoque: 20 });
  ev = (await chamar('POST', `/eventos/${ev.id}/itens`, { item_id: banco.id, quantidade: 10, valor_unitario: '15' })).corpo;
  assert.equal(ev.valor_itens, 150);
  const ieBanco = ev.itens.find((i) => i.item_id === banco.id);
  assert.equal((await chamar('PUT', `/itens-evento/${ieBanco.id}`, { quantidade: 21 })).status, 409);
  ev = (await chamar('PUT', `/itens-evento/${ieBanco.id}`, { quantidade: 12, valor_unitario: 12.5 })).corpo;
  assert.equal(ev.valor_itens, 150);
  assert.equal(ev.valor_total, 18150);
  ev = (await chamar('DELETE', `/itens-evento/${ieBanco.id}`)).corpo;

  const outro = (await chamar('POST', '/eventos', { nome: 'Aniversário', cliente_id: cli.id, inicio: '2027-03-11' })).corpo;
  assert.equal(outro.conflitos.length, 1);
  const semEstoque = await chamar('POST', `/eventos/${outro.id}/itens`, { item_id: cadeira.id, quantidade: 60 });
  assert.equal(semEstoque.status, 409);
  assert.equal((await chamar('POST', `/eventos/${outro.id}/itens`, { item_id: cadeira.id, quantidade: 50 })).status, 201);

  // Comissão não pode ser paga antes do 1º pagamento
  assert.equal((await chamar('PUT', `/eventos/${ev.id}/comissao`, { pago_em: '2027-01-01' })).status, 409);

  ev = (await chamar('POST', `/eventos/${ev.id}/gerar-parcelas`, { quantidade: 3, primeiro_vencimento: '2027-01-10' })).corpo;
  assert.equal(ev.parcelas.length, 3);
  assert.equal(ev.comissao.aviso, null);
  assert.equal((await chamar('PUT', `/parcelas/${ev.parcelas[0].id}`, { pago_em: '2027-01-10' })).status, 400); // sem forma
  ev = (await chamar('PUT', `/parcelas/${ev.parcelas[0].id}`, { pago_em: '2027-01-10', forma_pagamento: 'Pix' })).corpo;
  assert.equal(ev.status_pagamento, 'Pagando');
  assert.equal(ev.comissao.situacao, 'Liberada');

  const painel = (await chamar('GET', '/painel')).corpo;
  assert.equal(painel.total_comissoes, 3600);

  ev = (await chamar('PUT', `/eventos/${ev.id}/comissao`, { pago_em: '2027-01-11' })).corpo;
  assert.equal(ev.comissao.situacao, 'Paga');
  for (const p of ev.parcelas.slice(1)) {
    ev = (await chamar('PUT', `/parcelas/${p.id}`, { pago_em: '2027-02-10', forma_pagamento: 'Dinheiro' })).corpo;
  }
  assert.equal(ev.status_pagamento, 'Pago');
  assert.equal((await chamar('DELETE', `/eventos/${ev.id}`)).status, 409);
});

test('API: usuário comum não gerencia usuários', async () => {
  assert.equal((await chamar('POST', '/usuarios', { nome: 'Ana', email: 'ana', senha: '123456' })).status, 201);
  const salvo = cookie;
  const l = await chamar('POST', '/login', { email: 'ana', senha: '123456' });
  cookie = l.headers.get('set-cookie').split(';')[0];
  assert.equal((await chamar('GET', '/usuarios')).status, 403);
  assert.equal((await chamar('GET', '/eventos')).status, 200);
  cookie = salvo;
});
