const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { abrir } = require('../src/db');
const { criarApp } = require('../src/server');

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

test('escala gera diárias em contas a pagar e entra no custo do evento', async () => {
  const cozinheira = await ok('POST', '/funcionarios', { nome: 'Dona Rosa', funcao: 'Cozinheira', vinculo: 'Diarista', valor_diaria: 180 });
  const garcom = await ok('POST', '/funcionarios', { nome: 'Pedro', funcao: 'Garçom', vinculo: 'Diarista', valor_diaria: 120 });
  const caseiro = await ok('POST', '/funcionarios', { nome: 'Seu Zé', funcao: 'Caseiro', vinculo: 'Fixo', salario: 2200, dia_pagamento: 5, salario_ignorado: 1 });
  assert.equal(caseiro.valor_diaria, 0);

  const cli = await ok('POST', '/clientes', { nome: 'Igreja' });
  let ev = await ok('POST', '/eventos', { nome: 'Retiro', cliente_id: cli.id, inicio: '2027-02-05', fim: '2027-02-07', valor_locacao: 9000 });

  // Retiro de 3 dias: cozinheira todos os dias, garçom um dia com valor combinado diferente, caseiro sem diária
  await ok('POST', `/eventos/${ev.id}/escala`, { funcionario_id: cozinheira.id, datas: ['2027-02-05', '2027-02-06', '2027-02-07'] });
  await ok('POST', `/eventos/${ev.id}/escala`, { funcionario_id: garcom.id, data: '2027-02-06', valor: 150 });
  await ok('POST', `/eventos/${ev.id}/escala`, { funcionario_id: caseiro.id, data: '2027-02-06' });
  assert.equal((await chamar('POST', `/eventos/${ev.id}/escala`, { funcionario_id: garcom.id, data: '2027-02-06' })).status, 409);

  ev = await ok('GET', `/eventos/${ev.id}`);
  assert.equal(ev.escala.length, 5);
  assert.equal(ev.total_custos, 180 * 3 + 150); // caseiro fixo não gera diária
  assert.equal(ev.lucro_previsto, 9000 - 690);
  const contas = (await ok('GET', '/contas-pagar')).filter((c) => c.origem === 'escala');
  assert.equal(contas.length, 4);
  assert.ok(contas.every((c) => c.categoria === 'Pessoal' && c.evento_id === ev.id));

  // Conta da escala não pode ser alterada/excluída por Contas a pagar
  assert.equal((await chamar('PUT', `/contas-pagar/${contas[0].id}`, { valor: 1 })).status, 409);
  assert.equal((await chamar('DELETE', `/contas-pagar/${contas[0].id}`)).status, 409);

  // Falta: a diária some; mudar valor atualiza a conta
  const linhaGarcom = ev.escala.find((s) => s.funcionario_id === garcom.id);
  await ok('PUT', `/escalas/${linhaGarcom.id}`, { presente: 0 });
  ev = await ok('GET', `/eventos/${ev.id}`);
  assert.equal(ev.total_custos, 540);
  await ok('PUT', `/escalas/${linhaGarcom.id}`, { presente: 1, valor: 130 });
  ev = await ok('GET', `/eventos/${ev.id}`);
  assert.equal(ev.total_custos, 670);

  // Pagar todas as diárias da cozinheira de uma vez
  let f = await ok('GET', `/funcionarios/${cozinheira.id}`);
  assert.equal(f.total_a_pagar, 540);
  f = await ok('POST', `/funcionarios/${cozinheira.id}/pagar`, { ids: f.contas.map((c) => c.id), pago_em: '2027-02-08', forma_pagamento: 'Pix' });
  assert.equal(f.total_a_pagar, 0);
  assert.equal(f.total_pago, 540);
  const cx = await ok('GET', '/caixa?de=2027-02-01&ate=2027-02-28');
  assert.equal(cx.saidas, 540);

  // Não pode pagar conta de outro funcionário por aqui
  const contaGarcom = (await ok('GET', `/funcionarios/${garcom.id}`)).contas[0];
  assert.equal((await chamar('POST', `/funcionarios/${cozinheira.id}/pagar`, { ids: [contaGarcom.id], pago_em: '2027-02-08', forma_pagamento: 'Pix' })).status, 400);

  // Diária paga: não pode remover nem mudar valor; evento não pode ser excluído
  const linhaRosa = ev.escala.find((s) => s.funcionario_id === cozinheira.id);
  assert.equal((await chamar('DELETE', `/escalas/${linhaRosa.id}`)).status, 409);
  assert.equal((await chamar('PUT', `/escalas/${linhaRosa.id}`, { valor: 999 })).status, 409);
  assert.equal((await chamar('DELETE', `/eventos/${ev.id}`)).status, 409);
  assert.equal((await chamar('DELETE', `/funcionarios/${cozinheira.id}`)).status, 409);

  // Remover linha não paga apaga a diária
  await ok('DELETE', `/escalas/${linhaGarcom.id}`);
  assert.equal((await ok('GET', `/funcionarios/${garcom.id}`)).contas.length, 0);
});

test('mesmo funcionário em dois eventos no mesmo dia gera aviso', async () => {
  const f = await ok('POST', '/funcionarios', { nome: 'Ana', funcao: 'Limpeza', valor_diaria: 100 });
  const cli = await ok('POST', '/clientes', { nome: 'C' });
  const a = await ok('POST', '/eventos', { nome: 'A', cliente_id: cli.id, inicio: '2027-08-01' });
  const b = await ok('POST', '/eventos', { nome: 'B', cliente_id: cli.id, inicio: '2027-08-01' });
  await ok('POST', `/eventos/${a.id}/escala`, { funcionario_id: f.id, data: '2027-08-01' });
  await ok('POST', `/eventos/${b.id}/escala`, { funcionario_id: f.id, data: '2027-08-01' });
  const ev = await ok('GET', `/eventos/${b.id}`);
  assert.equal(ev.escala[0].outro_evento, 'A');
  // Excluir evento sem diárias pagas remove as diárias
  await ok('DELETE', `/eventos/${a.id}`);
  const contas = await ok('GET', `/funcionarios/${f.id}`);
  assert.equal(contas.contas.length, 1);
});

test('gerar salários do mês para os fixos, sem duplicar', async () => {
  const r = await ok('POST', '/salarios/gerar', { competencia: '2027-01' });
  assert.equal(r.criadas, 1);
  const r2 = await ok('POST', '/salarios/gerar', { competencia: '2027-01' });
  assert.equal(r2.criadas, 0);
  assert.equal(r2.ja_existiam, 1);
  const sal = (await ok('GET', '/contas-pagar')).find((c) => c.origem === 'salario');
  assert.equal(sal.vencimento, '2027-02-05');
  assert.equal(sal.valor, 2200);
  assert.equal(sal.descricao, 'Salário 01/2027');
  assert.equal(sal.funcionario_nome, 'Seu Zé');
  assert.equal((await chamar('POST', '/salarios/gerar', { competencia: 'jan' })).status, 400);
});
