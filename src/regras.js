// Regras de negócio do sítio: valores do evento, situação do pagamento e comissão.

const centavos = (v) => Math.round((Number(v) || 0) * 100) / 100;

/**
 * Calcula os valores e situações de um evento.
 * @param {object} ev       linha da tabela eventos
 * @param {object[]} itens  itens_evento do evento
 * @param {object[]} parcelas parcelas do evento
 */
function resumoEvento(ev, itens = [], parcelas = []) {
  const valor_alimentacao = ev.tem_alimentacao
    ? centavos(ev.pessoas * ev.valor_alimentacao_pp) : 0;
  const valor_itens = centavos(itens.reduce((s, i) => s + i.quantidade * i.valor_unitario, 0));
  const valor_total = centavos(ev.valor_locacao + valor_alimentacao + valor_itens - ev.desconto);

  const pagas = parcelas.filter((p) => p.pago_em);
  const valor_pago = centavos(pagas.reduce((s, p) => s + p.valor, 0));
  const valor_parcelado = centavos(parcelas.reduce((s, p) => s + p.valor, 0));
  const saldo = centavos(valor_total - valor_pago);

  let status_pagamento;
  if (valor_pago <= 0) status_pagamento = 'A pagar';
  else if (saldo <= 0) status_pagamento = 'Pago';
  else status_pagamento = 'Pagando';

  // Comissão: % sobre o valor total, liberada quando o cliente paga a 1ª parcela.
  let comissao = null;
  if (ev.vendedor_id) {
    const valor = centavos(valor_total * ev.perc_comissao / 100);
    let situacao = 'Pendente';
    if (ev.comissao_paga_em) situacao = 'Paga';
    else if (pagas.length > 0) situacao = 'Liberada';

    const primeira = [...parcelas].sort((a, b) => a.numero - b.numero)[0];
    const aviso = primeira && primeira.valor < valor
      ? `A 1ª parcela (R$ ${primeira.valor.toFixed(2)}) é menor que a comissão (R$ ${valor.toFixed(2)}).`
      : null;
    comissao = { percentual: ev.perc_comissao, valor, situacao, paga_em: ev.comissao_paga_em, aviso };
  }

  return {
    valor_alimentacao, valor_itens, valor_total,
    valor_pago, valor_parcelado, saldo,
    falta_parcelar: centavos(valor_total - valor_parcelado),
    status_pagamento, comissao,
  };
}

function situacaoParcela(p, hoje) {
  if (p.pago_em) return 'Pago';
  return p.vencimento < hoje ? 'Atrasado' : 'Em aberto';
}

/** Divide um valor em n parcelas mensais; a diferença de centavos vai na 1ª. */
function gerarParcelas(total, n, primeiroVencimento) {
  const base = Math.floor((total / n) * 100) / 100;
  const resto = centavos(total - base * n);
  const [a, m, d] = primeiroVencimento.split('-').map(Number);
  const out = [];
  for (let i = 0; i < n; i++) {
    const ultimoDia = new Date(Date.UTC(a, m - 1 + i + 1, 0)).getUTCDate();
    const dt = new Date(Date.UTC(a, m - 1 + i, Math.min(d, ultimoDia)));
    out.push({
      numero: i + 1,
      valor: centavos(i === 0 ? base + resto : base),
      vencimento: dt.toISOString().slice(0, 10),
    });
  }
  return out;
}

module.exports = { resumoEvento, situacaoParcela, gerarParcelas, centavos };
