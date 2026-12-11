// Relação quantidade de páginas x carga horária, usada nas evidências dos pedidos em "Carga horária".
// Até 40 páginas = 1; de 41 a 80 = 2; ... de 361 a 400 = 10.

export const UN_PAGINAS = "Carga horária";

export const FAIXAS_PAGINAS = [
  { horas: 1, min: 1, max: 40 },
  { horas: 2, min: 41, max: 80 },
  { horas: 3, min: 81, max: 120 },
  { horas: 4, min: 121, max: 160 },
  { horas: 5, min: 161, max: 200 },
  { horas: 6, min: 201, max: 240 },
  { horas: 7, min: 241, max: 280 },
  { horas: 8, min: 281, max: 320 },
  { horas: 9, min: 321, max: 360 },
  { horas: 10, min: 361, max: 400 },
];

export const MAX_PAGINAS = FAIXAS_PAGINAS.at(-1).max;

// carga horária de uma quantidade de páginas; null se estiver fora da tabela
export function horasDasPaginas(paginas) {
  return FAIXAS_PAGINAS.find((f) => paginas >= f.min && paginas <= f.max)?.horas ?? null;
}

// faixa de páginas {min, max} de uma carga horária; null se estiver fora da tabela
export function faixaDasHoras(horas) {
  const faixa = FAIXAS_PAGINAS.find((f) => f.horas === horas);
  return faixa ? { min: faixa.min, max: faixa.max } : null;
}

// Para cada linha que pagou o pedido, as páginas saem do que foi digitado
// para a faixa (mínimo e máximo) da carga horária que aquela linha pagou.
export function montarEvidencias({ linha, qtd, propria, combinacao }, paginas) {
  const pagas = [];
  if (propria > 0) pagas.push([linha, propria]);
  for (const [n, horas] of Object.entries(combinacao || {})) pagas.push([n, horas]);

  return pagas.map(([n, horas]) => {
    // a linha que pagou tudo sozinha fica com as páginas digitadas
    const igual = n === linha && horas === qtd;
    const faixa = faixaDasHoras(horas);
    return {
      linha: n,
      horas,
      digitado: paginas,
      substituida: !igual,
      min: igual ? paginas : (faixa?.min ?? null),
      max: igual ? paginas : (faixa?.max ?? null),
    };
  });
}
