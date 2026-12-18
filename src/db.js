const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const { hashSenha } = require('./auth');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL DEFAULT 'usuario' CHECK (perfil IN ('admin','usuario')),
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'Pessoa física',
  documento TEXT, telefone TEXT, email TEXT, endereco TEXT, responsavel TEXT, obs TEXT
);
CREATE TABLE IF NOT EXISTS vendedores (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  telefone TEXT,
  perc_comissao REAL NOT NULL DEFAULT 20,
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS itens_locacao (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  qtd_estoque INTEGER NOT NULL DEFAULT 0,
  valor_unitario REAL NOT NULL DEFAULT 0,
  valor_reposicao REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'Outro',
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  vendedor_id INTEGER REFERENCES vendedores(id),
  inicio TEXT NOT NULL,
  fim TEXT NOT NULL,
  horario TEXT,
  pessoas INTEGER NOT NULL DEFAULT 0,
  valor_locacao REAL NOT NULL DEFAULT 0,
  tem_alimentacao INTEGER NOT NULL DEFAULT 0,
  valor_alimentacao_pp REAL NOT NULL DEFAULT 0,
  cardapio TEXT,
  desconto REAL NOT NULL DEFAULT 0,
  perc_comissao REAL NOT NULL DEFAULT 20,
  comissao_paga_em TEXT,
  status_evento TEXT NOT NULL DEFAULT 'Orçamento'
    CHECK (status_evento IN ('Orçamento','Confirmado','Realizado','Cancelado')),
  obs TEXT
);
CREATE TABLE IF NOT EXISTS itens_evento (
  id INTEGER PRIMARY KEY,
  evento_id INTEGER NOT NULL REFERENCES eventos(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES itens_locacao(id),
  quantidade INTEGER NOT NULL,
  valor_unitario REAL NOT NULL DEFAULT 0,
  qtd_avariada INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS parcelas (
  id INTEGER PRIMARY KEY,
  evento_id INTEGER NOT NULL REFERENCES eventos(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  valor REAL NOT NULL,
  vencimento TEXT NOT NULL,
  pago_em TEXT,
  forma_pagamento TEXT
);
CREATE TABLE IF NOT EXISTS contas_caixa (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'Banco' CHECK (tipo IN ('Dinheiro','Banco')),
  saldo_inicial REAL NOT NULL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS contas_pagar (
  id INTEGER PRIMARY KEY,
  descricao TEXT NOT NULL,
  favorecido TEXT,
  categoria TEXT NOT NULL DEFAULT 'Outros',
  evento_id INTEGER REFERENCES eventos(id) ON DELETE SET NULL,
  valor REAL NOT NULL,
  vencimento TEXT NOT NULL,
  pago_em TEXT,
  forma_pagamento TEXT,
  conta_id INTEGER REFERENCES contas_caixa(id),
  recorrente INTEGER NOT NULL DEFAULT 0,
  obs TEXT
);
-- Toda entrada e saída de dinheiro. origem: parcela | conta_pagar | comissao | avulso | transferencia
CREATE TABLE IF NOT EXISTS movimentos_caixa (
  id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('Entrada','Saída')),
  conta_id INTEGER NOT NULL REFERENCES contas_caixa(id),
  valor REAL NOT NULL CHECK (valor > 0),
  categoria TEXT,
  descricao TEXT,
  forma_pagamento TEXT,
  origem TEXT NOT NULL,
  origem_id INTEGER,
  evento_id INTEGER REFERENCES eventos(id) ON DELETE SET NULL,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS funcionarios (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  cpf TEXT,
  telefone TEXT,
  funcao TEXT NOT NULL DEFAULT 'Outro',
  vinculo TEXT NOT NULL DEFAULT 'Diarista' CHECK (vinculo IN ('Fixo','Diarista')),
  salario REAL NOT NULL DEFAULT 0,
  dia_pagamento INTEGER NOT NULL DEFAULT 5,
  valor_diaria REAL NOT NULL DEFAULT 0,
  pix TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  obs TEXT
);
-- Quem trabalha em cada dia de cada evento. Cada linha com valor gera uma conta a pagar (diária).
CREATE TABLE IF NOT EXISTS escalas (
  id INTEGER PRIMARY KEY,
  evento_id INTEGER NOT NULL REFERENCES eventos(id) ON DELETE CASCADE,
  funcionario_id INTEGER NOT NULL REFERENCES funcionarios(id),
  data TEXT NOT NULL,
  funcao TEXT,
  valor REAL NOT NULL DEFAULT 0,
  presente INTEGER,
  conta_pagar_id INTEGER,
  UNIQUE (evento_id, funcionario_id, data)
);
CREATE INDEX IF NOT EXISTS ix_mov_data ON movimentos_caixa (data);
CREATE INDEX IF NOT EXISTS ix_mov_origem ON movimentos_caixa (origem, origem_id);
`;

// Colunas adicionadas depois da Fase 1 (bancos antigos são atualizados ao abrir)
const COLUNAS_NOVAS = [
  ['parcelas', 'conta_id', 'INTEGER REFERENCES contas_caixa(id)'],
  ['eventos', 'comissao_forma', 'TEXT'],
  ['eventos', 'comissao_conta_id', 'INTEGER REFERENCES contas_caixa(id)'],
  // Fase 3: contas a pagar ligadas a funcionários (diárias da escala e salários)
  ['contas_pagar', 'funcionario_id', 'INTEGER REFERENCES funcionarios(id)'],
  ['contas_pagar', 'origem', 'TEXT'],
  ['contas_pagar', 'origem_id', 'INTEGER'],
  ['contas_pagar', 'competencia', 'TEXT'],
];

const ITENS_PADRAO = [
  'Mesa', 'Cadeira', 'Banco de cerimônia', 'Aparador', 'Mobiliário do sítio',
];

function abrir(arquivo) {
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  for (const [tabela, coluna, tipo] of COLUNAS_NOVAS) {
    const existe = db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna);
    if (!existe) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
  }

  if (db.prepare('SELECT COUNT(*) n FROM usuarios').get().n === 0) {
    db.prepare('INSERT INTO usuarios (nome, email, senha_hash, perfil) VALUES (?,?,?,?)')
      .run('Administrador', 'admin', hashSenha('admin'), 'admin');
    console.log('Usuário inicial criado: login "admin", senha "admin" — troque a senha após entrar.');
  }
  if (db.prepare('SELECT COUNT(*) n FROM itens_locacao').get().n === 0) {
    const ins = db.prepare('INSERT INTO itens_locacao (nome) VALUES (?)');
    for (const nome of ITENS_PADRAO) ins.run(nome);
  }
  if (db.prepare('SELECT COUNT(*) n FROM contas_caixa').get().n === 0) {
    const ins = db.prepare('INSERT INTO contas_caixa (nome, tipo) VALUES (?,?)');
    ins.run('Caixa (dinheiro)', 'Dinheiro');
    ins.run('Banco / Pix', 'Banco');
  }
  return db;
}

module.exports = { abrir };
