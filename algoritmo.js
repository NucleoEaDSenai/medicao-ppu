// Mochila limitada (bounded subset sum), com todos os valores em centavos.

// acima disso a tabela da programação dinâmica ocupa memória demais no navegador
export const LIMITE_CENTAVOS = 50_000_000;

// candidatas: [{n, preco, saldo}]; devolve a maior soma <= alvo e quantas unidades de cada linha
export function cobrir(alvo, candidatas) {
  const itens = candidatas.filter((c) => c.saldo > 0 && c.preco > 0).sort((a, b) => a.preco - b.preco);
  const disponivel = itens.reduce((soma, c) => soma + c.saldo * c.preco, 0);

  // se nem tudo junto passa do alvo, a resposta é usar tudo
  if (disponivel <= alvo) {
    return { soma: disponivel, combinacao: Object.fromEntries(itens.map((c) => [c.n, c.saldo])) };
  }
  if (alvo <= 0) return { soma: 0, combinacao: {} };

  // veioDe[s]: posição + 1 da linha usada por último para chegar na soma s (0 = soma impossível)
  const veioDe = new Uint8Array(alvo + 1);
  const usados = new Int32Array(alvo + 1);
  veioDe[0] = 255;

  for (let i = 0; i < itens.length; i++) {
    const { preco, saldo } = itens[i];
    usados.fill(0);
    for (let s = preco; s <= alvo; s++) {
      const anterior = s - preco;
      if (veioDe[s] === 0 && veioDe[anterior] !== 0 && usados[anterior] < saldo) {
        veioDe[s] = i + 1;
        usados[s] = usados[anterior] + 1;
      }
    }
    if (veioDe[alvo] !== 0) break;
  }

  let soma = alvo;
  while (veioDe[soma] === 0) soma--;

  const combinacao = {};
  for (let s = soma; s > 0; ) {
    const { n, preco } = itens[veioDe[s] - 1];
    combinacao[n] = (combinacao[n] || 0) + 1;
    s -= preco;
  }
  return { soma, combinacao };
}

// ppu: {n: {item, un, preco_centavos}}; saldos: {n: quantidade}
export function debitar(ppu, saldos, { linha, qtd, candidatas = [] }) {
  if (!(linha in ppu)) throw new Error(`A linha ${linha} não existe.`);
  if (!Number.isInteger(qtd) || qtd <= 0) throw new Error("A quantidade precisa ser um número inteiro maior que zero.");

  const { un, preco_centavos: preco } = ppu[linha];
  const novosSaldos = { ...saldos };

  // a linha paga primeiro com o próprio saldo (saldo negativo não paga nada)
  const propria = Math.min(qtd, Math.max(saldos[linha], 0));
  novosSaldos[linha] -= propria;
  const falta = (qtd - propria) * preco;

  if (falta > LIMITE_CENTAVOS) {
    throw new Error(`Faltam ${reais(falta)} neste pedido e o limite é ${reais(LIMITE_CENTAVOS)}. Divida em pedidos menores.`);
  }

  // o que faltou só pode ser coberto pelas linhas marcadas da mesma unidade
  const validas = candidatas
    .filter((n) => n !== linha && n in ppu && ppu[n].un === un && novosSaldos[n] > 0)
    .map((n) => ({ n, preco: ppu[n].preco_centavos, saldo: novosSaldos[n] }));
  const { soma, combinacao } = falta ? cobrir(falta, validas) : { soma: 0, combinacao: {} };
  for (const [n, usado] of Object.entries(combinacao)) novosSaldos[n] -= usado;

  return {
    saldos: novosSaldos,
    resultado: {
      linha,
      qtd,
      propria,
      saldoAntes: saldos[linha],
      saldoDepois: novosSaldos[linha],
      total: qtd * preco,
      falta,
      soma,
      combinacao,
      candidatas: validas.map((c) => c.n),
    },
  };
}

export function reais(centavos) {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
