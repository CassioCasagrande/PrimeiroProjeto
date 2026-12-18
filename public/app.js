'use strict';

// ---------- Utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (s) => (s ? s.split('-').reverse().join('/') : '');
const periodo = (a, b) => (a === b || !b ? data(a) : `${data(a)} a ${data(b)}`);
const hojeISO = () => new Date().toLocaleDateString('sv-SE');

const TIPOS_EVENTO = ['Casamento', 'Aniversário', 'Retiro de igreja', 'Corporativo', 'Formatura', 'Outro'];
const STATUS_EVENTO = ['Orçamento', 'Confirmado', 'Realizado', 'Cancelado'];
const TIPOS_CLIENTE = ['Pessoa física', 'Igreja', 'Empresa', 'Outro'];
const CATEGORIAS_PAGAR = ['Alimentação', 'Bebidas', 'Pessoal', 'Comissão', 'Manutenção', 'Limpeza',
  'Energia/Água', 'Internet/Telefone', 'Impostos', 'Decoração', 'Outros'];
const FUNCOES = ['Cozinheira', 'Auxiliar de cozinha', 'Garçom', 'Copeira', 'Limpeza', 'Segurança',
  'Caseiro', 'Recepção', 'Monitor', 'Manutenção', 'Outro'];
const CATEGORIAS_ENTRADA = ['Venda de bebidas', 'Taxa extra', 'Aporte', 'Outras receitas'];
const FORMAS = ['Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Transferência', 'Boleto', 'Cheque'];

const COR = {
  'A pagar': 'b-vermelho', Pagando: 'b-amarelo', Pago: 'b-verde',
  Orçamento: 'b-cinza', Confirmado: 'b-verde', Realizado: 'b-cinza', Cancelado: 'b-vermelho',
  'Em aberto': 'b-cinza', Atrasado: 'b-vermelho',
  Pendente: 'b-cinza', Liberada: 'b-amarelo', Paga: 'b-verde', Atrasada: 'b-vermelho',
  Fixo: 'b-verde', Diarista: 'b-amarelo', Presente: 'b-verde', Faltou: 'b-vermelho',
  Entrada: 'b-verde', 'Saída': 'b-vermelho', automático: 'b-cinza',
};
const badge = (t) => `<span class="badge ${COR[t] || 'b-cinza'}">${esc(t)}</span>`;

let usuario = null;
let geracao = 0; // aumenta a cada tela desenhada; telas antigas não sobrescrevem a atual

async function api(metodo, url, corpo) {
  const r = await fetch('/api' + url, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/login') { mostrarLogin(); throw new Error(j.erro || 'Faça login.'); }
  if (!r.ok) throw new Error(j.erro || 'Erro ao comunicar com o servidor.');
  return j;
}

let avisoTimer;
function avisar(msg, erro = false) {
  const el = $('#aviso');
  el.textContent = msg;
  el.className = 'aviso' + (erro ? ' erro-aviso' : '');
  el.hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { el.hidden = true; }, erro ? 6000 : 3000);
}

const lerForm = (form) => {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    o[el.name] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value;
  }
  return o;
};

const opcoes = (lista, sel, vazio) =>
  (vazio !== undefined ? `<option value="">${esc(vazio)}</option>` : '') +
  lista.map((o) => {
    const [v, t] = typeof o === 'object' ? [o.id, o.nome] : [o, o];
    return `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(t)}</option>`;
  }).join('');

// Executa uma ação tratando erros com aviso
const tentar = (fn) => async (...a) => { try { await fn(...a); } catch (e) { avisar(e.message, true); } };

// ---------- Login ----------
function mostrarLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
}

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-erro').textContent = '';
  try {
    usuario = await api('POST', '/login', lerForm(e.target));
    iniciar();
  } catch (err) { $('#login-erro').textContent = err.message; }
});

$('#sair').addEventListener('click', async (e) => {
  e.preventDefault();
  await api('POST', '/logout').catch(() => {});
  usuario = null;
  mostrarLogin();
});

$('#menu-btn').addEventListener('click', () => $('#lateral').classList.toggle('aberta'));

function iniciar() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#usuario-nome').textContent = usuario.nome;
  document.querySelector('[data-admin]').hidden = usuario.perfil !== 'admin';
  rotear();
}

