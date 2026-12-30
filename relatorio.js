// Relatório da medição em .xlsx, gerado no navegador com o SheetJS.
// A biblioteca (~1 MB) só é baixada quando alguém clica em "Exportar relatório".

const URL_SHEETJS = "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
const FORMATO_REAIS = '"R$" #,##0.00';
const FORMATO_DATA = "dd/mm/yyyy hh:mm";

let sheetjs = null;
async function carregarSheetJS() {
  sheetjs ??= import(URL_SHEETJS).catch((erro) => {
    sheetjs = null; // permite tentar de novo
    throw new Error(`Não consegui carregar a biblioteca do Excel (${erro.message}). Confira a internet e tente de novo.`);
  });
  return sheetjs;
}

const emReais = (centavos) => Math.round(centavos) / 100;
const comoNumero = (n) => (/^\d+$/.test(n) ? Number(n) : n);
const semCobertura = (p) => Math.max((p.falta || 0) - (p.soma || 0), 0);

// data do Excel (número de série) no horário local, para o filtro por data funcionar
function dataExcel(iso) {
  const d = new Date(iso);
  const local = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  return (local - Date.UTC(1899, 11, 30)) / 86_400_000;
}

// monta a aba: cabeçalho com filtro, larguras e formatos das colunas
function aba(XLSX, colunas, linhas) {
  const ws = XLSX.utils.aoa_to_sheet([colunas.map((c) => c.titulo), ...linhas]);
  ws["!cols"] = colunas.map((c) => ({ wch: c.largura ?? 14 }));
  ws["!autofilter"] = { ref: ws["!ref"] };
  colunas.forEach((coluna, c) => {
    if (!coluna.formato) return;
    for (let r = 1; r <= linhas.length; r++) {
      const celula = ws[XLSX.utils.encode_cell({ r, c })];
      if (celula && celula.t === "n") celula.z = coluna.formato;
    }
  });
  return ws;
}

