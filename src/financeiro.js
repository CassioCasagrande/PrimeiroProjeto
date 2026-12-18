// Fase 2: Caixa (entradas, saídas, saldos) e Contas a pagar.
// Todo dinheiro que entra ou sai gera um registro em movimentos_caixa.
// Recebimentos de parcelas, pagamento de comissões e de contas geram o lançamento sozinhos.

const { centavos } = require('./regras');

const FORMAS = ['Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Transferência', 'Boleto', 'Cheque'];
const CATEGORIAS_PAGAR = ['Alimentação', 'Bebidas', 'Pessoal', 'Comissão', 'Manutenção', 'Limpeza',
  'Energia/Água', 'Internet/Telefone', 'Impostos', 'Decoração', 'Outros'];

const dataValida = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

function proximoMes(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

function criarFinanceiro({ db, Erro, hoje }) {
  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const um = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);

  function transacao(fn) {
    db.exec('BEGIN');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  /** Conta usada quando ninguém escolhe: Dinheiro → caixa em dinheiro; o resto → banco. */
  function contaPadrao(forma) {
    const tipo = forma === 'Dinheiro' ? 'Dinheiro' : 'Banco';
    const c = um('SELECT id FROM contas_caixa WHERE ativo = 1 AND tipo = ? ORDER BY id', tipo)
      || um('SELECT id FROM contas_caixa WHERE ativo = 1 ORDER BY id');
    if (!c) throw new Erro(400, 'Cadastre uma conta de caixa ativa.');
    return c.id;
  }

  function validarConta(id) {
    const c = um('SELECT * FROM contas_caixa WHERE id = ?', id);
    if (!c) throw new Erro(400, 'Conta de caixa inválida.');
    return c;
  }

  /** Apaga e recria o lançamento ligado a uma origem (parcela, conta, comissão). */
  function lancar(origem, origemId, mov, usuarioId) {
    run('DELETE FROM movimentos_caixa WHERE origem = ? AND origem_id = ?', origem, origemId);
    if (!mov || !(mov.valor > 0)) return;
    run(`INSERT INTO movimentos_caixa (data, tipo, conta_id, valor, categoria, descricao, forma_pagamento,
      origem, origem_id, evento_id, usuario_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    mov.data, mov.tipo, mov.conta_id, centavos(mov.valor), mov.categoria, mov.descricao,
    mov.forma_pagamento ?? null, origem, origemId, mov.evento_id ?? null, usuarioId ?? null);
  }

  function sincronizarParcela(id, usuarioId) {
    const p = um(`SELECT p.*, e.nome AS evento_nome FROM parcelas p JOIN eventos e ON e.id = p.evento_id
      WHERE p.id = ?`, id);
    if (!p) return;
    lancar('parcela', p.id, p.pago_em && {
      data: p.pago_em, tipo: 'Entrada', conta_id: p.conta_id || contaPadrao(p.forma_pagamento),
      valor: p.valor, categoria: 'Recebimento de evento', forma_pagamento: p.forma_pagamento,
      descricao: `Parcela ${p.numero} — ${p.evento_nome}`, evento_id: p.evento_id,
    }, usuarioId);
  }

  /** valor = valor da comissão no momento do pagamento */
  function sincronizarComissao(eventoId, valor, usuarioId) {
    const e = um(`SELECT e.*, v.nome AS vendedor_nome FROM eventos e
      LEFT JOIN vendedores v ON v.id = e.vendedor_id WHERE e.id = ?`, eventoId);
    lancar('comissao', eventoId, e.comissao_paga_em && {
      data: e.comissao_paga_em, tipo: 'Saída', conta_id: e.comissao_conta_id || contaPadrao(e.comissao_forma),
      valor, categoria: 'Comissão', forma_pagamento: e.comissao_forma,
      descricao: `Comissão ${e.vendedor_nome || ''} — ${e.nome}`, evento_id: e.id,
    }, usuarioId);
  }

  function sincronizarContaPagar(id, usuarioId) {
    const c = um('SELECT * FROM contas_pagar WHERE id = ?', id);
    if (!c) return;
    lancar('conta_pagar', c.id, c.pago_em && {
      data: c.pago_em, tipo: 'Saída', conta_id: c.conta_id || contaPadrao(c.forma_pagamento),
      valor: c.valor, categoria: c.categoria, forma_pagamento: c.forma_pagamento,
      descricao: c.favorecido ? `${c.descricao} — ${c.favorecido}` : c.descricao, evento_id: c.evento_id,
    }, usuarioId);
  }

  /** Lançamentos de parcelas pagas antes da Fase 2 existir. */
  function completarLancamentosAntigos() {
    const parcelas = q(`SELECT p.id FROM parcelas p WHERE p.pago_em IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM movimentos_caixa m WHERE m.origem = 'parcela' AND m.origem_id = p.id)`);
    for (const p of parcelas) sincronizarParcela(p.id);
  }

  function saldos() {
    return q(`SELECT c.*, c.saldo_inicial
        + COALESCE((SELECT SUM(CASE WHEN m.tipo = 'Entrada' THEN m.valor ELSE -m.valor END)
                    FROM movimentos_caixa m WHERE m.conta_id = c.id), 0) AS saldo
      FROM contas_caixa c ORDER BY c.id`).map((c) => ({ ...c, saldo: centavos(c.saldo) }));
  }

  function situacaoConta(c, h) {
    if (c.pago_em) return 'Paga';
    return c.vencimento < h ? 'Atrasada' : 'Em aberto';
  }

  function listarContasPagar(where = '', ...params) {
    const h = hoje();
    return q(`SELECT cp.*, e.nome AS evento_nome, cc.nome AS conta_nome, f.nome AS funcionario_nome FROM contas_pagar cp
      LEFT JOIN eventos e ON e.id = cp.evento_id LEFT JOIN contas_caixa cc ON cc.id = cp.conta_id
      LEFT JOIN funcionarios f ON f.id = cp.funcionario_id
      ${where} ORDER BY cp.vencimento, cp.id`, ...params).map((c) => ({ ...c, situacao: situacaoConta(c, h) }));
  }

  function validarContaPagar(body, atual = {}) {
    const campos = ['descricao', 'favorecido', 'categoria', 'evento_id', 'valor', 'vencimento', 'recorrente', 'obs'];
    const d = {};
    for (const k of campos) d[k] = body[k] !== undefined ? (body[k] === '' ? null : body[k]) : (atual[k] ?? null);
    if (!d.descricao) throw new Erro(400, 'Informe a descrição.');
    d.valor = centavos(d.valor);
    if (!(d.valor > 0)) throw new Erro(400, 'Informe um valor maior que zero.');
    if (!dataValida(d.vencimento)) throw new Erro(400, 'Informe a data de vencimento.');
    if (!CATEGORIAS_PAGAR.includes(d.categoria)) d.categoria = 'Outros';
    d.evento_id = d.evento_id ? Number(d.evento_id) : null;
    if (d.evento_id && !um('SELECT id FROM eventos WHERE id = ?', d.evento_id)) throw new Erro(400, 'Evento inválido.');
    d.recorrente = d.recorrente && d.recorrente !== '0' ? 1 : 0;
    return d;
  }

  /**
   * Marca uma conta como paga e lança a saída no caixa. Deve ser chamada dentro de transacao().
   * Retorna o id da conta do mês seguinte, se for mensal e ela tiver sido criada.
   */
  function pagarConta(id, { pago_em, forma_pagamento, conta_id }, usuarioId) {
    const c = um('SELECT * FROM contas_pagar WHERE id = ?', id);
    if (!c) throw new Erro(404, 'Conta não encontrada.');
    if (c.pago_em) throw new Erro(409, `A conta "${c.descricao}" já está paga.`);
    if (!dataValida(pago_em)) throw new Erro(400, 'Informe a data do pagamento.');
    if (!FORMAS.includes(forma_pagamento)) throw new Erro(400, 'Informe a forma de pagamento.');
    const conta = conta_id ? validarConta(conta_id).id : contaPadrao(forma_pagamento);
    run('UPDATE contas_pagar SET pago_em = ?, forma_pagamento = ?, conta_id = ? WHERE id = ?', pago_em, forma_pagamento, conta, c.id);
    sincronizarContaPagar(c.id, usuarioId);
    // Conta mensal: cria a do mês seguinte (se ainda não existir)
    if (!c.recorrente) return null;
    const venc = proximoMes(c.vencimento);
    const existe = um(`SELECT id FROM contas_pagar WHERE descricao = ? AND COALESCE(favorecido,'') = COALESCE(?,'')
      AND vencimento = ?`, c.descricao, c.favorecido, venc);
    if (existe) return null;
    const r = run(`INSERT INTO contas_pagar (descricao, favorecido, categoria, valor, vencimento, recorrente, obs)
      VALUES (?,?,?,?,?,1,?)`, c.descricao, c.favorecido, c.categoria, c.valor, venc, c.obs);
    return Number(r.lastInsertRowid);
  }

  function rotas(app) {
    // ----- Contas do caixa -----
    app.get('/api/contas-caixa', (req, res) => res.json(saldos()));
    app.post('/api/contas-caixa', (req, res) => {
      const { nome, tipo = 'Banco', saldo_inicial = 0, ativo = 1 } = req.body || {};
      if (!nome) throw new Erro(400, 'Informe o nome da conta.');
      const r = run('INSERT INTO contas_caixa (nome, tipo, saldo_inicial, ativo) VALUES (?,?,?,?)',
        nome, tipo, centavos(saldo_inicial), ativo ? 1 : 0);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    });
    app.put('/api/contas-caixa/:id', (req, res) => {
      const c = validarConta(req.params.id);
      const b = req.body || {};
      run('UPDATE contas_caixa SET nome = ?, tipo = ?, saldo_inicial = ?, ativo = ? WHERE id = ?',
        b.nome || c.nome, b.tipo || c.tipo, centavos(b.saldo_inicial ?? c.saldo_inicial),
        b.ativo !== undefined ? (b.ativo && b.ativo !== '0' ? 1 : 0) : c.ativo, c.id);
      res.json({ ok: true });
    });
    app.delete('/api/contas-caixa/:id', (req, res) => {
      const usada = um('SELECT COUNT(*) n FROM movimentos_caixa WHERE conta_id = ?', req.params.id).n
        + um('SELECT COUNT(*) n FROM contas_pagar WHERE conta_id = ?', req.params.id).n
        + um('SELECT COUNT(*) n FROM parcelas WHERE conta_id = ?', req.params.id).n;
      if (usada) throw new Erro(409, 'Conta com lançamentos não pode ser excluída. Marque como inativa.');
      run('DELETE FROM contas_caixa WHERE id = ?', req.params.id);
      res.json({ ok: true });
    });

    // ----- Movimentos -----
    app.get('/api/caixa', (req, res) => {
      const h = hoje();
      const de = dataValida(req.query.de) ? req.query.de : h.slice(0, 8) + '01';
      const ate = dataValida(req.query.ate) ? req.query.ate : h;
      const contaId = req.query.conta_id ? Number(req.query.conta_id) : null;
      const filtroConta = contaId ? 'AND m.conta_id = ?' : '';
      const pc = contaId ? [contaId] : [];

      const inicial = um(`SELECT COALESCE(SUM(saldo_inicial),0) v FROM contas_caixa ${contaId ? 'WHERE id = ?' : ''}`, ...pc).v;
      const antes = um(`SELECT COALESCE(SUM(CASE WHEN m.tipo='Entrada' THEN m.valor ELSE -m.valor END),0) v
        FROM movimentos_caixa m WHERE m.data < ? ${filtroConta}`, de, ...pc).v;
      const movimentos = q(`SELECT m.*, c.nome AS conta_nome, e.nome AS evento_nome, u.nome AS usuario_nome
        FROM movimentos_caixa m JOIN contas_caixa c ON c.id = m.conta_id
        LEFT JOIN eventos e ON e.id = m.evento_id LEFT JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.data BETWEEN ? AND ? ${filtroConta} ORDER BY m.data, m.id`, de, ate, ...pc);

      const entradas = centavos(movimentos.filter((m) => m.tipo === 'Entrada').reduce((s, m) => s + m.valor, 0));
      const saidas = centavos(movimentos.filter((m) => m.tipo === 'Saída').reduce((s, m) => s + m.valor, 0));
      const saldo_anterior = centavos(inicial + antes);
      // Transferências entre contas não são receita nem despesa
      const porCategoria = {};
      for (const m of movimentos) {
        if (m.origem === 'transferencia') continue;
        const k = `${m.tipo}|${m.categoria || 'Sem categoria'}`;
        porCategoria[k] = centavos((porCategoria[k] || 0) + m.valor);
      }
      res.json({
        de, ate, conta_id: contaId, contas: saldos(), movimentos,
        saldo_anterior, entradas, saidas, saldo_final: centavos(saldo_anterior + entradas - saidas),
        por_categoria: Object.entries(porCategoria).map(([k, valor]) => {
          const [tipo, categoria] = k.split('|');
          return { tipo, categoria, valor };
        }).sort((a, b) => b.valor - a.valor),
      });
    });

    app.post('/api/caixa/lancamento', (req, res) => {
      const { tipo, data, conta_id, valor, categoria, descricao, forma_pagamento } = req.body || {};
      if (!['Entrada', 'Saída'].includes(tipo)) throw new Erro(400, 'Tipo inválido.');
      if (!dataValida(data)) throw new Erro(400, 'Informe a data.');
      validarConta(conta_id);
      if (!(Number(valor) > 0)) throw new Erro(400, 'Informe um valor maior que zero.');
      if (!descricao) throw new Erro(400, 'Informe a descrição.');
      const r = run(`INSERT INTO movimentos_caixa (data, tipo, conta_id, valor, categoria, descricao, forma_pagamento, origem, usuario_id)
        VALUES (?,?,?,?,?,?,?,'avulso',?)`, data, tipo, Number(conta_id), centavos(valor), categoria || 'Outros', descricao,
      forma_pagamento || null, req.usuario.id);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    });

    app.post('/api/caixa/transferencia', (req, res) => {
      const { data, de_conta_id, para_conta_id, valor, descricao } = req.body || {};
      if (!dataValida(data)) throw new Erro(400, 'Informe a data.');
      const de = validarConta(de_conta_id);
      const para = validarConta(para_conta_id);
      if (de.id === para.id) throw new Erro(400, 'Escolha contas diferentes.');
      if (!(Number(valor) > 0)) throw new Erro(400, 'Informe um valor maior que zero.');
      const desc = descricao || `Transferência ${de.nome} → ${para.nome}`;
      transacao(() => {
        const ins = db.prepare(`INSERT INTO movimentos_caixa (data, tipo, conta_id, valor, categoria, descricao, origem, usuario_id)
          VALUES (?,?,?,?,'Transferência',?,'transferencia',?)`);
        const s = ins.run(data, 'Saída', de.id, centavos(valor), desc, req.usuario.id);
        const e = ins.run(data, 'Entrada', para.id, centavos(valor), desc, req.usuario.id);
        run('UPDATE movimentos_caixa SET origem_id = ? WHERE id IN (?, ?)', s.lastInsertRowid, s.lastInsertRowid, e.lastInsertRowid);
      });
      res.status(201).json({ ok: true });
    });

    app.delete('/api/caixa/:id', (req, res) => {
      const m = um('SELECT * FROM movimentos_caixa WHERE id = ?', req.params.id);
      if (!m) throw new Erro(404, 'Lançamento não encontrado.');
      const ondeDesfazer = { parcela: 'no evento (desfazer o pagamento da parcela)', comissao: 'no evento (desfazer o pagamento da comissão)', conta_pagar: 'em Contas a pagar (desfazer o pagamento)' };
      if (ondeDesfazer[m.origem]) throw new Erro(409, `Este lançamento é automático. Desfaça ${ondeDesfazer[m.origem]}.`);
      if (m.origem === 'transferencia') run("DELETE FROM movimentos_caixa WHERE origem = 'transferencia' AND origem_id = ?", m.origem_id);
      else run('DELETE FROM movimentos_caixa WHERE id = ?', m.id);
      res.json({ ok: true });
    });

    // ----- Contas a pagar -----
    app.get('/api/contas-pagar', (req, res) => res.json(listarContasPagar()));

    app.post('/api/contas-pagar', (req, res) => {
      const d = validarContaPagar(req.body || {});
      const r = run(`INSERT INTO contas_pagar (descricao, favorecido, categoria, evento_id, valor, vencimento, recorrente, obs)
        VALUES (?,?,?,?,?,?,?,?)`, d.descricao, d.favorecido, d.categoria, d.evento_id, d.valor, d.vencimento, d.recorrente, d.obs);
      res.status(201).json(listarContasPagar('WHERE cp.id = ?', r.lastInsertRowid)[0]);
    });

    app.put('/api/contas-pagar/:id', (req, res) => {
      const atual = um('SELECT * FROM contas_pagar WHERE id = ?', req.params.id);
      if (!atual) throw new Erro(404, 'Conta não encontrada.');
      const d = validarContaPagar(req.body || {}, atual);
      if (atual.origem === 'escala' && (d.valor !== atual.valor || d.evento_id !== atual.evento_id)) {
        throw new Erro(409, 'Esta diária vem da escala do evento. Altere o valor pela escala, na tela do evento.');
      }
      transacao(() => {
        run(`UPDATE contas_pagar SET descricao=?, favorecido=?, categoria=?, evento_id=?, valor=?, vencimento=?, recorrente=?, obs=?
          WHERE id = ?`, d.descricao, d.favorecido, d.categoria, d.evento_id, d.valor, d.vencimento, d.recorrente, d.obs, atual.id);
        if (atual.pago_em) sincronizarContaPagar(atual.id, req.usuario.id);
      });
      res.json(listarContasPagar('WHERE cp.id = ?', atual.id)[0]);
    });

    app.delete('/api/contas-pagar/:id', (req, res) => {
      const c = um('SELECT * FROM contas_pagar WHERE id = ?', req.params.id);
      if (!c) throw new Erro(404, 'Conta não encontrada.');
      if (c.pago_em) throw new Erro(409, 'Conta já paga. Desfaça o pagamento antes de excluir.');
      if (c.origem === 'escala') throw new Erro(409, 'Esta diária vem da escala do evento. Remova o funcionário da escala, na tela do evento.');
      run('DELETE FROM contas_pagar WHERE id = ?', c.id);
      res.json({ ok: true });
    });

    app.post('/api/contas-pagar/:id/pagar', (req, res) => {
      const proxima = transacao(() => pagarConta(req.params.id, req.body || {}, req.usuario.id));
      res.json({ ...listarContasPagar('WHERE cp.id = ?', req.params.id)[0], proxima_id: proxima });
    });

    app.post('/api/contas-pagar/:id/desfazer', (req, res) => {
      const c = um('SELECT * FROM contas_pagar WHERE id = ?', req.params.id);
      if (!c) throw new Erro(404, 'Conta não encontrada.');
      transacao(() => {
        run('UPDATE contas_pagar SET pago_em = NULL, forma_pagamento = NULL, conta_id = NULL WHERE id = ?', c.id);
        sincronizarContaPagar(c.id, req.usuario.id);
      });
      res.json(listarContasPagar('WHERE cp.id = ?', c.id)[0]);
    });
  }

  return {
    rotas, transacao, pagarConta, dataValida, contaPadrao, validarConta, saldos, listarContasPagar,
    sincronizarParcela, sincronizarComissao, completarLancamentosAntigos, FORMAS, CATEGORIAS_PAGAR,
  };
}

module.exports = { criarFinanceiro, proximoMes };