// ---------- Rotas ----------
const ROTAS = [
  [/^#\/painel$/, telaPainel],
  [/^#\/eventos$/, telaEventos],
  [/^#\/eventos\/novo$/, () => telaEvento(null)],
  [/^#\/eventos\/(\d+)$/, (m) => telaEvento(m[1])],
  [/^#\/clientes$/, () => telaCadastro(CAD.clientes)],
  [/^#\/vendedores$/, () => telaCadastro(CAD.vendedores)],
  [/^#\/funcionarios$/, telaFuncionarios],
  [/^#\/funcionarios\/(novo|\d+)$/, (m) => telaFuncionario(m[1])],
  [/^#\/itens$/, () => telaCadastro(CAD.itens)],
  [/^#\/usuarios$/, () => telaCadastro(CAD.usuarios)],
  [/^#\/contas-caixa$/, () => telaCadastro(CAD.contasCaixa)],
  [/^#\/caixa$/, () => telaCaixa()],
  [/^#\/contas-pagar$/, () => telaContasPagar(null)],
  [/^#\/contas-pagar\/novo(?:\?evento=(\d+))?$/, (m) => telaContasPagar('novo', m[1])],
  [/^#\/contas-pagar\/(\d+)$/, (m) => telaContasPagar(m[1])],
  [/^#\/senha$/, telaSenha],
];

async function rotear() {
  if (!usuario) return;
  const h = location.hash || '#/painel';
  $('#lateral').classList.remove('aberta');
  eventoAberto = null;
  for (const a of document.querySelectorAll('.lateral a')) {
    const href = a.getAttribute('href');
    a.classList.toggle('ativo', href !== '#' && (h === href || h.startsWith(href + '/')));
  }
  for (const [re, fn] of ROTAS) {
    const m = h.match(re);
    if (m) {
      try { await fn(m); } catch (e) { $('#conteudo').innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
      return;
    }
  }
  location.hash = '#/painel';
}
window.addEventListener('hashchange', rotear);

// ---------- Painel ----------
async function telaPainel() {
  const minha = ++geracao;
  const p = await api('GET', '/painel');
  const st = p.eventos_por_status_pagamento;
  const tabParcelas = (lista) => lista.length ? `<div class="tabela-wrap"><table>
    <tr><th>Vencimento</th><th>Evento</th><th>Cliente</th><th class="num">Valor</th></tr>
    ${lista.map((x) => `<tr class="clicavel" data-ir="#/eventos/${x.evento_id}">
      <td>${data(x.vencimento)}</td><td>${esc(x.evento_nome)}</td><td>${esc(x.cliente_nome)}</td><td class="num">${brl(x.valor)}</td></tr>`).join('')}
    </table></div>` : '<p class="vazio">Nada por aqui.</p>';

  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>Painel</h1><a class="btn primario" href="#/eventos/novo">+ Novo evento</a></div>
    <div class="kpis">
      <div class="kpi"><div class="rotulo">Saldo em caixa (todas as contas)</div><div class="valor ${p.saldo_total < 0 ? 'alerta' : ''}">${brl(p.saldo_total)}</div></div>
      <div class="kpi"><div class="rotulo">Contas a pagar atrasadas</div><div class="valor ${p.total_pagar_atrasado ? 'alerta' : ''}">${brl(p.total_pagar_atrasado)}</div></div>
      <div class="kpi"><div class="rotulo">Contas a pagar em 7 dias</div><div class="valor">${brl(p.total_pagar_semana)}</div></div>
      <div class="kpi"><div class="rotulo">Parcelas atrasadas</div><div class="valor ${p.total_atrasado ? 'alerta' : ''}">${brl(p.total_atrasado)}</div></div>
      <div class="kpi"><div class="rotulo">A receber em 30 dias</div><div class="valor">${brl(p.total_proximos_30)}</div></div>
      <div class="kpi"><div class="rotulo">Comissões a pagar</div><div class="valor">${brl(p.total_comissoes)}</div></div>
      <div class="kpi"><div class="rotulo">Eventos: a pagar · pagando · pagos</div><div class="valor">${st['A pagar']} · ${st.Pagando} · ${st.Pago}</div></div>
    </div>
    <section class="card"><h2>Próximos eventos</h2>
      ${p.proximos_eventos.length ? `<div class="tabela-wrap"><table>
        <tr><th>Data</th><th>Evento</th><th>Tipo</th><th>Cliente</th><th class="num">Pessoas</th><th>Status</th><th>Pagamento</th></tr>
        ${p.proximos_eventos.map((e) => `<tr class="clicavel" data-ir="#/eventos/${e.id}">
          <td>${periodo(e.inicio, e.fim)}</td><td>${esc(e.nome)}</td><td>${esc(e.tipo)}</td><td>${esc(e.cliente_nome)}</td>
          <td class="num">${e.pessoas}</td><td>${badge(e.status_evento)}</td><td>${badge(e.status_pagamento)}</td></tr>`).join('')}
      </table></div>` : '<p class="vazio">Nenhum evento agendado.</p>'}
    </section>
    <section class="card"><h2>Parcelas atrasadas</h2>${tabParcelas(p.parcelas_atrasadas)}</section>
    <section class="card"><h2>A receber nos próximos 30 dias</h2>${tabParcelas(p.parcelas_proximas)}</section>
    <section class="card"><h2>Contas a pagar — atrasadas e próximos 7 dias</h2>
      ${[...p.contas_pagar_atrasadas, ...p.contas_pagar_semana].length ? `<div class="tabela-wrap"><table>
        <tr><th>Vencimento</th><th>Descrição</th><th>Categoria</th><th class="num">Valor</th><th>Situação</th></tr>
        ${[...p.contas_pagar_atrasadas, ...p.contas_pagar_semana].map((c) => `<tr class="clicavel" data-ir="#/contas-pagar/${c.id}">
          <td>${data(c.vencimento)}</td><td>${esc(c.descricao)}</td><td>${esc(c.categoria)}</td><td class="num">${brl(c.valor)}</td><td>${badge(c.situacao)}</td></tr>`).join('')}
      </table></div>` : '<p class="vazio">Nenhuma conta vencendo.</p>'}
    </section>
    <section class="card"><h2>Comissões liberadas (a pagar ao vendedor)</h2>
      ${p.comissoes_a_pagar.length ? `<table><tr><th>Evento</th><th>Vendedor</th><th class="num">Valor</th></tr>
        ${p.comissoes_a_pagar.map((c) => `<tr class="clicavel" data-ir="#/eventos/${c.evento_id}">
          <td>${esc(c.evento_nome)}</td><td>${esc(c.vendedor_nome)}</td><td class="num">${brl(c.valor)}</td></tr>`).join('')}</table>`
    : '<p class="vazio">Nenhuma comissão a pagar.</p>'}
    </section>`;
}

document.addEventListener('click', (e) => {
  const tr = e.target.closest('[data-ir]');
  if (tr && !e.target.closest('button, a, input, select')) location.hash = tr.dataset.ir;
});

// ---------- Lista de eventos ----------
let filtrosEventos = { busca: '', tipo: '', pagamento: '', status: '', periodo: 'futuros' };

async function telaEventos() {
  const minha = ++geracao;
  const eventos = await api('GET', '/eventos');
  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>Eventos</h1><a class="btn primario" href="#/eventos/novo">+ Novo evento</a></div>
    <div class="card">
      <div class="filtros">
        <input id="f-busca" placeholder="Buscar evento ou cliente" value="${esc(filtrosEventos.busca)}">
        <select id="f-periodo">${opcoes([{ id: 'futuros', nome: 'Próximos e em andamento' }, { id: 'passados', nome: 'Já realizados' }, { id: '', nome: 'Todas as datas' }], filtrosEventos.periodo)}</select>
        <select id="f-tipo">${opcoes(TIPOS_EVENTO, filtrosEventos.tipo, 'Todos os tipos')}</select>
        <select id="f-pagamento">${opcoes(['A pagar', 'Pagando', 'Pago'], filtrosEventos.pagamento, 'Qualquer pagamento')}</select>
        <select id="f-status">${opcoes(STATUS_EVENTO, filtrosEventos.status, 'Qualquer status')}</select>
      </div>
      <div id="lista-eventos"></div>
    </div>`;

  const desenhar = () => {
    const f = filtrosEventos;
    const h = hojeISO();
    const b = f.busca.toLowerCase();
    let lista = eventos.filter((e) =>
      (!b || e.nome.toLowerCase().includes(b) || e.cliente_nome.toLowerCase().includes(b)) &&
      (!f.tipo || e.tipo === f.tipo) &&
      (!f.pagamento || e.status_pagamento === f.pagamento) &&
      (!f.status || e.status_evento === f.status) &&
      (f.periodo !== 'futuros' || e.fim >= h) &&
      (f.periodo !== 'passados' || e.fim < h));
    if (f.periodo === 'passados') lista = lista.reverse();
    const tot = (k) => lista.reduce((s, e) => s + e[k], 0);
    $('#lista-eventos').innerHTML = lista.length ? `<div class="tabela-wrap"><table>
      <tr><th>Data</th><th>Evento</th><th>Cliente</th><th class="num">Pessoas</th><th class="num">Total</th><th class="num">Recebido</th><th>Status</th><th>Pagamento</th></tr>
      ${lista.map((e) => `<tr class="clicavel" data-ir="#/eventos/${e.id}">
        <td>${periodo(e.inicio, e.fim)}</td><td>${esc(e.nome)}<br><small style="color:var(--suave)">${esc(e.tipo)}</small></td>
        <td>${esc(e.cliente_nome)}</td><td class="num">${e.pessoas}</td>
        <td class="num">${brl(e.valor_total)}</td><td class="num">${brl(e.valor_pago)}</td>
        <td>${badge(e.status_evento)}</td><td>${badge(e.status_pagamento)}</td></tr>`).join('')}
      <tr><th colspan="4">${lista.length} evento(s)</th><th class="num">${brl(tot('valor_total'))}</th><th class="num">${brl(tot('valor_pago'))}</th><th colspan="2"></th></tr>
      </table></div>` : '<p class="vazio">Nenhum evento encontrado.</p>';
  };
  const ligar = (id, campo, ev = 'change') => $(id).addEventListener(ev, (e) => { filtrosEventos[campo] = e.target.value; desenhar(); });
  ligar('#f-busca', 'busca', 'input');
  ligar('#f-periodo', 'periodo');
  ligar('#f-tipo', 'tipo');
  ligar('#f-pagamento', 'pagamento');
  ligar('#f-status', 'status');
  desenhar();
}

// ---------- Evento (cadastro + detalhe) ----------
async function telaEvento(id) {
  const minha = ++geracao;
  const [clientes, vendedores, itensCat, funcionarios, ev] = await Promise.all([
    api('GET', '/clientes'), api('GET', '/vendedores'), api('GET', '/itens'), api('GET', '/funcionarios'),
    id ? api('GET', '/eventos/' + id) : Promise.resolve(null),
  ]);
  const e = ev || { tipo: 'Casamento', status_evento: 'Orçamento', pessoas: 0, valor_locacao: 0, tem_alimentacao: 1, valor_alimentacao_pp: 0, desconto: 0 };
  const vendAtivos = vendedores.filter((v) => v.ativo || v.id === e.vendedor_id);

  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>${id ? esc(e.nome) : 'Novo evento'}</h1>
      <div class="acoes">${id ? `${badge(e.status_evento)} ${badge(e.status_pagamento)}` : ''}<a class="btn" href="#/eventos">Voltar</a></div></div>
    ${ev && ev.conflitos.length ? `<div class="alerta-box">⚠ Outro(s) evento(s) nessas datas: ${ev.conflitos.map((c) => `<a href="#/eventos/${c.id}">${esc(c.nome)}</a> (${periodo(c.inicio, c.fim)})`).join(', ')}</div>` : ''}
    ${!clientes.length ? '<div class="alerta-box">Cadastre um cliente antes: <a href="#/clientes">Clientes</a></div>' : ''}

    <section class="card"><h2>Dados do evento</h2>
      <form id="form-evento" class="grade">
        <label class="largo">Nome do evento <input name="nome" required value="${esc(e.nome)}" placeholder="Ex.: Casamento Ana e João"></label>
        <label>Tipo <select name="tipo">${opcoes(TIPOS_EVENTO, e.tipo)}</select></label>
        <label>Cliente (quem contrata) <select name="cliente_id" required>${opcoes(clientes, e.cliente_id, 'Selecione...')}</select></label>
        <label>Vendedor <select name="vendedor_id">${opcoes(vendAtivos, e.vendedor_id, 'Sem vendedor')}</select></label>
        <label>Status <select name="status_evento">${opcoes(STATUS_EVENTO, e.status_evento)}</select></label>
        <label>Data de início <input type="date" name="inicio" required value="${esc(e.inicio)}"></label>
        <label>Data de término <input type="date" name="fim" value="${esc(e.fim)}"></label>
        <label>Horário <input name="horario" value="${esc(e.horario)}" placeholder="Ex.: 19h às 2h"></label>
        <label>Nº de pessoas <input type="number" min="0" name="pessoas" value="${esc(e.pessoas)}"></label>
        <label>Valor da locação (R$) <input type="number" min="0" step="0.01" name="valor_locacao" value="${esc(e.valor_locacao)}"></label>
        <label>Desconto (R$) <input type="number" min="0" step="0.01" name="desconto" value="${esc(e.desconto)}"></label>
        ${id && e.vendedor_id ? `<label>Comissão (%) <input type="number" min="0" max="100" step="0.01" name="perc_comissao" value="${esc(e.perc_comissao)}"></label>` : ''}
        <label class="check largo"><input type="checkbox" name="tem_alimentacao" ${e.tem_alimentacao ? 'checked' : ''}> Tem alimentação</label>
        <label class="alim">Alimentação por pessoa — pacote completo (R$) <input type="number" min="0" step="0.01" name="valor_alimentacao_pp" value="${esc(e.valor_alimentacao_pp)}"></label>
        <label class="alim">Total da alimentação <input id="alim-total" disabled></label>
        <label class="largo alim">Cardápio <textarea name="cardapio" placeholder="Entrada, prato principal, sobremesa, bebidas... (para retiros, descreva por dia/refeição)">${esc(e.cardapio)}</textarea></label>
        <label class="largo">Observações <textarea name="obs">${esc(e.obs)}</textarea></label>
        <div class="acoes largo">
          <button class="btn primario" type="submit">${id ? 'Salvar alterações' : 'Criar evento'}</button>
          ${id ? '<button class="btn perigo" type="button" id="excluir-evento">Excluir evento</button>' : ''}
        </div>
      </form>
    </section>
    ${id ? secoesEvento(e, itensCat, funcionarios) : ''}`;

  const form = $('#form-evento');
  const atualizarAlim = () => {
    const tem = form.tem_alimentacao.checked;
    for (const el of form.querySelectorAll('.alim')) el.hidden = !tem;
    $('#alim-total').value = brl((Number(form.pessoas.value) || 0) * (Number(form.valor_alimentacao_pp.value) || 0));
  };
  form.addEventListener('input', atualizarAlim);
  atualizarAlim();

  form.addEventListener('submit', tentar(async (evt) => {
    evt.preventDefault();
    const dados = lerForm(form);
    if (!dados.fim) dados.fim = dados.inicio;
    const r = id ? await api('PUT', '/eventos/' + id, dados) : await api('POST', '/eventos', dados);
    avisar('Evento salvo.');
    if (id) telaEvento(id); else location.hash = '#/eventos/' + r.id;
  }));

  eventoAberto = null;
  if (!id) return;

  $('#excluir-evento').addEventListener('click', tentar(async () => {
    if (!confirm('Excluir este evento?')) return;
    await api('DELETE', '/eventos/' + id);
    avisar('Evento excluído.');
    location.hash = '#/eventos';
  }));

  const recarregar = () => telaEvento(id);

  const formEscala = $('#form-escala');
  if (formEscala) {
    formEscala.funcionario_id.addEventListener('change', () => {
      const f = funcionarios.find((x) => String(x.id) === formEscala.funcionario_id.value);
      if (!f) return;
      formEscala.funcao.value = f.funcao;
      formEscala.valor.value = f.valor_diaria || (f.vinculo === 'Fixo' ? 0 : '');
    });
    formEscala.addEventListener('submit', tentar(async (evt) => {
      evt.preventDefault();
      const datas = [...formEscala.querySelectorAll('[name=dia]:checked')].map((c) => c.value);
      if (!datas.length) throw new Error('Marque pelo menos um dia.');
      await api('POST', `/eventos/${id}/escala`, {
        funcionario_id: formEscala.funcionario_id.value, funcao: formEscala.funcao.value, valor: formEscala.valor.value, datas,
      });
      avisar('Funcionário escalado.');
      recarregar();
    }));
  }

  const formItem = $('#form-item');
  const totalItem = () => { $('#item-total').value = brl((Number(formItem.quantidade.value) || 0) * (Number(formItem.valor_unitario.value) || 0)); };
  formItem.item_id.addEventListener('change', () => {
    const cat = itensCat.find((i) => String(i.id) === formItem.item_id.value);
    if (cat && formItem.valor_unitario.value === '' && cat.valor_unitario) formItem.valor_unitario.value = cat.valor_unitario;
    totalItem();
  });
  formItem.addEventListener('input', totalItem);
  for (const tr of document.querySelectorAll('tr[data-item]')) {
    tr.addEventListener('input', () => {
      $('.i-total', tr).textContent = brl((Number($('.i-qtd', tr).value) || 0) * (Number($('.i-valor', tr).value) || 0));
    });
  }

  $('#form-item').addEventListener('submit', tentar(async (evt) => {
    evt.preventDefault();
    await api('POST', `/eventos/${id}/itens`, lerForm(evt.target));
    recarregar();
  }));
  $('#form-parcela').addEventListener('submit', tentar(async (evt) => {
    evt.preventDefault();
    await api('POST', `/eventos/${id}/parcelas`, lerForm(evt.target));
    recarregar();
  }));
  $('#form-gerar')?.addEventListener('submit', tentar(async (evt) => {
    evt.preventDefault();
    const d = lerForm(evt.target);
    await api('POST', `/eventos/${id}/gerar-parcelas`, { ...d, quantidade: Number(d.quantidade) });
    recarregar();
  }));

  eventoAberto = id;
}

// Botões da tela do evento (um único listener para todas as renderizações)
let eventoAberto = null;
document.addEventListener('click', tentar(async (evt) => {
    const b = evt.target.closest('#conteudo button[data-acao]');
    if (!b || !eventoAberto) return;
    const id = eventoAberto;
    const recarregar = () => telaEvento(id);
    const { acao, pid } = b.dataset;
    if (acao === 'salvar-escala') {
      const linha = b.closest('tr');
      const pres = $('.e-presente', linha).value;
      await api('PUT', '/escalas/' + pid, { funcao: $('.e-funcao', linha).value, valor: $('.e-valor', linha).value, presente: pres === '' ? null : Number(pres) });
      avisar('Escala atualizada.');
    }
    if (acao === 'rm-escala') {
      if (!confirm('Remover esta pessoa da escala deste dia? A diária em aberto também é removida.')) return;
      await api('DELETE', '/escalas/' + pid);
    }
    if (acao === 'rm-item' && !confirm('Remover este item do evento?')) return;
    if (acao === 'rm-item') await api('DELETE', '/itens-evento/' + pid);
    if (acao === 'salvar-item') {
      const linha = b.closest('tr');
      await api('PUT', '/itens-evento/' + pid, { quantidade: Number($('.i-qtd', linha).value), valor_unitario: Number($('.i-valor', linha).value) });
      avisar('Item atualizado.');
    }
    if (acao === 'avaria') {
      const q = prompt('Quantidade avariada/perdida:', b.dataset.atual);
      if (q === null) return;
      await api('PUT', '/itens-evento/' + pid, { qtd_avariada: Number(q) });
    }
    if (acao === 'pagar') {
      const linha = b.closest('tr');
      await api('PUT', '/parcelas/' + pid, { pago_em: $('.p-data', linha).value, forma_pagamento: $('.p-forma', linha).value });
      avisar('Pagamento registrado e lançado no caixa.');
    }
    if (acao === 'desfazer' && confirm('Desfazer o pagamento desta parcela?')) await api('PUT', '/parcelas/' + pid, { pago_em: null });
    if (acao === 'rm-parcela' && confirm('Excluir esta parcela?')) await api('DELETE', '/parcelas/' + pid);
    if (acao === 'pagar-comissao') await api('PUT', `/eventos/${id}/comissao`, { pago_em: $('#comissao-data').value, forma_pagamento: $('#comissao-forma').value });
    if (acao === 'desfazer-comissao' && confirm('Desfazer o pagamento da comissão?')) await api('PUT', `/eventos/${id}/comissao`, { pago_em: null });
    recarregar();
}));

/** Dias do evento (início a fim), para a escala */
function diasDoEvento(e) {
  const dias = [];
  for (let d = new Date(e.inicio + 'T12:00:00Z'); dias.length < 31; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (iso > e.fim) break;
    dias.push(iso);
  }
  return dias;
}

function secaoEscala(e, funcionarios) {
  const dias = diasDoEvento(e);
  const ativos = funcionarios.filter((f) => f.ativo);
  const total = e.escala.filter((s) => s.presente !== 0).reduce((t, s) => t + s.valor, 0);
  const presenca = (s) => (s.presente === 1 ? 'Presente' : s.presente === 0 ? 'Faltou' : '');
  return `
    <section class="card"><h2>Equipe do evento (escala)</h2>
      <p class="vazio" style="padding-top:0">Cada dia com valor vira uma diária em Contas a pagar e entra nos custos do evento.
        Funcionário fixo sem extra pode ficar com valor R$ 0.</p>
      ${e.escala.length ? `<div class="tabela-wrap"><table>
        <tr><th>Dia</th><th>Funcionário</th><th>Função</th><th class="num">Diária (R$)</th><th>Presença</th><th>Pagamento</th><th></th></tr>
        ${e.escala.map((s) => `<tr data-escala="${s.id}">
          <td>${data(s.data)}${s.fora_do_periodo ? ' <span class="badge b-amarelo" title="Fora das datas do evento">fora do período</span>' : ''}</td>
          <td><a href="#/funcionarios/${s.funcionario_id}">${esc(s.funcionario_nome)}</a> ${badge(s.vinculo)}
            ${s.outro_evento ? `<br><span class="badge b-vermelho">também em: ${esc(s.outro_evento)}</span>` : ''}</td>
          <td><select class="e-funcao" style="width:auto">${opcoes(FUNCOES, s.funcao)}</select></td>
          <td class="num"><input type="number" class="e-valor" min="0" step="0.01" value="${s.valor}" style="width:100px;text-align:right" ${s.pago_em ? 'disabled' : ''}></td>
          <td><select class="e-presente" style="width:auto">${opcoes([{ id: '', nome: '—' }, { id: '1', nome: 'Presente' }, { id: '0', nome: 'Faltou' }], s.presente ?? '')}</select></td>
          <td>${s.pago_em ? badge('Paga') : s.presente === 0 ? '<span class="vazio">sem diária</span>' : s.valor > 0 ? badge('Em aberto') : '<span class="vazio">sem diária</span>'}</td>
          <td><div class="acoes"><button class="btn pequeno primario" data-acao="salvar-escala" data-pid="${s.id}">Salvar</button>
            ${s.pago_em ? '' : `<button class="btn pequeno perigo" data-acao="rm-escala" data-pid="${s.id}">Remover</button>`}</div></td></tr>`).join('')}
        <tr><th colspan="3">${new Set(e.escala.map((s) => s.funcionario_id)).size} pessoa(s), ${e.escala.length} diária(s)</th><th class="num">${brl(total)}</th><th colspan="3"></th></tr>
      </table></div>` : '<p class="vazio">Ninguém escalado ainda.</p>'}
      ${ativos.length ? `<form id="form-escala" class="linha-form">
        <label>Funcionário <select name="funcionario_id" required>${opcoes(ativos.map((f) => ({ id: f.id, nome: `${f.nome} — ${f.funcao}${f.valor_diaria ? ' — ' + brl(f.valor_diaria) : ''}` })), '', 'Selecione...')}</select></label>
        <label>Função <select name="funcao">${opcoes(FUNCOES, '')}</select></label>
        <label>Diária (R$) <input type="number" name="valor" min="0" step="0.01" placeholder="valor do cadastro"></label>
        <button class="btn">+ Escalar</button>
        <div style="flex-basis:100%;display:flex;gap:.75rem;flex-wrap:wrap;align-items:center">
          <span style="font-size:.85rem;color:var(--suave)">Dias:</span>
          ${dias.map((d) => `<label class="check" style="font-size:.9rem"><input type="checkbox" name="dia" value="${d}" checked> ${data(d)}</label>`).join('')}
        </div>
      </form>` : '<p class="vazio">Cadastre funcionários em <a href="#/funcionarios">Funcionários</a> para montar a escala.</p>'}
    </section>`;
}

function secoesEvento(e, itensCat, funcionarios) {
  const h = hojeISO();
  const c = e.comissao;
  return `
    <section class="card"><h2>Resumo financeiro</h2>
      <div class="resumo">
        <div><span>Locação</span><b>${brl(e.valor_locacao)}</b></div>
        <div><span>Alimentação${e.tem_alimentacao ? ` (${e.pessoas} × ${brl(e.valor_alimentacao_pp)})` : ''}</span><b>${brl(e.valor_alimentacao)}</b></div>
        <div><span>Itens alugados</span><b>${brl(e.valor_itens)}</b></div>
        <div><span>Desconto</span><b>− ${brl(e.desconto)}</b></div>
        <div><span>Valor total</span><b>${brl(e.valor_total)}</b></div>
        <div><span>Recebido</span><b>${brl(e.valor_pago)}</b></div>
        <div><span>Saldo a receber</span><b>${brl(e.saldo)}</b></div>
        <div><span>Custos do evento</span><b>− ${brl(e.total_custos)}</b></div>
        ${c ? `<div><span>Comissão</span><b>− ${brl(c.valor_pago ?? c.valor)}</b></div>` : ''}
        <div><span>Lucro previsto</span><b style="color:${e.lucro_previsto < 0 ? 'var(--vermelho)' : 'var(--verde)'}">${brl(e.lucro_previsto)}</b></div>
      </div>
    </section>

    <section class="card"><h2>Pagamentos do cliente</h2>
      ${e.falta_parcelar > 0.009 && e.parcelas.length ? `<div class="alerta-box">Faltam ${brl(e.falta_parcelar)} para as parcelas cobrirem o valor total.</div>` : ''}
      ${e.falta_parcelar < -0.009 ? `<div class="alerta-box">As parcelas somam ${brl(-e.falta_parcelar)} a mais que o valor total.</div>` : ''}
      ${e.parcelas.length ? `<div class="tabela-wrap"><table>
        <tr><th>Nº</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th>Pagamento</th><th></th></tr>
        ${e.parcelas.map((p) => `<tr>
          <td>${p.numero === 1 ? '1 (sinal)' : p.numero}</td><td>${data(p.vencimento)}</td><td class="num">${brl(p.valor)}</td><td>${badge(p.situacao)}</td>
          ${p.pago_em
    ? `<td>${data(p.pago_em)} · ${esc(p.forma_pagamento)}</td><td><button class="btn pequeno" data-acao="desfazer" data-pid="${p.id}">Desfazer</button></td>`
    : `<td><div class="acoes"><input type="date" class="p-data" value="${h}" style="width:auto"><select class="p-forma" style="width:auto">${opcoes(FORMAS, 'Pix')}</select></div></td>
             <td><div class="acoes"><button class="btn pequeno primario" data-acao="pagar" data-pid="${p.id}">Marcar pago</button><button class="btn pequeno perigo" data-acao="rm-parcela" data-pid="${p.id}">Excluir</button></div></td>`}
        </tr>`).join('')}
      </table></div>` : `<p class="vazio">Nenhuma parcela. Gere as parcelas automaticamente ou adicione uma a uma.</p>
        <form id="form-gerar" class="linha-form">
          <label>Nº de parcelas <input type="number" name="quantidade" min="1" max="48" value="3" required></label>
          <label>1º vencimento (sinal) <input type="date" name="primeiro_vencimento" value="${h}" required></label>
          <button class="btn primario">Gerar parcelas de ${brl(e.valor_total)}</button>
        </form>`}
      <form id="form-parcela" class="linha-form">
        <label>Valor (R$) <input type="number" name="valor" min="0.01" step="0.01" required></label>
        <label>Vencimento <input type="date" name="vencimento" required></label>
        <button class="btn">+ Adicionar parcela</button>
      </form>
    </section>

    ${c ? `<section class="card"><h2>Comissão do vendedor</h2>
      ${c.aviso ? `<div class="alerta-box">⚠ ${esc(c.aviso)} O 1º pagamento deve cobrir a comissão.</div>` : ''}
      <div class="resumo" style="margin-bottom:.75rem">
        <div><span>Vendedor</span><b>${esc(e.vendedor_nome)}</b></div>
        <div><span>${c.percentual}% sobre ${brl(e.valor_total)}</span><b>${brl(c.valor)}</b></div>
        <div><span>Situação</span><b>${badge(c.situacao)}</b></div>
      </div>
      ${c.situacao === 'Pendente' ? '<p class="vazio">Liberada quando o cliente pagar a 1ª parcela.</p>' : ''}
      ${c.situacao === 'Liberada' ? `<div class="linha-form"><label>Data do pagamento <input type="date" id="comissao-data" value="${h}"></label>
        <label>Forma <select id="comissao-forma">${opcoes(FORMAS, 'Pix')}</select></label>
        <button class="btn primario" data-acao="pagar-comissao">Registrar pagamento (sai do caixa)</button></div>` : ''}
      ${c.situacao === 'Paga' ? `<div class="acoes">Paga em ${data(c.paga_em)}${c.forma ? ' · ' + esc(c.forma) : ''}${c.valor_pago != null ? ' · ' + brl(c.valor_pago) : ''}
        <button class="btn pequeno" data-acao="desfazer-comissao">Desfazer</button></div>` : ''}
    </section>` : ''}

    ${secaoEscala(e, funcionarios)}

    <section class="card"><div class="cabecalho" style="margin-bottom:.5rem"><h2 style="margin:0">Custos do evento</h2>
        <a class="btn" href="#/contas-pagar/novo?evento=${e.id}">+ Adicionar custo</a></div>
      <p class="vazio" style="padding-top:0">Compras, diárias da equipe e outras despesas deste evento. Ficam também em Contas a pagar.</p>
      ${e.custos.length ? `<div class="tabela-wrap"><table>
        <tr><th>Vencimento</th><th>Descrição</th><th>Categoria</th><th class="num">Valor</th><th>Situação</th></tr>
        ${e.custos.map((x) => `<tr class="clicavel" data-ir="#/contas-pagar/${x.id}"><td>${data(x.vencimento)}</td>
          <td>${esc(x.descricao)}${x.favorecido ? `<br><small style="color:var(--suave)">${esc(x.favorecido)}</small>` : ''}</td>
          <td>${esc(x.categoria)}</td><td class="num">${brl(x.valor)}</td><td>${badge(x.situacao)}</td></tr>`).join('')}
        <tr><th colspan="3">Total de custos</th><th class="num">${brl(e.total_custos)}</th><th></th></tr>
      </table></div>` : ''}
    </section>

    <section class="card"><h2>Itens alugados (cobrados à parte)</h2>
      <p class="vazio" style="padding-top:0">Só se o contratante quiser. Informe a quantidade e o valor combinado para este evento.</p>
      ${e.itens.length ? `<div class="tabela-wrap"><table>
        <tr><th>Item</th><th class="num">Quantidade</th><th class="num">Valor unit. (R$)</th><th class="num">Total</th><th class="num">Disponível na data</th><th class="num">Avariados</th><th></th></tr>
        ${e.itens.map((i) => `<tr data-item="${i.id}">
          <td>${esc(i.item_nome)}${i.falta ? ` <span class="badge b-vermelho">faltam ${i.falta}</span>` : ''}</td>
          <td class="num"><input type="number" class="i-qtd" min="1" step="1" value="${i.quantidade}" style="width:90px;text-align:right"></td>
          <td class="num"><input type="number" class="i-valor" min="0" step="0.01" value="${i.valor_unitario}" style="width:110px;text-align:right"></td>
          <td class="num i-total">${brl(i.quantidade * i.valor_unitario)}</td>
          <td class="num">${i.disponivel} de ${i.estoque}</td>
          <td class="num">${i.qtd_avariada}</td>
          <td><div class="acoes"><button class="btn pequeno primario" data-acao="salvar-item" data-pid="${i.id}">Salvar</button>
            <button class="btn pequeno" data-acao="avaria" data-pid="${i.id}" data-atual="${i.qtd_avariada}">Avarias</button>
            <button class="btn pequeno perigo" data-acao="rm-item" data-pid="${i.id}">Remover</button></div></td></tr>`).join('')}
        <tr><th colspan="3">Total dos itens</th><th class="num">${brl(e.valor_itens)}</th><th colspan="3"></th></tr>
      </table></div>` : '<p class="vazio">Nenhum item alugado neste evento.</p>'}
      <form id="form-item" class="linha-form">
        <label>Item <select name="item_id" required>${opcoes(itensCat.map((i) => ({ id: i.id, nome: `${i.nome} (estoque ${i.qtd_estoque})` })), '', 'Selecione...')}</select></label>
        <label>Quantidade <input type="number" name="quantidade" min="1" step="1" required></label>
        <label>Valor unitário (R$) <input type="number" name="valor_unitario" min="0" step="0.01" required></label>
        <label>Total <input id="item-total" disabled value="${brl(0)}"></label>
        <button class="btn">+ Adicionar item</button>
      </form>
    </section>`;
}

// ---------- Cadastros simples ----------
const CAD = {
  clientes: {
    titulo: 'Clientes', rota: '/clientes', singular: 'cliente',
    colunas: [['nome', 'Nome'], ['tipo', 'Tipo'], ['telefone', 'Telefone'], ['responsavel', 'Responsável']],
    campos: [
      ['nome', 'Nome / Razão social', 'text', true], ['tipo', 'Tipo', TIPOS_CLIENTE],
      ['documento', 'CPF / CNPJ'], ['telefone', 'Telefone / WhatsApp'], ['email', 'E-mail', 'email'],
      ['responsavel', 'Responsável (pastor, coordenador...)'], ['endereco', 'Endereço', 'text', false, true], ['obs', 'Observações', 'textarea'],
    ],
  },
  vendedores: {
    titulo: 'Vendedores', rota: '/vendedores', singular: 'vendedor',
    colunas: [['nome', 'Nome'], ['telefone', 'Telefone'], ['perc_comissao', 'Comissão', (v) => v + '%'], ['ativo', 'Situação', (v) => badge(v ? 'Ativo' : 'Inativo')]],
    campos: [['nome', 'Nome', 'text', true], ['telefone', 'Telefone'], ['perc_comissao', 'Comissão (%)', 'number', true], ['ativo', 'Ativo', 'checkbox']],
    novo: { perc_comissao: 20, ativo: 1 },
  },
  itens: {
    titulo: 'Itens para locação', rota: '/itens', singular: 'item',
    colunas: [['nome', 'Item'], ['qtd_estoque', 'Estoque', null, true], ['valor_unitario', 'Valor sugerido', brl, true], ['valor_reposicao', 'Valor de reposição', brl, true]],
    campos: [['nome', 'Item', 'text', true], ['qtd_estoque', 'Quantidade em estoque', 'number', true],
      ['valor_unitario', 'Valor sugerido por unidade (opcional; cada evento pode ter outro)', 'number'], ['valor_reposicao', 'Valor de reposição (avaria/perda)', 'number']],
    novo: { qtd_estoque: 0, valor_unitario: 0, valor_reposicao: 0 },
  },
  contasCaixa: {
    titulo: 'Contas do caixa', rota: '/contas-caixa', singular: 'conta',
    colunas: [['nome', 'Conta'], ['tipo', 'Tipo'], ['saldo_inicial', 'Saldo inicial', brl, true], ['saldo', 'Saldo atual', brl, true], ['ativo', 'Situação', (v) => badge(v ? 'Ativo' : 'Inativo')]],
    campos: [['nome', 'Nome (ex.: Caixa, Banco do Brasil, Nubank)', 'text', true], ['tipo', 'Tipo', ['Dinheiro', 'Banco']],
      ['saldo_inicial', 'Saldo inicial (quanto havia ao começar a usar o sistema)', 'number'], ['ativo', 'Ativa', 'checkbox']],
    novo: { tipo: 'Banco', saldo_inicial: 0, ativo: 1 },
  },
  usuarios: {
    titulo: 'Usuários', rota: '/usuarios', singular: 'usuário',
    colunas: [['nome', 'Nome'], ['email', 'Login'], ['perfil', 'Perfil', (v) => (v === 'admin' ? 'Administrador' : 'Usuário')], ['ativo', 'Situação', (v) => badge(v ? 'Ativo' : 'Inativo')]],
    campos: [['nome', 'Nome', 'text', true], ['email', 'Login (e-mail ou apelido)', 'text', true, false, 'soNovo'],
      ['perfil', 'Perfil', [{ id: 'usuario', nome: 'Usuário' }, { id: 'admin', nome: 'Administrador' }]],
      ['senha', 'Senha (mín. 6 caracteres; em branco = não alterar)', 'password'], ['ativo', 'Ativo', 'checkbox']],
    novo: { perfil: 'usuario', ativo: 1 },
  },
};
COR.Ativo = 'b-verde';
COR.Inativo = 'b-cinza';

function campoHTML([nome, rotulo, tipo = 'text', obrig, largo, soNovo], valor, editando) {
  const req = obrig ? 'required' : '';
  const cls = largo || tipo === 'textarea' ? 'largo' : '';
  if (soNovo && editando) return `<label>${esc(rotulo)} <input value="${esc(valor)}" disabled></label>`;
  if (Array.isArray(tipo)) return `<label class="${cls}">${esc(rotulo)} <select name="${nome}">${opcoes(tipo, valor)}</select></label>`;
  if (tipo === 'textarea') return `<label class="${cls}">${esc(rotulo)} <textarea name="${nome}">${esc(valor)}</textarea></label>`;
  if (tipo === 'checkbox') return `<label class="check">${'<input type="checkbox" name="' + nome + '" ' + (valor ? 'checked' : '') + '>'} ${esc(rotulo)}</label>`;
  const step = tipo === 'number' ? 'step="0.01" min="0"' : '';
  return `<label class="${cls}">${esc(rotulo)} <input type="${tipo}" name="${nome}" ${step} ${req} value="${tipo === 'password' ? '' : esc(valor)}"></label>`;
}

async function telaCadastro(cfg, editarId = null) {
  const minha = ++geracao;
  const lista = await api('GET', cfg.rota);
  const atual = editarId === 'novo' ? { ...(cfg.novo || {}) } : lista.find((x) => String(x.id) === String(editarId));
  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>${cfg.titulo}</h1>${atual ? '' : `<button class="btn primario" id="novo">+ Novo ${cfg.singular}</button>`}</div>
    ${atual ? `<section class="card"><h2>${atual.id ? 'Editar' : 'Novo'} ${cfg.singular}</h2>
      <form id="form-cad" class="grade">${cfg.campos.map((c) => campoHTML(c, atual[c[0]], !!atual.id)).join('')}
        <div class="acoes largo"><button class="btn primario">Salvar</button><button type="button" class="btn" id="cancelar">Cancelar</button>
        ${atual.id && cfg.rota !== '/usuarios' ? '<button type="button" class="btn perigo" id="excluir">Excluir</button>' : ''}</div>
      </form></section>` : ''}
    <section class="card">${lista.length ? `<div class="tabela-wrap"><table>
      <tr>${cfg.colunas.map(([, t, , n]) => `<th class="${n ? 'num' : ''}">${t}</th>`).join('')}</tr>
      ${lista.map((x) => `<tr class="clicavel" data-editar="${x.id}">${cfg.colunas.map(([k, , fmt, n]) =>
    `<td class="${n ? 'num' : ''}">${fmt ? fmt(x[k]) : esc(x[k])}</td>`).join('')}</tr>`).join('')}
    </table></div>` : '<p class="vazio">Nenhum registro.</p>'}</section>`;

  $('#novo')?.addEventListener('click', () => telaCadastro(cfg, 'novo'));
  $('#cancelar')?.addEventListener('click', () => telaCadastro(cfg));
  for (const tr of document.querySelectorAll('[data-editar]')) {
    tr.addEventListener('click', () => { telaCadastro(cfg, tr.dataset.editar); window.scrollTo(0, 0); });
  }
  $('#excluir')?.addEventListener('click', tentar(async () => {
    if (!confirm(`Excluir este ${cfg.singular}?`)) return;
    await api('DELETE', `${cfg.rota}/${atual.id}`);
    avisar('Excluído.');
    telaCadastro(cfg);
  }));
  $('#form-cad')?.addEventListener('submit', tentar(async (e) => {
    e.preventDefault();
    const d = lerForm(e.target);
    if (!d.senha) delete d.senha;
    if (atual.id) await api('PUT', `${cfg.rota}/${atual.id}`, d); else await api('POST', cfg.rota, d);
    avisar('Salvo.');
    telaCadastro(cfg);
  }));
}

// ---------- Senha ----------
function telaSenha() {
  geracao++;
  $('#conteudo').innerHTML = `<h1>Minha senha</h1>
    <section class="card" style="max-width:420px"><form id="form-senha" class="grade">
      <label class="largo">Senha atual <input type="password" name="atual" required></label>
      <label class="largo">Nova senha (mín. 6 caracteres) <input type="password" name="nova" minlength="6" required></label>
      <div class="acoes largo"><button class="btn primario">Alterar senha</button></div>
    </form></section>`;
  $('#form-senha').addEventListener('submit', tentar(async (e) => {
    e.preventDefault();
    await api('POST', '/me/senha', lerForm(e.target));
    e.target.reset();
    avisar('Senha alterada.');
  }));
}

// ---------- Caixa ----------
const inicioMes = () => hojeISO().slice(0, 8) + '01';
let filtrosCaixa = null;
const ORIGEM = { parcela: 'Recebimento', comissao: 'Comissão', conta_pagar: 'Conta paga', avulso: 'Manual', transferencia: 'Transferência' };

async function telaCaixa(formAberto = null) {
  const minha = ++geracao;
  if (!filtrosCaixa) filtrosCaixa = { de: inicioMes(), ate: hojeISO(), conta_id: '' };
  const f = filtrosCaixa;
  const cx = await api('GET', `/caixa?de=${f.de}&ate=${f.ate}&conta_id=${f.conta_id}`);
  const ativas = cx.contas.filter((c) => c.ativo);
  const total = ativas.reduce((s, c) => s + c.saldo, 0);
  let acumulado = cx.saldo_anterior;

  const formHTML = !formAberto ? '' : formAberto === 'Transferência' ? `
    <section class="card"><h2>Transferência entre contas</h2>
      <p class="vazio" style="padding-top:0">Ex.: depósito do dinheiro do caixa no banco. Não conta como receita nem despesa.</p>
      <form id="form-caixa" class="grade">
        <label>Data <input type="date" name="data" value="${hojeISO()}" required></label>
        <label>De <select name="de_conta_id">${opcoes(ativas, ativas.find((c) => c.tipo === 'Dinheiro')?.id)}</select></label>
        <label>Para <select name="para_conta_id">${opcoes(ativas, ativas.find((c) => c.tipo === 'Banco')?.id)}</select></label>
        <label>Valor (R$) <input type="number" name="valor" min="0.01" step="0.01" required></label>
        <label class="largo">Descrição (opcional) <input name="descricao"></label>
        <div class="acoes largo"><button class="btn primario">Transferir</button><button type="button" class="btn" id="cancelar-caixa">Cancelar</button></div>
      </form></section>` : `
    <section class="card"><h2>Nova ${formAberto === 'Entrada' ? 'entrada' : 'saída'} manual</h2>
      <p class="vazio" style="padding-top:0">${formAberto === 'Entrada'
    ? 'Recebimentos de eventos entram sozinhos quando a parcela é marcada como paga. Use aqui para outras entradas.'
    : 'Contas e comissões saem sozinhas quando são pagas. Use aqui para pequenas despesas do dia a dia (ex.: troco, compra rápida).'}</p>
      <form id="form-caixa" class="grade">
        <input type="hidden" name="tipo" value="${formAberto}">
        <label>Data <input type="date" name="data" value="${hojeISO()}" required></label>
        <label>Conta <select name="conta_id">${opcoes(ativas, ativas[0]?.id)}</select></label>
        <label>Valor (R$) <input type="number" name="valor" min="0.01" step="0.01" required></label>
        <label>Categoria <select name="categoria">${opcoes(formAberto === 'Entrada' ? CATEGORIAS_ENTRADA : CATEGORIAS_PAGAR)}</select></label>
        <label>Forma <select name="forma_pagamento">${opcoes(FORMAS, 'Dinheiro')}</select></label>
        <label class="largo">Descrição <input name="descricao" required></label>
        <div class="acoes largo"><button class="btn primario">Lançar</button><button type="button" class="btn" id="cancelar-caixa">Cancelar</button></div>
      </form></section>`;

  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>Caixa</h1>
      <div class="acoes"><button class="btn" data-abrir="Entrada">+ Entrada</button><button class="btn" data-abrir="Saída">+ Saída</button>
        <button class="btn" data-abrir="Transferência">⇄ Transferência</button></div></div>
    <div class="kpis">
      ${ativas.map((c) => `<div class="kpi"><div class="rotulo">${esc(c.nome)}</div><div class="valor ${c.saldo < 0 ? 'alerta' : ''}">${brl(c.saldo)}</div></div>`).join('')}
      <div class="kpi"><div class="rotulo">Saldo total hoje</div><div class="valor ${total < 0 ? 'alerta' : ''}">${brl(total)}</div></div>
    </div>
    ${ativas.filter((c) => c.tipo === 'Dinheiro' && c.saldo < 0).map((c) => `<div class="alerta-box">⚠ O saldo de <b>${esc(c.nome)}</b> está negativo (${brl(c.saldo)}).
      Dinheiro em espécie não fica negativo: confira se algum pagamento foi registrado como "Dinheiro" mas saiu do banco/Pix, ou ajuste o saldo inicial em Contas do caixa.</div>`).join('')}
    ${formHTML}
    <section class="card">
      <div class="filtros">
        <label>De <input type="date" id="cx-de" value="${f.de}"></label>
        <label>Até <input type="date" id="cx-ate" value="${f.ate}"></label>
        <label>Conta <select id="cx-conta">${opcoes(cx.contas, f.conta_id, 'Todas as contas')}</select></label>
      </div>
      <div class="resumo" style="margin-bottom:1rem">
        <div><span>Saldo em ${data(cx.de)}</span><b>${brl(cx.saldo_anterior)}</b></div>
        <div><span>Entradas</span><b style="color:var(--verde)">${brl(cx.entradas)}</b></div>
        <div><span>Saídas</span><b style="color:var(--vermelho)">${brl(cx.saidas)}</b></div>
        <div><span>Saldo em ${data(cx.ate)}</span><b>${brl(cx.saldo_final)}</b></div>
      </div>
      ${cx.movimentos.length ? `<div class="tabela-wrap"><table>
        <tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Conta</th><th class="num">Entrada</th><th class="num">Saída</th><th class="num">Saldo</th><th></th></tr>
        ${cx.movimentos.map((m) => {
    acumulado += m.tipo === 'Entrada' ? m.valor : -m.valor;
    const apagavel = m.origem === 'avulso' || m.origem === 'transferencia';
    return `<tr>
          <td>${data(m.data)}</td>
          <td>${esc(m.descricao)}${m.evento_id ? ` <a href="#/eventos/${m.evento_id}" title="Abrir evento">↗</a>` : ''}
            <br><small style="color:var(--suave)">${ORIGEM[m.origem] || ''}${m.forma_pagamento ? ' · ' + esc(m.forma_pagamento) : ''}${m.usuario_nome ? ' · por ' + esc(m.usuario_nome) : ''}</small></td>
          <td>${esc(m.categoria)}</td><td>${esc(m.conta_nome)}</td>
          <td class="num" style="color:var(--verde)">${m.tipo === 'Entrada' ? brl(m.valor) : ''}</td>
          <td class="num" style="color:var(--vermelho)">${m.tipo === 'Saída' ? brl(m.valor) : ''}</td>
          <td class="num">${brl(acumulado)}</td>
          <td>${apagavel ? `<button class="btn pequeno perigo" data-apagar-mov="${m.id}">Excluir</button>` : badge('automático')}</td></tr>`;
  }).join('')}
      </table></div>` : '<p class="vazio">Nenhum lançamento no período.</p>'}
    </section>
    ${cx.por_categoria.length ? `<section class="card"><h2>Resumo por categoria no período</h2><table>
      <tr><th>Tipo</th><th>Categoria</th><th class="num">Valor</th></tr>
      ${cx.por_categoria.map((c) => `<tr><td>${badge(c.tipo)}</td><td>${esc(c.categoria)}</td><td class="num">${brl(c.valor)}</td></tr>`).join('')}
    </table></section>` : ''}`;

  for (const b of document.querySelectorAll('[data-abrir]')) b.addEventListener('click', () => telaCaixa(b.dataset.abrir));
  $('#cancelar-caixa')?.addEventListener('click', () => telaCaixa());
  const filtrar = () => {
    filtrosCaixa = { de: $('#cx-de').value || inicioMes(), ate: $('#cx-ate').value || hojeISO(), conta_id: $('#cx-conta').value };
    telaCaixa(formAberto);
  };
  for (const id of ['#cx-de', '#cx-ate', '#cx-conta']) $(id).addEventListener('change', filtrar);
  $('#form-caixa')?.addEventListener('submit', tentar(async (e) => {
    e.preventDefault();
    const d = lerForm(e.target);
    if (formAberto === 'Transferência') await api('POST', '/caixa/transferencia', d);
    else await api('POST', '/caixa/lancamento', d);
    avisar('Lançado no caixa.');
    telaCaixa();
  }));
  for (const b of document.querySelectorAll('[data-apagar-mov]')) {
    b.addEventListener('click', tentar(async () => {
      if (!confirm('Excluir este lançamento?')) return;
      await api('DELETE', '/caixa/' + b.dataset.apagarMov);
      avisar('Lançamento excluído.');
      telaCaixa();
    }));
  }
}

// ---------- Contas a pagar ----------
let filtrosPagar = { situacao: 'abertas', categoria: '', busca: '' };

async function telaContasPagar(editar, eventoId) {
  const minha = ++geracao;
  const [contas, eventos, contasCaixa] = await Promise.all([api('GET', '/contas-pagar'), api('GET', '/eventos'), api('GET', '/contas-caixa')]);
  const atual = editar === 'novo' ? { categoria: 'Outros', vencimento: hojeISO(), evento_id: eventoId || '' }
    : editar ? contas.find((c) => String(c.id) === String(editar)) : null;
  if (editar && !atual) throw new Error('Conta não encontrada.');
  const favorecidos = [...new Set(contas.map((c) => c.favorecido).filter(Boolean))].sort();
  const evOpcoes = eventos.filter((e) => e.status_evento !== 'Cancelado' || e.id === atual?.evento_id)
    .map((e) => ({ id: e.id, nome: `${data(e.inicio)} — ${e.nome}` }));
  const ativas = contasCaixa.filter((c) => c.ativo);

  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>Contas a pagar</h1>${atual ? '' : '<a class="btn primario" href="#/contas-pagar/novo">+ Nova conta</a>'}</div>
    ${atual ? `<section class="card"><h2>${atual.id ? 'Editar conta' : 'Nova conta a pagar'}</h2>
      ${atual.pago_em ? `<div class="alerta-box">Conta já paga em ${data(atual.pago_em)}. Alterar o valor também altera o lançamento no caixa.</div>` : ''}
      ${atual.origem === 'escala' ? `<div class="alerta-box">Esta diária vem da escala do evento <a href="#/eventos/${atual.evento_id}">${esc(atual.evento_nome)}</a>. O valor é alterado lá.</div>` : ''}
      <form id="form-pagar" class="grade">
        <label class="largo">Descrição <input name="descricao" required value="${esc(atual.descricao)}" placeholder="Ex.: Compra de carnes, Conta de luz, Diária garçom"></label>
        <label>Fornecedor / Favorecido <input name="favorecido" list="lista-favorecidos" value="${esc(atual.favorecido)}"></label>
        <datalist id="lista-favorecidos">${favorecidos.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
        <label>Categoria <select name="categoria">${opcoes(CATEGORIAS_PAGAR, atual.categoria)}</select></label>
        <label>Valor (R$) <input type="number" name="valor" min="0.01" step="0.01" required value="${esc(atual.valor)}"></label>
        <label>Vencimento <input type="date" name="vencimento" required value="${esc(atual.vencimento)}"></label>
        <label class="largo">Evento (se for custo de um evento) <select name="evento_id">${opcoes(evOpcoes, atual.evento_id, 'Nenhum — despesa geral do sítio')}</select></label>
        <label class="check largo"><input type="checkbox" name="recorrente" ${atual.recorrente ? 'checked' : ''}> Repete todo mês (ao pagar, cria a do mês seguinte)</label>
        <label class="largo">Observações <textarea name="obs">${esc(atual.obs)}</textarea></label>
        <div class="acoes largo"><button class="btn primario">Salvar</button><button type="button" class="btn" id="cancelar-pagar">Cancelar</button>
          ${atual.id && !atual.pago_em ? '<button type="button" class="btn perigo" id="excluir-pagar">Excluir</button>' : ''}</div>
      </form></section>` : ''}
    <section class="card">
      <div class="filtros">
        <input id="fp-busca" placeholder="Buscar descrição ou fornecedor" value="${esc(filtrosPagar.busca)}">
        <select id="fp-situacao">${opcoes([{ id: 'abertas', nome: 'Em aberto (inclui atrasadas)' }, { id: 'Atrasada', nome: 'Só atrasadas' }, { id: 'Paga', nome: 'Pagas' }, { id: '', nome: 'Todas' }], filtrosPagar.situacao)}</select>
        <select id="fp-categoria">${opcoes(CATEGORIAS_PAGAR, filtrosPagar.categoria, 'Todas as categorias')}</select>
      </div>
      <div id="lista-pagar"></div>
    </section>`;

  const desenhar = () => {
    const f = filtrosPagar;
    const b = f.busca.toLowerCase();
    const lista = contas.filter((c) =>
      (f.situacao === '' || (f.situacao === 'abertas' ? !c.pago_em : c.situacao === f.situacao)) &&
      (!f.categoria || c.categoria === f.categoria) &&
      (!b || c.descricao.toLowerCase().includes(b) || (c.favorecido || '').toLowerCase().includes(b)));
    const tot = lista.reduce((s, c) => s + c.valor, 0);
    $('#lista-pagar').innerHTML = lista.length ? `<div class="tabela-wrap"><table>
      <tr><th>Vencimento</th><th>Descrição</th><th>Categoria</th><th class="num">Valor</th><th>Situação</th><th>Pagamento</th><th></th></tr>
      ${lista.map((c) => `<tr data-conta="${c.id}">
        <td>${data(c.vencimento)}</td>
        <td>${esc(c.descricao)}${c.recorrente ? ' <span class="badge b-cinza">mensal</span>' : ''}
          <br><small style="color:var(--suave)">${esc(c.favorecido || '')}${c.evento_id ? `${c.favorecido ? ' · ' : ''}<a href="#/eventos/${c.evento_id}">${esc(c.evento_nome)}</a>` : ''}</small></td>
        <td>${esc(c.categoria)}</td><td class="num">${brl(c.valor)}</td><td>${badge(c.situacao)}</td>
        ${c.pago_em
    ? `<td>${data(c.pago_em)} · ${esc(c.forma_pagamento)}<br><small style="color:var(--suave)">${esc(c.conta_nome || '')}</small></td>
           <td><div class="acoes"><a class="btn pequeno" href="#/contas-pagar/${c.id}">Editar</a><button class="btn pequeno" data-desfazer="${c.id}">Desfazer</button></div></td>`
    : `<td><div class="acoes"><input type="date" class="cp-data" value="${hojeISO()}" style="width:auto">
             <select class="cp-forma" style="width:auto">${opcoes(FORMAS, 'Pix')}</select>
             <select class="cp-conta" style="width:auto" title="Conta de onde sai o dinheiro">${opcoes(ativas, '', 'Conta automática')}</select></div></td>
           <td><div class="acoes"><button class="btn pequeno primario" data-pagar="${c.id}">Pagar</button><a class="btn pequeno" href="#/contas-pagar/${c.id}">Editar</a></div></td>`}
      </tr>`).join('')}
      <tr><th colspan="3">${lista.length} conta(s)</th><th class="num">${brl(tot)}</th><th colspan="3"></th></tr>
    </table></div>` : '<p class="vazio">Nenhuma conta encontrada.</p>';
  };
  const ligar = (id, campo, ev = 'change') => $(id).addEventListener(ev, (e) => { filtrosPagar[campo] = e.target.value; desenhar(); });
  ligar('#fp-busca', 'busca', 'input');
  ligar('#fp-situacao', 'situacao');
  ligar('#fp-categoria', 'categoria');
  desenhar();

  $('#lista-pagar').addEventListener('click', tentar(async (e) => {
    const pagar = e.target.closest('[data-pagar]');
    const desfazer = e.target.closest('[data-desfazer]');
    if (pagar) {
      const tr = pagar.closest('tr');
      const r = await api('POST', `/contas-pagar/${pagar.dataset.pagar}/pagar`, {
        pago_em: $('.cp-data', tr).value, forma_pagamento: $('.cp-forma', tr).value, conta_id: $('.cp-conta', tr).value || undefined,
      });
      avisar(r.proxima_id ? 'Conta paga. A do próximo mês já foi criada.' : 'Conta paga e lançada no caixa.');
      telaContasPagar(null);
    }
    if (desfazer && confirm('Desfazer o pagamento? O lançamento sai do caixa.')) {
      await api('POST', `/contas-pagar/${desfazer.dataset.desfazer}/desfazer`);
      telaContasPagar(null);
    }
  }));

  if (!atual) return;
  const voltar = () => { if (eventoId) location.hash = '#/eventos/' + eventoId; else location.hash = '#/contas-pagar'; };
  $('#cancelar-pagar').addEventListener('click', voltar);
  $('#excluir-pagar')?.addEventListener('click', tentar(async () => {
    if (!confirm('Excluir esta conta?')) return;
    await api('DELETE', '/contas-pagar/' + atual.id);
    avisar('Conta excluída.');
    location.hash = '#/contas-pagar';
  }));
  $('#form-pagar').addEventListener('submit', tentar(async (e) => {
    e.preventDefault();
    const d = lerForm(e.target);
    if (atual.id) await api('PUT', '/contas-pagar/' + atual.id, d); else await api('POST', '/contas-pagar', d);
    avisar('Conta salva.');
    if (eventoId) location.hash = '#/eventos/' + eventoId;
    else if (location.hash === '#/contas-pagar') telaContasPagar(null);
    else location.hash = '#/contas-pagar';
  }));
}

// ---------- Funcionários ----------
let filtrosFunc = { busca: '', vinculo: '', ativo: '1' };
const mesAnterior = () => {
  const [a, m] = hojeISO().split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
};

async function telaFuncionarios() {
  const minha = ++geracao;
  const lista = await api('GET', '/funcionarios');
  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>Funcionários</h1><a class="btn primario" href="#/funcionarios/novo">+ Novo funcionário</a></div>
    <section class="card"><h2>Salários dos fixos</h2>
      <form id="form-salarios" class="linha-form" style="margin-top:0">
        <label>Mês trabalhado <input type="month" name="competencia" value="${mesAnterior()}" required></label>
        <button class="btn primario">Gerar salários em Contas a pagar</button>
      </form>
      <p class="vazio">Cria uma conta a pagar para cada funcionário fixo ativo, com vencimento no dia de pagamento do mês seguinte. Não duplica se já tiver sido gerado.</p>
    </section>
    <section class="card">
      <div class="filtros">
        <input id="ff-busca" placeholder="Buscar por nome" value="${esc(filtrosFunc.busca)}">
        <select id="ff-vinculo">${opcoes(['Fixo', 'Diarista'], filtrosFunc.vinculo, 'Fixos e diaristas')}</select>
        <select id="ff-ativo">${opcoes([{ id: '1', nome: 'Ativos' }, { id: '0', nome: 'Inativos' }, { id: '', nome: 'Todos' }], filtrosFunc.ativo)}</select>
      </div>
      <div id="lista-func"></div>
    </section>`;

  const desenhar = () => {
    const f = filtrosFunc;
    const b = f.busca.toLowerCase();
    const l = lista.filter((x) => (!b || x.nome.toLowerCase().includes(b)) && (!f.vinculo || x.vinculo === f.vinculo)
      && (f.ativo === '' || String(x.ativo) === f.ativo));
    const totAPagar = l.reduce((s, x) => s + x.a_pagar, 0);
    $('#lista-func').innerHTML = l.length ? `<div class="tabela-wrap"><table>
      <tr><th>Nome</th><th>Função</th><th>Vínculo</th><th class="num">Salário</th><th class="num">Diária</th><th class="num">Diárias feitas</th><th class="num">A pagar</th></tr>
      ${l.map((x) => `<tr class="clicavel" data-ir="#/funcionarios/${x.id}">
        <td>${esc(x.nome)}${x.ativo ? '' : ' ' + badge('Inativo')}<br><small style="color:var(--suave)">${esc(x.telefone || '')}</small></td>
        <td>${esc(x.funcao)}</td><td>${badge(x.vinculo)}</td>
        <td class="num">${x.vinculo === 'Fixo' ? brl(x.salario) : '—'}</td>
        <td class="num">${x.valor_diaria ? brl(x.valor_diaria) : '—'}</td>
        <td class="num">${x.dias_trabalhados}</td>
        <td class="num" style="${x.a_pagar ? 'color:var(--vermelho);font-weight:600' : ''}">${brl(x.a_pagar)}</td></tr>`).join('')}
      <tr><th colspan="6">${l.length} funcionário(s)</th><th class="num">${brl(totAPagar)}</th></tr>
    </table></div>` : '<p class="vazio">Nenhum funcionário encontrado.</p>';
  };
  const ligar = (sel, campo, ev = 'change') => $(sel).addEventListener(ev, (e) => { filtrosFunc[campo] = e.target.value; desenhar(); });
  ligar('#ff-busca', 'busca', 'input');
  ligar('#ff-vinculo', 'vinculo');
  ligar('#ff-ativo', 'ativo');
  desenhar();

  $('#form-salarios').addEventListener('submit', tentar(async (e) => {
    e.preventDefault();
    const r = await api('POST', '/salarios/gerar', lerForm(e.target));
    if (r.sem_salario) avisar('Nenhum funcionário fixo ativo com salário cadastrado.', true);
    else avisar(`${r.criadas} salário(s) gerado(s)${r.ja_existiam ? `; ${r.ja_existiam} já existia(m)` : ''}. Veja em Contas a pagar.`);
  }));
}

async function telaFuncionario(id) {
  const minha = ++geracao;
  const [f, contasCaixa] = await Promise.all([
    id === 'novo' ? Promise.resolve({ vinculo: 'Diarista', funcao: 'Garçom', dia_pagamento: 5, ativo: 1, salario: 0, valor_diaria: 0 }) : api('GET', '/funcionarios/' + id),
    api('GET', '/contas-caixa'),
  ]);
  if (minha !== geracao) return; // outra tela foi aberta enquanto esta carregava
  const novo = id === 'novo';
  const pendentes = novo ? [] : f.contas.filter((c) => !c.pago_em);
  const pagas = novo ? [] : f.contas.filter((c) => c.pago_em).reverse();

  $('#conteudo').innerHTML = `
    <div class="cabecalho"><h1>${novo ? 'Novo funcionário' : esc(f.nome)}</h1>
      <div class="acoes">${novo ? '' : badge(f.vinculo) + (f.ativo ? '' : ' ' + badge('Inativo'))}<a class="btn" href="#/funcionarios">Voltar</a></div></div>
    ${novo ? '' : `<div class="kpis">
      <div class="kpi"><div class="rotulo">A pagar</div><div class="valor ${f.total_a_pagar ? 'alerta' : ''}">${brl(f.total_a_pagar)}</div></div>
      <div class="kpi"><div class="rotulo">Já pago</div><div class="valor">${brl(f.total_pago)}</div></div>
      <div class="kpi"><div class="rotulo">Diárias em eventos</div><div class="valor">${f.escalas.length}</div></div>
    </div>`}
    <section class="card"><h2>Dados</h2>
      <form id="form-func" class="grade">
        <label class="largo">Nome <input name="nome" required value="${esc(f.nome)}"></label>
        <label>Telefone / WhatsApp <input name="telefone" value="${esc(f.telefone)}"></label>
        <label>CPF <input name="cpf" value="${esc(f.cpf)}"></label>
        <label>Função principal <select name="funcao">${opcoes(FUNCOES, f.funcao)}</select></label>
        <label>Vínculo <select name="vinculo">${opcoes(['Fixo', 'Diarista'], f.vinculo)}</select></label>
        <label class="so-fixo">Salário mensal (R$) <input type="number" name="salario" min="0" step="0.01" value="${esc(f.salario)}"></label>
        <label class="so-fixo">Dia do pagamento <input type="number" name="dia_pagamento" min="1" max="31" value="${esc(f.dia_pagamento)}"></label>
        <label><span id="rotulo-diaria">Valor da diária (R$)</span> <input type="number" name="valor_diaria" min="0" step="0.01" value="${esc(f.valor_diaria)}"></label>
        <label>Chave Pix <input name="pix" value="${esc(f.pix)}"></label>
        <label class="check"><input type="checkbox" name="ativo" ${f.ativo ? 'checked' : ''}> Ativo</label>
        <label class="largo">Observações <textarea name="obs">${esc(f.obs)}</textarea></label>
        <div class="acoes largo"><button class="btn primario">Salvar</button>
          ${!novo && !f.escalas.length && !f.contas.length ? '<button type="button" class="btn perigo" id="excluir-func">Excluir</button>' : ''}</div>
      </form>
    </section>
    ${novo ? '' : `
    <section class="card"><h2>A pagar</h2>
      ${pendentes.length ? `<div class="tabela-wrap"><table id="tab-pendentes">
        <tr><th><input type="checkbox" id="marcar-todos" checked></th><th>Vencimento</th><th>Descrição</th><th class="num">Valor</th><th>Situação</th></tr>
        ${pendentes.map((c) => `<tr><td><input type="checkbox" class="sel-conta" value="${c.id}" data-valor="${c.valor}" checked></td>
          <td>${data(c.vencimento)}</td><td>${esc(c.descricao)}</td><td class="num">${brl(c.valor)}</td><td>${badge(c.situacao)}</td></tr>`).join('')}
      </table></div>
      <div class="linha-form">
        <label>Data do pagamento <input type="date" id="pf-data" value="${hojeISO()}"></label>
        <label>Forma <select id="pf-forma">${opcoes(FORMAS, 'Pix')}</select></label>
        <label>Conta <select id="pf-conta">${opcoes(contasCaixa.filter((c) => c.ativo), '', 'Conta automática')}</select></label>
        <button class="btn primario" id="pagar-func">Pagar selecionadas</button>
      </div>
      ${f.pix ? `<p class="vazio">Chave Pix: <b>${esc(f.pix)}</b></p>` : ''}` : '<p class="vazio">Nada a pagar.</p>'}
    </section>
    <section class="card"><h2>Eventos trabalhados</h2>
      ${f.escalas.length ? `<div class="tabela-wrap"><table>
        <tr><th>Dia</th><th>Evento</th><th>Função</th><th class="num">Diária</th><th>Presença</th><th>Pagamento</th></tr>
        ${f.escalas.map((s) => `<tr class="clicavel" data-ir="#/eventos/${s.evento_id}"><td>${data(s.data)}</td><td>${esc(s.evento_nome)}</td>
          <td>${esc(s.funcao)}</td><td class="num">${brl(s.valor)}</td>
          <td>${s.presente === 1 ? badge('Presente') : s.presente === 0 ? badge('Faltou') : '—'}</td>
          <td>${s.pago_em ? badge('Paga') : s.presente === 0 || !s.valor ? '—' : badge('Em aberto')}</td></tr>`).join('')}
      </table></div>` : '<p class="vazio">Ainda não foi escalado em nenhum evento.</p>'}
    </section>
    <section class="card"><h2>Pagamentos feitos</h2>
      ${pagas.length ? `<div class="tabela-wrap"><table>
        <tr><th>Pago em</th><th>Descrição</th><th>Forma</th><th class="num">Valor</th></tr>
        ${pagas.map((c) => `<tr><td>${data(c.pago_em)}</td><td>${esc(c.descricao)}</td><td>${esc(c.forma_pagamento)} · ${esc(c.conta_nome || '')}</td><td class="num">${brl(c.valor)}</td></tr>`).join('')}
      </table></div>` : '<p class="vazio">Nenhum pagamento ainda.</p>'}
    </section>`}`;

  const form = $('#form-func');
  const ajustar = () => {
    const fixo = form.vinculo.value === 'Fixo';
    for (const el of form.querySelectorAll('.so-fixo')) el.hidden = !fixo;
    $('#rotulo-diaria').textContent = fixo ? 'Diária extra por evento (R$, opcional)' : 'Valor da diária (R$)';
  };
  form.vinculo.addEventListener('change', ajustar);
  ajustar();
  form.addEventListener('submit', tentar(async (e) => {
    e.preventDefault();
    const d = lerForm(form);
    const r = novo ? await api('POST', '/funcionarios', d) : await api('PUT', '/funcionarios/' + id, d);
    avisar('Funcionário salvo.');
    if (novo) location.hash = '#/funcionarios/' + r.id; else telaFuncionario(id);
  }));
  $('#excluir-func')?.addEventListener('click', tentar(async () => {
    if (!confirm('Excluir este funcionário?')) return;
    await api('DELETE', '/funcionarios/' + id);
    avisar('Funcionário excluído.');
    location.hash = '#/funcionarios';
  }));

  if (!pendentes.length) return;
  const atualizarBotao = () => {
    const sel = [...document.querySelectorAll('.sel-conta:checked')];
    const tot = sel.reduce((s, c) => s + Number(c.dataset.valor), 0);
    $('#pagar-func').textContent = sel.length ? `Pagar ${sel.length} selecionada(s) — ${brl(tot)}` : 'Selecione o que pagar';
    $('#pagar-func').disabled = !sel.length;
  };
  $('#marcar-todos').addEventListener('change', (e) => {
    for (const c of document.querySelectorAll('.sel-conta')) c.checked = e.target.checked;
    atualizarBotao();
  });
  $('#tab-pendentes').addEventListener('change', atualizarBotao);
  atualizarBotao();
  $('#pagar-func').addEventListener('click', tentar(async () => {
    const ids = [...document.querySelectorAll('.sel-conta:checked')].map((c) => Number(c.value));
    await api('POST', `/funcionarios/${id}/pagar`, {
      ids, pago_em: $('#pf-data').value, forma_pagamento: $('#pf-forma').value, conta_id: $('#pf-conta').value || undefined,
    });
    avisar('Pagamento registrado e lançado no caixa.');
    telaFuncionario(id);
  }));
}

// ---------- Início ----------
api('GET', '/me').then((u) => { usuario = u; iniciar(); }).catch(() => mostrarLogin());