function abaPedidos(XLSX, { pedidos, ppu, rotuloMes }) {
  const colunas = [
    { titulo: "Pedido", largura: 8 },
    { titulo: "Data", largura: 17, formato: FORMATO_DATA },
    { titulo: "Mês da medição", largura: 16 },
    { titulo: "Código do projeto", largura: 18 },
    { titulo: "Nome do projeto", largura: 45 },
    { titulo: "Unidade", largura: 14 },
    { titulo: "Linha", largura: 8 },
    { titulo: "Item", largura: 42 },
    { titulo: "Quantidade", largura: 11 },
    { titulo: "Páginas", largura: 9 },
    { titulo: "Preço unitário", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Total", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Pago com o próprio saldo (qtd)", largura: 16 },
    { titulo: "Falta", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Coberto", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Não coberto", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Linhas de cobertura", largura: 28 },
    { titulo: "Saldo antes", largura: 11 },
    { titulo: "Saldo depois", largura: 12 },
    { titulo: "Debitado por", largura: 28 },
  ];
  const linhas = pedidos.map((p) => [
    p.numero,
    dataExcel(p.data),
    rotuloMes,
    p.projetoCodigo,
    p.projetoNome,
    p.un,
    comoNumero(p.linha),
    ppu[p.linha]?.item ?? "",
    p.qtd,
    p.paginas ?? "",
    emReais(p.total / p.qtd),
    emReais(p.total),
    p.propria,
    emReais(p.falta || 0),
    emReais(p.soma || 0),
    emReais(semCobertura(p)),
    Object.entries(p.combinacao || {}).map(([n, q]) => `${n} (${q})`).join(", "),
    p.saldoAntes,
    p.saldoDepois,
    p.usuario,
  ]);
  return aba(XLSX, colunas, linhas);
}

// uma linha para cada linha da PPU que pagou cada pedido: a própria e as de cobertura
function abaCobertura(XLSX, { pedidos, ppu }) {
  const colunas = [
    { titulo: "Pedido", largura: 8 },
    { titulo: "Data", largura: 17, formato: FORMATO_DATA },
    { titulo: "Código do projeto", largura: 18 },
    { titulo: "Linha do pedido", largura: 10 },
    { titulo: "Linha que pagou", largura: 10 },
    { titulo: "Item da linha que pagou", largura: 42 },
    { titulo: "Tipo", largura: 14 },
    { titulo: "Quantidade", largura: 11 },
    { titulo: "Preço unitário", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Valor", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Páginas digitadas", largura: 10 },
    { titulo: "Páginas (mín.)", largura: 10 },
    { titulo: "Páginas (máx.)", largura: 10 },
  ];
  const linhas = [];
  for (const p of pedidos) {
    const pagas = [];
    if (p.propria > 0) pagas.push([p.linha, p.propria, "Própria linha"]);
    for (const [n, q] of Object.entries(p.combinacao || {})) pagas.push([n, q, "Cobertura"]);
    for (const [n, q, tipo] of pagas) {
      const preco = ppu[n]?.preco_centavos ?? 0;
      const evidencia = (p.evidencias || []).find((e) => e.linha === n);
      linhas.push([
        p.numero,
        dataExcel(p.data),
        p.projetoCodigo,
        comoNumero(p.linha),
        comoNumero(n),
        ppu[n]?.item ?? "",
        tipo,
        q,
        emReais(preco),
        emReais(q * preco),
        p.paginas ?? "",
        evidencia?.min ?? "",
        evidencia?.max ?? "",
      ]);
    }
  }
  return aba(XLSX, colunas, linhas);
}

function abaSaldos(XLSX, { ppu, saldos }) {
  const colunas = [
    { titulo: "Linha", largura: 8 },
    { titulo: "Item", largura: 42 },
    { titulo: "Unidade", largura: 14 },
    { titulo: "Preço unitário", largura: 15, formato: FORMATO_REAIS },
    { titulo: "Saldo inicial", largura: 12 },
    { titulo: "Saldo atual", largura: 12 },
    { titulo: "Consumido (qtd)", largura: 14 },
    { titulo: "Valor restante", largura: 16, formato: FORMATO_REAIS },
  ];
  const linhas = Object.keys(ppu)
    .sort((a, b) => Number(a) - Number(b))
    .map((n) => {
      const l = ppu[n];
      const atual = saldos[n] ?? l.saldo_atual;
      return [comoNumero(n), l.item, l.un, emReais(l.preco_centavos), l.saldo_inicial, atual, l.saldo_inicial - atual, emReais(Math.max(atual, 0) * l.preco_centavos)];
    });
  return aba(XLSX, colunas, linhas);
}

function abaResumo(XLSX, { pedidos, rotuloMes, usuario, naoCobertoTotal }) {
  const soma = (f) => pedidos.reduce((t, p) => t + f(p), 0);
  // data de envio da medição = data do último pedido feito no mês
  const ultimo = pedidos.reduce((mais, p) => (!mais || new Date(p.data) > new Date(mais.data) ? p : mais), null);
  // [rótulo, valor, formato]
  const linhas = [
    ["Mês da medição", rotuloMes],
    ["Data de envio da medição", ultimo ? dataExcel(ultimo.data) : "", FORMATO_DATA],
    ["Pedidos", pedidos.length],
    ["Total dos pedidos", emReais(soma((p) => p.total)), FORMATO_REAIS],
    ["Pago com o próprio saldo", emReais(soma((p) => p.total - (p.falta || 0))), FORMATO_REAIS],
    ["Coberto por outras linhas", emReais(soma((p) => p.soma || 0)), FORMATO_REAIS],
    ["Não coberto no mês", emReais(soma(semCobertura)), FORMATO_REAIS],
    ["Valor total não coberto (acumulado)", emReais(naoCobertoTotal), FORMATO_REAIS],
    ["Gerado em", dataExcel(new Date().toISOString()), FORMATO_DATA],
    ["Gerado por", usuario],
  ];
  const ws = XLSX.utils.aoa_to_sheet([["Informação", "Valor"], ...linhas.map(([rotulo, valor]) => [rotulo, valor])]);
  ws["!cols"] = [{ wch: 36 }, { wch: 22 }];
  linhas.forEach(([, , formato], i) => {
    const celula = ws[XLSX.utils.encode_cell({ r: i + 1, c: 1 })];
    if (formato && celula?.t === "n") celula.z = formato;
  });
  return ws;
}

// pedidos: só os do mês, do mais antigo para o mais novo
export async function exportarRelatorio({ mes, rotuloMes, pedidos, ppu, saldos, usuario, naoCobertoTotal }) {
  const XLSX = await carregarSheetJS();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, abaResumo(XLSX, { pedidos, rotuloMes, usuario, naoCobertoTotal }), "Resumo");
  XLSX.utils.book_append_sheet(wb, abaPedidos(XLSX, { pedidos, ppu, rotuloMes }), "Pedidos");
  XLSX.utils.book_append_sheet(wb, abaCobertura(XLSX, { pedidos, ppu }), "Cobertura");
  XLSX.utils.book_append_sheet(wb, abaSaldos(XLSX, { ppu, saldos }), "Saldos da PPU");
  XLSX.writeFile(wb, `Petrobras_Relatorio_Medicao_${mes}.xlsx`, { compression: true });
}
