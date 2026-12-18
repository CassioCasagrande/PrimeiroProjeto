// Fase 3: Funcionários (fixos e diaristas), escala por evento e salários.
// Cada dia de escala com valor vira uma conta a pagar (categoria Pessoal) ligada ao evento,
// e por isso entra sozinho nos custos e no lucro do evento.

const { centavos } = require('./regras');

const FUNCOES = ['Cozinheira', 'Auxiliar de cozinha', 'Garçom', 'Copeira', 'Limpeza', 'Segurança',
  'Caseiro', 'Recepção', 'Monitor', 'Manutenção', 'Outro'];

const dataBR = (iso) => iso.split('-').reverse().join('/');

function criarPessoal({ db, Erro, hoje, fin }) {
  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const um = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);

  // ---------- Funcionários ----------
  function validarFuncionario(body, atual = {}) {
    const campos = ['nome', 'cpf', 'telefone', 'funcao', 'vinculo', 'salario', 'dia_pagamento', 'valor_diaria', 'pix', 'ativo', 'obs'];
    const d = {};
    for (const k of campos) d[k] = body[k] !== undefined ? (body[k] === '' ? null : body[k]) : (atual[k] ?? null);
    if (!d.nome) throw new Erro(400, 'Informe o nome.');
    if (!FUNCOES.includes(d.funcao)) d.funcao = 'Outro';
    if (!d.vinculo) d.vinculo = 'Diarista';
    if (!['Fixo', 'Diarista'].includes(d.vinculo)) throw new Erro(400, 'Vínculo deve ser Fixo ou Diarista.');
    d.salario = centavos(d.salario);
    d.valor_diaria = centavos(d.valor_diaria);
    if (d.salario < 0 || d.valor_diaria < 0) throw new Erro(400, 'Valores não podem ser negativos.');
    d.dia_pagamento = Number(d.dia_pagamento ?? 5);
    if (!Number.isInteger(d.dia_pagamento) || d.dia_pagamento < 1 || d.dia_pagamento > 31) throw new Erro(400, 'Dia de pagamento deve ser de 1 a 31.');
    d.ativo = d.ativo === null || d.ativo === undefined ? 1 : (d.ativo && d.ativo !== '0' ? 1 : 0);
    if (d.vinculo === 'Diarista') d.salario = 0;
    return d;
  }

  function listarFuncionarios() {
    return q(`SELECT f.*,
        COALESCE((SELECT SUM(valor) FROM contas_pagar WHERE funcionario_id = f.id AND pago_em IS NULL), 0) AS a_pagar,
        (SELECT COUNT(*) FROM escalas WHERE funcionario_id = f.id) AS dias_trabalhados
      FROM funcionarios f ORDER BY f.ativo DESC, f.nome`).map((f) => ({ ...f, a_pagar: centavos(f.a_pagar) }));
  }

  function detalheFuncionario(id) {
    const f = um('SELECT * FROM funcionarios WHERE id = ?', id);
    if (!f) throw new Erro(404, 'Funcionário não encontrado.');
    f.escalas = q(`SELECT s.*, e.nome AS evento_nome, cp.pago_em FROM escalas s
      JOIN eventos e ON e.id = s.evento_id LEFT JOIN contas_pagar cp ON cp.id = s.conta_pagar_id
      WHERE s.funcionario_id = ? ORDER BY s.data DESC`, f.id);
    f.contas = fin.listarContasPagar('WHERE cp.funcionario_id = ?', f.id);
    f.total_pago = centavos(f.contas.filter((c) => c.pago_em).reduce((s, c) => s + c.valor, 0));
    f.total_a_pagar = centavos(f.contas.filter((c) => !c.pago_em).reduce((s, c) => s + c.valor, 0));
    return f;
  }

  // ---------- Escala ----------
  /** Cria, atualiza ou remove a conta a pagar (diária) de uma linha da escala. */
  function sincronizarEscala(id) {
    const s = um(`SELECT s.*, f.nome AS funcionario_nome, e.nome AS evento_nome FROM escalas s
      JOIN funcionarios f ON f.id = s.funcionario_id JOIN eventos e ON e.id = s.evento_id WHERE s.id = ?`, id);
    const conta = s.conta_pagar_id ? um('SELECT * FROM contas_pagar WHERE id = ?', s.conta_pagar_id) : null;
    const deveCobrar = s.presente !== 0 && s.valor > 0;

    if (!deveCobrar) {
      if (conta) {
        if (conta.pago_em) throw new Erro(409, `A diária de ${s.funcionario_nome} em ${dataBR(s.data)} já foi paga. Desfaça o pagamento antes.`);
        run('DELETE FROM contas_pagar WHERE id = ?', conta.id);
        run('UPDATE escalas SET conta_pagar_id = NULL WHERE id = ?', s.id);
      }
      return;
    }
    const descricao = `Diária ${s.funcao || ''} — ${s.evento_nome} (${dataBR(s.data)})`.replace('  ', ' ');
    if (conta) {
      if (conta.pago_em && Math.abs(conta.valor - s.valor) > 0.009) {
        throw new Erro(409, `A diária de ${s.funcionario_nome} em ${dataBR(s.data)} já foi paga. Desfaça o pagamento para mudar o valor.`);
      }
      run(`UPDATE contas_pagar SET descricao = ?, favorecido = ?, valor = ?, vencimento = ?, evento_id = ?, funcionario_id = ?
        WHERE id = ?`, descricao, s.funcionario_nome, s.valor, s.data, s.evento_id, s.funcionario_id, conta.id);
      return;
    }
    const r = run(`INSERT INTO contas_pagar (descricao, favorecido, categoria, evento_id, valor, vencimento, funcionario_id, origem, origem_id)
      VALUES (?,?,'Pessoal',?,?,?,?,'escala',?)`, descricao, s.funcionario_nome, s.evento_id, s.valor, s.data, s.funcionario_id, s.id);
    run('UPDATE escalas SET conta_pagar_id = ? WHERE id = ?', r.lastInsertRowid, s.id);
  }

  function removerEscala(id) {
    const s = um('SELECT * FROM escalas WHERE id = ?', id);
    if (!s) throw new Erro(404, 'Linha da escala não encontrada.');
    if (s.conta_pagar_id) {
      const c = um('SELECT * FROM contas_pagar WHERE id = ?', s.conta_pagar_id);
      if (c?.pago_em) throw new Erro(409, 'Esta diária já foi paga. Desfaça o pagamento antes de remover.');
      run('DELETE FROM contas_pagar WHERE id = ?', s.conta_pagar_id);
    }
    run('DELETE FROM escalas WHERE id = ?', s.id);
    return s;
  }

  /** Escala do evento, com aviso quando a pessoa também está em outro evento no mesmo dia. */
  function escalaDoEvento(evento) {
    return q(`SELECT s.*, f.nome AS funcionario_nome, f.vinculo, cp.pago_em, cp.forma_pagamento,
        (SELECT GROUP_CONCAT(e2.nome, ', ') FROM escalas s2 JOIN eventos e2 ON e2.id = s2.evento_id
          WHERE s2.funcionario_id = s.funcionario_id AND s2.data = s.data AND s2.evento_id != s.evento_id
            AND e2.status_evento != 'Cancelado') AS outro_evento
      FROM escalas s JOIN funcionarios f ON f.id = s.funcionario_id
      LEFT JOIN contas_pagar cp ON cp.id = s.conta_pagar_id
      WHERE s.evento_id = ? ORDER BY s.data, f.nome`, evento.id).map((s) => ({
      ...s, fora_do_periodo: s.data < evento.inicio || s.data > evento.fim,
    }));
  }

  /** Antes de excluir um evento: apaga as diárias não pagas; impede se alguma já foi paga. */
  function prepararExclusaoEvento(eventoId) {
    const pagas = um(`SELECT COUNT(*) n FROM escalas s JOIN contas_pagar cp ON cp.id = s.conta_pagar_id
      WHERE s.evento_id = ? AND cp.pago_em IS NOT NULL`, eventoId).n;
    if (pagas) throw new Erro(409, 'Este evento tem diárias de funcionários já pagas. Use o status "Cancelado".');
    run("DELETE FROM contas_pagar WHERE origem = 'escala' AND origem_id IN (SELECT id FROM escalas WHERE evento_id = ?)", eventoId);
  }

  // ---------- Salários ----------
  function gerarSalarios(competencia) {
    if (!/^\d{4}-\d{2}$/.test(competencia)) throw new Erro(400, 'Informe o mês (AAAA-MM).');
    const [a, m] = competencia.split('-').map(Number);
    const fixos = q("SELECT * FROM funcionarios WHERE ativo = 1 AND vinculo = 'Fixo' AND salario > 0 ORDER BY nome");
    const criadas = [];
    let jaExistiam = 0;
    for (const f of fixos) {
      if (um("SELECT id FROM contas_pagar WHERE origem = 'salario' AND funcionario_id = ? AND competencia = ?", f.id, competencia)) {
        jaExistiam++;
        continue;
      }
      // Salário do mês é pago no dia combinado do mês seguinte
      const ultimoDia = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
      const venc = new Date(Date.UTC(a, m, Math.min(f.dia_pagamento, ultimoDia))).toISOString().slice(0, 10);
      const r = run(`INSERT INTO contas_pagar (descricao, favorecido, categoria, valor, vencimento, funcionario_id, origem, competencia)
        VALUES (?,?,'Pessoal',?,?,?,'salario',?)`, `Salário ${String(m).padStart(2, '0')}/${a}`, f.nome, f.salario, venc, f.id, competencia);
      criadas.push(Number(r.lastInsertRowid));
    }
    return { criadas: criadas.length, ja_existiam: jaExistiam, sem_salario: fixos.length === 0 };
  }

  function rotas(app) {
    app.get('/api/funcionarios', (req, res) => res.json(listarFuncionarios()));
    app.get('/api/funcionarios/:id', (req, res) => res.json(detalheFuncionario(req.params.id)));

    app.post('/api/funcionarios', (req, res) => {
      const d = validarFuncionario(req.body || {});
      const ks = Object.keys(d);
      const r = run(`INSERT INTO funcionarios (${ks.join(',')}) VALUES (${ks.map(() => '?').join(',')})`, ...ks.map((k) => d[k]));
      res.status(201).json(detalheFuncionario(r.lastInsertRowid));
    });

    app.put('/api/funcionarios/:id', (req, res) => {
      const atual = um('SELECT * FROM funcionarios WHERE id = ?', req.params.id);
      if (!atual) throw new Erro(404, 'Funcionário não encontrado.');
      const d = validarFuncionario(req.body || {}, atual);
      const ks = Object.keys(d);
      fin.transacao(() => {
        run(`UPDATE funcionarios SET ${ks.map((k) => `${k} = ?`).join(',')} WHERE id = ?`, ...ks.map((k) => d[k]), atual.id);
        if (d.nome !== atual.nome) {
          run('UPDATE contas_pagar SET favorecido = ? WHERE funcionario_id = ? AND pago_em IS NULL', d.nome, atual.id);
        }
      });
      res.json(detalheFuncionario(atual.id));
    });

    app.delete('/api/funcionarios/:id', (req, res) => {
      const usado = um('SELECT COUNT(*) n FROM escalas WHERE funcionario_id = ?', req.params.id).n
        + um('SELECT COUNT(*) n FROM contas_pagar WHERE funcionario_id = ?', req.params.id).n;
      if (usado) throw new Erro(409, 'Funcionário com escalas ou pagamentos não pode ser excluído. Marque como inativo.');
      run('DELETE FROM funcionarios WHERE id = ?', req.params.id);
      res.json({ ok: true });
    });

    // Paga várias contas do funcionário de uma vez (ex.: todas as diárias de um retiro)
    app.post('/api/funcionarios/:id/pagar', (req, res) => {
      const f = um('SELECT * FROM funcionarios WHERE id = ?', req.params.id);
      if (!f) throw new Erro(404, 'Funcionário não encontrado.');
      const ids = (req.body?.ids || []).map(Number);
      if (!ids.length) throw new Erro(400, 'Selecione o que será pago.');
      fin.transacao(() => {
        for (const id of ids) {
          const c = um('SELECT funcionario_id FROM contas_pagar WHERE id = ?', id);
          if (!c || c.funcionario_id !== f.id) throw new Erro(400, 'Conta não pertence a este funcionário.');
          fin.pagarConta(id, req.body, req.usuario.id);
        }
      });
      res.json(detalheFuncionario(f.id));
    });

    app.post('/api/salarios/gerar', (req, res) => {
      const r = fin.transacao(() => gerarSalarios(String(req.body?.competencia || '')));
      res.status(201).json(r);
    });

    // ----- Escala do evento -----
    app.post('/api/eventos/:id/escala', (req, res) => {
      const ev = um('SELECT * FROM eventos WHERE id = ?', req.params.id);
      if (!ev) throw new Erro(404, 'Evento não encontrado.');
      const b = req.body || {};
      const f = um('SELECT * FROM funcionarios WHERE id = ?', b.funcionario_id);
      if (!f) throw new Erro(400, 'Escolha o funcionário.');
      const datas = [...new Set(Array.isArray(b.datas) ? b.datas : [b.data])].filter(Boolean);
      if (!datas.length || !datas.every(fin.dataValida)) throw new Erro(400, 'Informe a(s) data(s).');
      const valor = b.valor === undefined || b.valor === '' || b.valor === null ? f.valor_diaria : centavos(b.valor);
      if (!(valor >= 0)) throw new Erro(400, 'Valor inválido.');
      const funcao = FUNCOES.includes(b.funcao) ? b.funcao : f.funcao;
      fin.transacao(() => {
        for (const data of datas) {
          if (um('SELECT id FROM escalas WHERE evento_id = ? AND funcionario_id = ? AND data = ?', ev.id, f.id, data)) {
            throw new Erro(409, `${f.nome} já está na escala de ${dataBR(data)}.`);
          }
          const r = run('INSERT INTO escalas (evento_id, funcionario_id, data, funcao, valor) VALUES (?,?,?,?,?)', ev.id, f.id, data, funcao, valor);
          sincronizarEscala(r.lastInsertRowid);
        }
      });
      res.status(201).json({ ok: true });
    });

    app.put('/api/escalas/:id', (req, res) => {
      const s = um('SELECT * FROM escalas WHERE id = ?', req.params.id);
      if (!s) throw new Erro(404, 'Linha da escala não encontrada.');
      const b = req.body || {};
      const valor = b.valor !== undefined ? centavos(b.valor) : s.valor;
      if (!(valor >= 0)) throw new Erro(400, 'Valor inválido.');
      const presente = b.presente !== undefined ? (b.presente === null || b.presente === '' ? null : (Number(b.presente) ? 1 : 0)) : s.presente;
      const funcao = b.funcao !== undefined && FUNCOES.includes(b.funcao) ? b.funcao : s.funcao;
      fin.transacao(() => {
        run('UPDATE escalas SET valor = ?, presente = ?, funcao = ? WHERE id = ?', valor, presente, funcao, s.id);
        sincronizarEscala(s.id);
      });
      res.json({ ok: true });
    });

    app.delete('/api/escalas/:id', (req, res) => {
      fin.transacao(() => removerEscala(req.params.id));
      res.json({ ok: true });
    });
  }

  return { rotas, escalaDoEvento, prepararExclusaoEvento, gerarSalarios, FUNCOES };
}

module.exports = { criarPessoal, FUNCOES };
