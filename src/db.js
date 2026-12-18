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
`;

const ITENS_PADRAO = [
  'Mesa', 'Cadeira', 'Banco de cerimônia', 'Aparador', 'Mobiliário do sítio',
];

function abrir(arquivo) {
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);

  if (db.prepare('SELECT COUNT(*) n FROM usuarios').get().n === 0) {
    db.prepare('INSERT INTO usuarios (nome, email, senha_hash, perfil) VALUES (?,?,?,?)')
      .run('Administrador', 'admin', hashSenha('admin'), 'admin');
    console.log('Usuário inicial criado: login "admin", senha "admin" — troque a senha após entrar.');
  }
  if (db.prepare('SELECT COUNT(*) n FROM itens_locacao').get().n === 0) {
    const ins = db.prepare('INSERT INTO itens_locacao (nome) VALUES (?)');
    for (const nome of ITENS_PADRAO) ins.run(nome);
  }
  return db;
}

module.exports = { abrir };
