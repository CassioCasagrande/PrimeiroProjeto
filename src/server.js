const express = require('express');
const path = require('node:path');
const { abrir } = require('./db');
const { hashSenha, conferirSenha, novoToken } = require('./auth');
const { resumoEvento, situacaoParcela, gerarParcelas, centavos } = require('./regras');
const { criarFinanceiro } = require('./financeiro');
const { criarPessoal } = require('./pessoal');

const FUSO = process.env.FUSO || 'America/Sao_Paulo';
const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: FUSO });

class Erro extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

function criarApp(db) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const um = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);

  const fin = criarFinanceiro({ db, Erro, hoje });
  fin.completarLancamentosAntigos();
  const pessoal = criarPessoal({ db, Erro, hoje, fin });

  // ---------- Autenticação ----------
  function lerCookie(req, nome) {
    const c = req.headers.cookie || '';
    const m = c.split(';').map((s) => s.trim()).find((s) => s.startsWith(nome + '='));
    return m ? decodeURIComponent(m.slice(nome.length + 1)) : null;
  }

  app.post('/api/login', (req, res) => {
    const { email, senha } = req.body || {};
    const u = um('SELECT * FROM usuarios WHERE email = ? AND ativo = 1', String(email || ''));
    if (!u || !conferirSenha(String(senha || ''), u.senha_hash)) {
      return res.status(401).json({ erro: 'Login ou senha inválidos.' });
    }
    const token = novoToken();
    const expira = new Date(Date.now() + 7 * 864e5).toISOString();
    run('DELETE FROM sessoes WHERE expira_em < ?', new Date().toISOString());
    run('INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?,?,?)', token, u.id, expira);
    res.setHeader('Set-Cookie', `sessao=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 86400}`);
    res.json({ id: u.id, nome: u.nome, perfil: u.perfil });
  });

  app.post('/api/logout', (req, res) => {
    const t = lerCookie(req, 'sessao');
    if (t) run('DELETE FROM sessoes WHERE token = ?', t);
    res.setHeader('Set-Cookie', 'sessao=; HttpOnly; Path=/; Max-Age=0');
    res.json({ ok: true });
  });

  app.use('/api', (req, res, next) => {
    const t = lerCookie(req, 'sessao');
    const u = t && um(`SELECT u.id, u.nome, u.email, u.perfil FROM sessoes s
      JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.token = ? AND s.expira_em > ? AND u.ativo = 1`, t, new Date().toISOString());
    if (!u) return res.status(401).json({ erro: 'Faça login.' });
    req.usuario = u;
    next();
  });

  const soAdmin = (req, res, next) =>
    req.usuario.perfil === 'admin' ? next() : res.status(403).json({ erro: 'Apenas administradores.' });

  app.get('/api/me', (req, res) => res.json(req.usuario));
  fin.rotas(app);
  pessoal.rotas(app);

  app.post('/api/me/senha', (req, res) => {
    const { atual, nova } = req.body || {};
    const u = um('SELECT * FROM usuarios WHERE id = ?', req.usuario.id);
    if (!conferirSenha(String(atual || ''), u.senha_hash)) throw new Erro(400, 'Senha atual incorreta.');
    if (!nova || String(nova).length < 6) throw new Erro(400, 'A nova senha deve ter pelo menos 6 caracteres.');
    run('UPDATE usuarios SET senha_hash = ? WHERE id = ?', hashSenha(String(nova)), u.id);
    res.json({ ok: true });
  });

  // ---------- CRUD simples ----------
  function crud(rota, tabela, campos, { obrigatorios = ['nome'], ordem = 'nome', middleware = [] } = {}) {
    const limpar = (body) => {
      const dados = {};
      for (const c of campos) if (body[c] !== undefined) dados[c] = body[c] === '' ? null : body[c];
      for (const c of obrigatorios) {
        if (dados[c] === undefined || dados[c] === null || dados[c] === '') throw new Erro(400, `Campo obrigatório: ${c}`);
      }
      return dados;
    };
    app.get(`/api/${rota}`, ...middleware, (req, res) => res.json(q(`SELECT * FROM ${tabela} ORDER BY ${ordem}`)));
    app.post(`/api/${rota}`, ...middleware, (req, res) => {
      const d = limpar(req.body || {});
      const ks = Object.keys(d);
      const r = run(`INSERT INTO ${tabela} (${ks.join(',')}) VALUES (${ks.map(() => '?').join(',')})`, ...ks.map((k) => d[k]));
      res.status(201).json(um(`SELECT * FROM ${tabela} WHERE id = ?`, r.lastInsertRowid));
    });
    app.put(`/api/${rota}/:id`, ...middleware, (req, res) => {
      const d = limpar(req.body || {});
      const ks = Object.keys(d);
      if (!ks.length) throw new Erro(400, 'Nada para alterar.');
      const r = run(`UPDATE ${tabela} SET ${ks.map((k) => `${k} = ?`).join(',')} WHERE id = ?`, ...ks.map((k) => d[k]), req.params.id);
      if (!r.changes) throw new Erro(404, 'Registro não encontrado.');
      res.json(um(`SELECT * FROM ${tabela} WHERE id = ?`, req.params.id));
    });
    app.delete(`/api/${rota}/:id`, ...middleware, (req, res) => {
      try {
        run(`DELETE FROM ${tabela} WHERE id = ?`, req.params.id);
      } catch (e) {
        if (String(e.message).includes('FOREIGN KEY')) throw new Erro(409, 'Não é possível excluir: está em uso por algum evento.');
        throw e;
      }
      res.json({ ok: true });
    });
  }

  crud('clientes', 'clientes', ['nome', 'tipo', 'documento', 'telefone', 'email', 'endereco', 'responsavel', 'obs']);
  crud('vendedores', 'vendedores', ['nome', 'telefone', 'perc_comissao', 'ativo']);
  crud('itens', 'itens_locacao', ['nome', 'qtd_estoque', 'valor_unitario', 'valor_reposicao']);

  // Usuários (somente admin) — senha tratada à parte
  app.get('/api/usuarios', soAdmin, (req, res) =>
    res.json(q('SELECT id, nome, email, perfil, ativo FROM usuarios ORDER BY nome')));
  app.post('/api/usuarios', soAdmin, (req, res) => {
    const { nome, email, senha, perfil = 'usuario' } = req.body || {};
    if (!nome || !email || !senha) throw new Erro(400, 'Informe nome, login e senha.');
    if (String(senha).length < 6) throw new Erro(400, 'A senha deve ter pelo menos 6 caracteres.');
    if (um('SELECT id FROM usuarios WHERE email = ?', email)) throw new Erro(409, 'Já existe um usuário com esse login.');
    const r = run('INSERT INTO usuarios (nome, email, senha_hash, perfil) VALUES (?,?,?,?)', nome, email, hashSenha(String(senha)), perfil);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  app.put('/api/usuarios/:id', soAdmin, (req, res) => {
    const { nome, perfil, ativo, senha } = req.body || {};
    const u = um('SELECT * FROM usuarios WHERE id = ?', req.params.id);
    if (!u) throw new Erro(404, 'Usuário não encontrado.');
    if (Number(req.params.id) === req.usuario.id && (ativo === 0 || perfil === 'usuario')) {
      throw new Erro(400, 'Você não pode desativar ou rebaixar o próprio usuário.');
    }
    run('UPDATE usuarios SET nome = ?, perfil = ?, ativo = ? WHERE id = ?',
      nome ?? u.nome, perfil ?? u.perfil, ativo ?? u.ativo, u.id);
    if (senha) {
      if (String(senha).length < 6) throw new Erro(400, 'A senha deve ter pelo menos 6 caracteres.');
      run('UPDATE usuarios SET senha_hash = ? WHERE id = ?', hashSenha(String(senha)), u.id);
      run('DELETE FROM sessoes WHERE usuario_id = ?', u.id);
    }
    res.json({ ok: true });
  });

  // ---------- Eventos ----------
  const CAMPOS_EVENTO = ['nome', 'tipo', 'cliente_id', 'vendedor_id', 'inicio', 'fim', 'horario', 'pessoas',
    'valor_locacao', 'tem_alimentacao', 'valor_alimentacao_pp', 'cardapio', 'desconto', 'perc_comissao',
    'status_evento', 'obs'];

  function carregarEventos(where = '', ...params) {
    const evs = q(`SELECT e.*, c.nome AS cliente_nome, v.nome AS vendedor_nome
      FROM eventos e JOIN clientes c ON c.id = e.cliente_id
      LEFT JOIN vendedores v ON v.id = e.vendedor_id ${where} ORDER BY e.inicio`, ...params);
    if (!evs.length) return [];
    const ids = evs.map((e) => e.id);
    const marc = ids.map(() => '?').join(',');
    const itens = q(`SELECT ie.*, i.nome AS item_nome FROM itens_evento ie
      JOIN itens_locacao i ON i.id = ie.item_id WHERE ie.evento_id IN (${marc}) ORDER BY i.nome`, ...ids);
    const parcelas = q(`SELECT * FROM parcelas WHERE evento_id IN (${marc}) ORDER BY numero`, ...ids);
    const h = hoje();
    return evs.map((ev) => {
      const it = itens.filter((i) => i.evento_id === ev.id);
      const pa = parcelas.filter((p) => p.evento_id === ev.id).map((p) => ({ ...p, situacao: situacaoParcela(p, h) }));
      return { ...ev, itens: it, parcelas: pa, ...resumoEvento(ev, it, pa) };
    });
  }

  function validarEvento(body, atual = {}) {
    const d = { ...atual };
    for (const c of CAMPOS_EVENTO) if (body[c] !== undefined) d[c] = body[c] === '' ? null : body[c];
    for (const c of ['nome', 'cliente_id', 'inicio']) if (!d[c]) throw new Erro(400, `Campo obrigatório: ${c}`);
    if (!d.fim) d.fim = d.inicio;
    if (d.fim < d.inicio) throw new Erro(400, 'A data de término é anterior à de início.');
    for (const c of ['pessoas', 'valor_locacao', 'valor_alimentacao_pp', 'desconto']) {
      if (d[c] != null && (isNaN(Number(d[c])) || Number(d[c]) < 0)) throw new Erro(400, `Valor inválido em ${c}.`);
    }
    for (const c of ['cliente_id', 'vendedor_id', 'pessoas', 'valor_locacao', 'valor_alimentacao_pp', 'desconto', 'perc_comissao']) {
      if (d[c] != null) d[c] = Number(d[c]);
    }
    d.tem_alimentacao = d.tem_alimentacao && d.tem_alimentacao !== '0' ? 1 : 0;
    if (d.vendedor_id && body.perc_comissao === undefined && atual.vendedor_id !== d.vendedor_id) {
      const v = um('SELECT perc_comissao FROM vendedores WHERE id = ?', d.vendedor_id);
      if (v) d.perc_comissao = v.perc_comissao;
    }
    const out = {};
    for (const c of CAMPOS_EVENTO) if (d[c] !== undefined) out[c] = d[c];
    return out;
  }

  function conflitosData(ev) {
    return q(`SELECT id, nome, inicio, fim FROM eventos
      WHERE id != ? AND status_evento != 'Cancelado' AND inicio <= ? AND fim >= ?`,
    ev.id || 0, ev.fim, ev.inicio);
  }

  function reservado(itemId, inicio, fim, ignorarItemEventoId = 0) {
    return um(`SELECT COALESCE(SUM(ie.quantidade),0) AS qtd FROM itens_evento ie
      JOIN eventos e ON e.id = ie.evento_id
      WHERE ie.item_id = ? AND ie.id != ? AND e.status_evento != 'Cancelado'
        AND e.inicio <= ? AND e.fim >= ?`, itemId, ignorarItemEventoId, fim, inicio).qtd;
  }

  function detalheEvento(id) {
    const [ev] = carregarEventos('WHERE e.id = ?', id);
    if (!ev) throw new Erro(404, 'Evento não encontrado.');
    ev.conflitos = ev.status_evento === 'Cancelado' ? [] : conflitosData(ev);
    ev.itens = ev.itens.map((i) => {
      const est = um('SELECT qtd_estoque FROM itens_locacao WHERE id = ?', i.item_id).qtd_estoque;
      const outros = reservado(i.item_id, ev.inicio, ev.fim, i.id);
      return { ...i, estoque: est, disponivel: est - outros, falta: Math.max(0, i.quantidade - (est - outros)) };
    });
    // Custos ligados ao evento (contas a pagar) e lucro
    ev.custos = fin.listarContasPagar('WHERE cp.evento_id = ?', ev.id);
    ev.total_custos = centavos(ev.custos.reduce((s, c) => s + c.valor, 0));
    const comissaoPaga = um("SELECT valor FROM movimentos_caixa WHERE origem = 'comissao' AND origem_id = ?", ev.id);
    if (ev.comissao) {
      ev.comissao.valor_pago = comissaoPaga ? comissaoPaga.valor : null;
      ev.comissao.forma = ev.comissao_forma;
      if (comissaoPaga && Math.abs(comissaoPaga.valor - ev.comissao.valor) > 0.009) {
        ev.comissao.aviso = `A comissão foi paga com ${comissaoPaga.valor.toFixed(2)}, mas pelo valor atual do evento seria ${ev.comissao.valor.toFixed(2)}.`;
      }
    }
    ev.escala = pessoal.escalaDoEvento(ev);
    const valorComissao = ev.comissao ? (ev.comissao.valor_pago ?? ev.comissao.valor) : 0;
    ev.lucro_previsto = centavos(ev.valor_total - ev.total_custos - valorComissao);
    return ev;
  }

  app.get('/api/eventos', (req, res) => res.json(carregarEventos()));
  app.get('/api/eventos/:id', (req, res) => res.json(detalheEvento(req.params.id)));

  app.post('/api/eventos', (req, res) => {
    const d = validarEvento(req.body || {});
    const ks = Object.keys(d);
    const r = run(`INSERT INTO eventos (${ks.join(',')}) VALUES (${ks.map(() => '?').join(',')})`, ...ks.map((k) => d[k]));
    res.status(201).json(detalheEvento(r.lastInsertRowid));
  });

  app.put('/api/eventos/:id', (req, res) => {
    const atual = um('SELECT * FROM eventos WHERE id = ?', req.params.id);
    if (!atual) throw new Erro(404, 'Evento não encontrado.');
    const d = validarEvento(req.body || {}, atual);
    const ks = Object.keys(d);
    run(`UPDATE eventos SET ${ks.map((k) => `${k} = ?`).join(',')} WHERE id = ?`, ...ks.map((k) => d[k]), atual.id);
    res.json(detalheEvento(atual.id));
  });

  app.delete('/api/eventos/:id', (req, res) => {
    const pagas = um('SELECT COUNT(*) n FROM parcelas WHERE evento_id = ? AND pago_em IS NOT NULL', req.params.id).n;
    if (pagas) throw new Erro(409, 'Evento com pagamentos recebidos não pode ser excluído. Use o status "Cancelado".');
    fin.transacao(() => {
      pessoal.prepararExclusaoEvento(req.params.id);
      run('DELETE FROM eventos WHERE id = ?', req.params.id);
    });
    res.json({ ok: true });
  });

  // Itens alugados no evento
  app.post('/api/eventos/:id/itens', (req, res) => {
    const ev = um('SELECT * FROM eventos WHERE id = ?', req.params.id);
    if (!ev) throw new Erro(404, 'Evento não encontrado.');
    const { item_id, quantidade } = req.body || {};
    const item = um('SELECT * FROM itens_locacao WHERE id = ?', item_id);
    if (!item) throw new Erro(400, 'Item inválido.');
    const qtd = Number(quantidade);
    if (!Number.isInteger(qtd) || qtd <= 0) throw new Erro(400, 'Quantidade inválida.');
    const livre = item.qtd_estoque - reservado(item.id, ev.inicio, ev.fim);
    if (qtd > livre && ev.status_evento !== 'Cancelado') {
      throw new Erro(409, `Só há ${Math.max(0, livre)} unidade(s) de "${item.nome}" disponíveis nessas datas (estoque ${item.qtd_estoque}).`);
    }
    const bruto = req.body.valor_unitario;
    const valor = bruto === undefined || bruto === null || bruto === '' ? item.valor_unitario : Number(bruto);
    if (!(valor >= 0)) throw new Erro(400, 'Valor unitário inválido.');
    run('INSERT INTO itens_evento (evento_id, item_id, quantidade, valor_unitario) VALUES (?,?,?,?)', ev.id, item.id, qtd, centavos(valor));
    res.status(201).json(detalheEvento(ev.id));
  });

  app.put('/api/itens-evento/:id', (req, res) => {
    const ie = um('SELECT * FROM itens_evento WHERE id = ?', req.params.id);
    if (!ie) throw new Erro(404, 'Item não encontrado.');
    const b = req.body || {};
    const qtd = Number(b.quantidade ?? ie.quantidade);
    const valor = Number(b.valor_unitario ?? ie.valor_unitario);
    const avariada = Number(b.qtd_avariada ?? ie.qtd_avariada);
    if (!Number.isInteger(qtd) || qtd <= 0) throw new Erro(400, 'Quantidade inválida.');
    if (!(valor >= 0)) throw new Erro(400, 'Valor unitário inválido.');
    if (!Number.isInteger(avariada) || avariada < 0 || avariada > qtd) throw new Erro(400, 'Quantidade avariada inválida.');
    if (qtd > ie.quantidade) {
      const ev = um('SELECT * FROM eventos WHERE id = ?', ie.evento_id);
      const item = um('SELECT * FROM itens_locacao WHERE id = ?', ie.item_id);
      const livre = item.qtd_estoque - reservado(item.id, ev.inicio, ev.fim, ie.id);
      if (qtd > livre && ev.status_evento !== 'Cancelado') {
        throw new Erro(409, `Só há ${Math.max(0, livre)} unidade(s) de "${item.nome}" disponíveis nessas datas (estoque ${item.qtd_estoque}).`);
      }
    }
    run('UPDATE itens_evento SET quantidade = ?, valor_unitario = ?, qtd_avariada = ? WHERE id = ?', qtd, centavos(valor), avariada, ie.id);
    res.json(detalheEvento(ie.evento_id));
  });

  app.delete('/api/itens-evento/:id', (req, res) => {
    const ie = um('SELECT * FROM itens_evento WHERE id = ?', req.params.id);
    if (!ie) throw new Erro(404, 'Item não encontrado.');
    run('DELETE FROM itens_evento WHERE id = ?', ie.id);
    res.json(detalheEvento(ie.evento_id));
  });

  // Parcelas
  const FORMAS = fin.FORMAS;

  app.post('/api/eventos/:id/parcelas', (req, res) => {
    const ev = um('SELECT id FROM eventos WHERE id = ?', req.params.id);
    if (!ev) throw new Erro(404, 'Evento não encontrado.');
    const { valor, vencimento } = req.body || {};
    if (!(Number(valor) > 0) || !vencimento) throw new Erro(400, 'Informe valor e vencimento.');
    const n = um('SELECT COALESCE(MAX(numero),0)+1 n FROM parcelas WHERE evento_id = ?', ev.id).n;
    run('INSERT INTO parcelas (evento_id, numero, valor, vencimento) VALUES (?,?,?,?)', ev.id, n, centavos(valor), vencimento);
    res.status(201).json(detalheEvento(ev.id));
  });

  app.post('/api/eventos/:id/gerar-parcelas', (req, res) => {
    const [ev] = carregarEventos('WHERE e.id = ?', req.params.id);
    if (!ev) throw new Erro(404, 'Evento não encontrado.');
    if (ev.parcelas.length) throw new Erro(409, 'O evento já tem parcelas. Exclua-as antes de gerar novamente.');
    const n = Number(req.body?.quantidade);
    const venc = req.body?.primeiro_vencimento;
    if (!Number.isInteger(n) || n < 1 || n > 48 || !venc) throw new Erro(400, 'Informe a quantidade (1 a 48) e o 1º vencimento.');
    if (ev.valor_total <= 0) throw new Erro(400, 'O valor total do evento é zero.');
    const ins = db.prepare('INSERT INTO parcelas (evento_id, numero, valor, vencimento) VALUES (?,?,?,?)');
    for (const p of gerarParcelas(ev.valor_total, n, venc)) ins.run(ev.id, p.numero, p.valor, p.vencimento);
    res.status(201).json(detalheEvento(ev.id));
  });

  app.put('/api/parcelas/:id', (req, res) => {
    const p = um('SELECT * FROM parcelas WHERE id = ?', req.params.id);
    if (!p) throw new Erro(404, 'Parcela não encontrada.');
    const b = req.body || {};
    const d = {
      valor: b.valor !== undefined ? centavos(b.valor) : p.valor,
      vencimento: b.vencimento ?? p.vencimento,
      pago_em: b.pago_em !== undefined ? (b.pago_em || null) : p.pago_em,
      forma_pagamento: b.forma_pagamento !== undefined ? (b.forma_pagamento || null) : p.forma_pagamento,
    };
    if (!(d.valor > 0)) throw new Erro(400, 'Valor inválido.');
    if (d.pago_em && !FORMAS.includes(d.forma_pagamento)) throw new Erro(400, 'Informe a forma de pagamento.');
    if (!d.pago_em) { d.forma_pagamento = null; d.conta_id = null; }
    else if (b.conta_id) d.conta_id = fin.validarConta(b.conta_id).id;
    else if (b.forma_pagamento !== undefined && b.forma_pagamento !== p.forma_pagamento) d.conta_id = fin.contaPadrao(d.forma_pagamento);
    else d.conta_id = p.conta_id || fin.contaPadrao(d.forma_pagamento);
    fin.transacao(() => {
      run('UPDATE parcelas SET valor = ?, vencimento = ?, pago_em = ?, forma_pagamento = ?, conta_id = ? WHERE id = ?',
        d.valor, d.vencimento, d.pago_em, d.forma_pagamento, d.conta_id, p.id);
      fin.sincronizarParcela(p.id, req.usuario.id);
    });
    res.json(detalheEvento(p.evento_id));
  });

  app.delete('/api/parcelas/:id', (req, res) => {
    const p = um('SELECT * FROM parcelas WHERE id = ?', req.params.id);
    if (!p) throw new Erro(404, 'Parcela não encontrada.');
    if (p.pago_em) throw new Erro(409, 'Parcela já paga. Desfaça o pagamento antes de excluir.');
    run('DELETE FROM parcelas WHERE id = ?', p.id);
    res.json(detalheEvento(p.evento_id));
  });

  // Comissão
  app.put('/api/eventos/:id/comissao', (req, res) => {
    const ev = detalheEvento(req.params.id);
    if (!ev.comissao) throw new Erro(400, 'Evento sem vendedor.');
    const b = req.body || {};
    const pagoEm = b.pago_em || null;
    let forma = null;
    let conta = null;
    if (pagoEm) {
      if (ev.comissao.situacao === 'Pendente') throw new Erro(409, 'A comissão só é liberada depois que o cliente paga a 1ª parcela.');
      if (ev.comissao.situacao === 'Paga') throw new Erro(409, 'A comissão já está paga.');
      forma = b.forma_pagamento || 'Pix';
      if (!FORMAS.includes(forma)) throw new Erro(400, 'Forma de pagamento inválida.');
      conta = b.conta_id ? fin.validarConta(b.conta_id).id : fin.contaPadrao(forma);
    }
    fin.transacao(() => {
      run('UPDATE eventos SET comissao_paga_em = ?, comissao_forma = ?, comissao_conta_id = ? WHERE id = ?', pagoEm, forma, conta, ev.id);
      fin.sincronizarComissao(ev.id, ev.comissao.valor, req.usuario.id);
    });
    res.json(detalheEvento(ev.id));
  });

  // ---------- Painel ----------
  app.get('/api/painel', (req, res) => {
    const h = hoje();
    const em30 = new Date(Date.parse(h) + 30 * 864e5).toISOString().slice(0, 10);
    const evs = carregarEventos("WHERE e.status_evento != 'Cancelado'");
    const parcelas = evs.flatMap((e) => e.parcelas.map((p) => ({ ...p, evento_nome: e.nome, cliente_nome: e.cliente_nome })));
    const abertas = parcelas.filter((p) => !p.pago_em);
    const soma = (l, f) => centavos(l.reduce((s, x) => s + f(x), 0));
    const atrasadas = abertas.filter((p) => p.vencimento < h);
    const proximas = abertas.filter((p) => p.vencimento >= h && p.vencimento <= em30);
    const comissoes = evs.filter((e) => e.comissao?.situacao === 'Liberada')
      .map((e) => ({ evento_id: e.id, evento_nome: e.nome, vendedor_nome: e.vendedor_nome, valor: e.comissao.valor }));
    const em7 = new Date(Date.parse(h) + 7 * 864e5).toISOString().slice(0, 10);
    const pagarAbertas = fin.listarContasPagar('WHERE cp.pago_em IS NULL');
    const pagarAtrasadas = pagarAbertas.filter((c) => c.vencimento < h);
    const pagarSemana = pagarAbertas.filter((c) => c.vencimento >= h && c.vencimento <= em7);
    const contas = fin.saldos().filter((c) => c.ativo);
    const porStatus = { 'A pagar': 0, Pagando: 0, Pago: 0 };
    for (const e of evs) porStatus[e.status_pagamento]++;
    res.json({
      hoje: h,
      proximos_eventos: evs.filter((e) => e.fim >= h).slice(0, 10)
        .map(({ id, nome, tipo, inicio, fim, pessoas, cliente_nome, status_evento, status_pagamento }) =>
          ({ id, nome, tipo, inicio, fim, pessoas, cliente_nome, status_evento, status_pagamento })),
      parcelas_atrasadas: atrasadas,
      total_atrasado: soma(atrasadas, (p) => p.valor),
      parcelas_proximas: proximas,
      total_proximos_30: soma(proximas, (p) => p.valor),
      comissoes_a_pagar: comissoes,
      total_comissoes: soma(comissoes, (c) => c.valor),
      eventos_por_status_pagamento: porStatus,
      contas_caixa: contas,
      saldo_total: soma(contas, (c) => c.saldo),
      contas_pagar_atrasadas: pagarAtrasadas,
      total_pagar_atrasado: soma(pagarAtrasadas, (c) => c.valor),
      contas_pagar_semana: pagarSemana,
      total_pagar_semana: soma(pagarSemana, (c) => c.valor),
    });
  });

  app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof Erro) return res.status(err.status).json({ erro: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido.' });
    if (String(err.message).includes('FOREIGN KEY')) return res.status(400).json({ erro: 'Referência inválida (cliente, vendedor ou item inexistente).' });
    if (String(err.message).includes('CHECK constraint')) return res.status(400).json({ erro: 'Valor não permitido.' });
    console.error(err);
    res.status(500).json({ erro: 'Erro interno.' });
  });

  return app;
}

if (require.main === module) {
  const db = abrir(process.env.BANCO || path.join(__dirname, '..', 'dados', 'sitio.db'));
  const porta = Number(process.env.PORT) || 3000;
  criarApp(db).listen(porta, () => console.log(`Sistema do sítio rodando em http://localhost:${porta}`));
}

module.exports = { criarApp };
