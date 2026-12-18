const crypto = require('node:crypto');

function hashSenha(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(senha, sal, 64).toString('hex');
  return `${sal}:${hash}`;
}

function conferirSenha(senha, armazenado) {
  const [sal, hash] = armazenado.split(':');
  const calc = crypto.scryptSync(senha, sal, 64);
  return crypto.timingSafeEqual(calc, Buffer.from(hash, 'hex'));
}

function novoToken() {
  return crypto.randomBytes(32).toString('hex');
}

module.exports = { hashSenha, conferirSenha, novoToken };
