import { reais } from "./algoritmo.js";
import { desfazerPedido, observar, registrarPedido } from "./dados.js";
import { auth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "./firebase.js";
import { exportarRelatorio } from "./relatorio.js";
import { FAIXAS_PAGINAS, horasDasPaginas, MAX_PAGINAS, UN_PAGINAS } from "./paginas.js";

const $ = (id) => document.getElementById(id);
const inteiro = (valor) => valor.toLocaleString("pt-BR");
const porCodigo = (a, b) => Number(a) - Number(b);

let ppu = {};
let saldos = {};
let historico = [];
let naoCoberto = 0;
let selecionado = null;
let usuario = null;
let pararDeObservar = null;
const escolha = { projeto: { codigo: "", nome: "" }, mes: "", un: "", linha: null, cobrir: new Set() };
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

// "2026-12" → "Dezembro/2026"
function nomeMes(valor) {
  const [ano, mes] = String(valor ?? "").split("-").map(Number);
  return MESES[mes - 1] ? `${MESES[mes - 1]}/${ano}` : "";
}

// mês que já passou está fechado: a lista começa no mês atual (já escolhido) e mostra os próximos
const MESES_A_FRENTE = 2;

function preencherMeses() {
  const hoje = new Date();
  const opcoes = [];
  for (let i = 0; i <= MESES_A_FRENTE; i++) {
    const data = new Date(hoje.getFullYear(), hoje.getMonth() + i, 1);
    const valor = `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`;
    const opcao = criar("option", "", nomeMes(valor));
    opcao.value = valor;
    opcoes.push(opcao);
  }
  $("mes-medicao").replaceChildren(...opcoes);
  escolha.mes = opcoes[0].value;
  $("mes-medicao").value = escolha.mes;
}
const linhas = new Map();

function criar(tag, classe, texto) {
  const elemento = document.createElement(tag);
  if (classe) elemento.className = classe;
  if (texto !== undefined) elemento.textContent = texto;
  return elemento;
}

function nomeLinha(n) {
  return `Linha ${n} · ${ppu[n]?.item ?? "linha removida da PPU"}`;
}

function temProjeto() {
  return Boolean(escolha.projeto.codigo && escolha.projeto.nome && escolha.mes);
}

function preencherUnidades() {
  const unidades = [...new Set(Object.values(ppu).map((linha) => linha.un))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const atuais = [...$("unidade").options].slice(1).map((opcao) => opcao.value);
  if (unidades.join("|") === atuais.join("|")) return;

  $("unidade").replaceChildren(criar("option", "", "Escolha a unidade"));
  $("unidade").options[0].value = "";
  for (const un of unidades) {
    const opcao = criar("option", "", un);
    opcao.value = un;
    $("unidade").append(opcao);
  }
  if (!unidades.includes(escolha.un)) escolha.un = "";
  $("unidade").value = escolha.un;
}

function codigosDaUnidade() {
  return Object.keys(ppu).filter((n) => ppu[n].un === escolha.un).sort(porCodigo);
}

function montarTabela() {
  linhas.clear();
  $("linhas").replaceChildren();
  $("busca").value = "";
  $("titulo-linhas").textContent = escolha.un ? `Linhas · ${escolha.un}` : "Linhas";
  $("sem-unidade").hidden = Boolean(escolha.un);
  $("rolagem").hidden = !escolha.un;
  if (!escolha.un) return;

  for (const n of codigosDaUnidade()) {
    const linha = ppu[n];
    const tr = criar("tr");
    tr.append(criar("td", "num", n));

    const nome = criar("td", "nome", linha.item);
    const selo = criar("span", "selo neutro");
    nome.append(selo);

    const celulaSaldo = criar("td", "num");
    const saldo = criar("span");
    const medidor = criar("div", "medidor");
    const preenchido = criar("span");
    medidor.append(preenchido);
    celulaSaldo.append(saldo, medidor);
    const preco = criar("td", "num");
    const valor = criar("td", "num valor");

    const radio = criar("input");
    radio.type = "radio";
    radio.name = "debitar";
    radio.value = n;
    radio.setAttribute("aria-label", `Debitar da linha ${n}`);
    radio.addEventListener("change", () => {
      escolha.linha = n;
      escolha.cobrir.delete(n);
      atualizar();
      $("quantidade").focus();
    });

    const caixa = criar("input");
    caixa.type = "checkbox";
    caixa.setAttribute("aria-label", `Usar a linha ${n} para cobrir`);
    caixa.addEventListener("change", () => {
      if (caixa.checked) escolha.cobrir.add(n);
      else escolha.cobrir.delete(n);
      atualizar();
    });

    const celulaRadio = criar("td", "escolha");
    celulaRadio.append(radio);
    const celulaCaixa = criar("td", "escolha");
    celulaCaixa.append(caixa);
    tr.append(nome, celulaSaldo, preco, valor, celulaRadio, celulaCaixa);
    $("linhas").append(tr);
    linhas.set(n, { tr, selo, saldo, preenchido, preco, valor, radio, caixa, saldoAnterior: saldos[n] });
  }
}

function atualizarTabela() {
  for (const [n, linha] of linhas) {
    const saldo = saldos[n];
    const inicial = ppu[n].saldo_inicial;
    linha.saldo.textContent = inteiro(saldo);
    const fracao = inicial > 0 ? Math.min(Math.max(saldo / inicial, 0), 1) : 0;
    linha.preenchido.style.width = `${fracao * 100}%`;
    linha.preco.textContent = reais(ppu[n].preco_centavos);
    linha.valor.textContent = reais(saldo * ppu[n].preco_centavos);
    linha.tr.classList.toggle("esgotada", saldo <= 0);
    linha.selo.hidden = saldo > 0;
    linha.selo.textContent = saldo < 0 ? "negativa" : "sem saldo";

    // outra pessoa pode ter zerado uma linha marcada
    if (saldo <= 0) escolha.cobrir.delete(n);
    linha.radio.checked = escolha.linha === n;
    linha.caixa.checked = escolha.cobrir.has(n);
    linha.caixa.disabled = escolha.linha === n || saldo <= 0;
    linha.tr.classList.toggle("debitar", escolha.linha === n);
    linha.tr.classList.toggle("cobrir", escolha.cobrir.has(n));

    if (saldo !== linha.saldoAnterior) {
      linha.tr.classList.remove("mudou");
      void linha.tr.offsetWidth; // reinicia a animação
      linha.tr.classList.add("mudou");
      linha.saldoAnterior = saldo;
    }
  }
}

function podeDesfazer() {
  const ultimo = historico.at(-1);
  return Boolean(ultimo && usuario && ultimo.usuario === usuario.email);
}

function atualizarResumo() {
  // saldo negativo conta como zero nos totais
  const codigos = Object.keys(ppu);
  const total = codigos.reduce((soma, n) => soma + Math.max(ppu[n].saldo_inicial, 0) * ppu[n].preco_centavos, 0);
  const restante = codigos.reduce((soma, n) => soma + Math.max(saldos[n], 0) * ppu[n].preco_centavos, 0);
  const percentual = total ? ((total - restante) / total) * 100 : 0;
  $("total-ppu").textContent = reais(total);
  $("restante").textContent = reais(restante);
  $("consumido").textContent = reais(total - restante);
  $("consumido").append(criar("small", "", ` ${percentual.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`));
  $("esgotadas").textContent = `${codigos.filter((n) => saldos[n] <= 0).length} de ${codigos.length}`;
  $("qtd-pedidos").textContent = historico.length;
  $("nao-coberto").textContent = reais(naoCoberto);
  $("desfazer").disabled = !podeDesfazer();
  $("desfazer").title = historico.length && !podeDesfazer() ? "Só quem fez o último pedido pode desfazê-lo." : "";
}

function lerQuantidade() {
  const texto = $("quantidade").value.trim();
  const qtd = Number(texto);
  const valido = texto !== "" && Number.isInteger(qtd) && qtd > 0;
  $("quantidade").setAttribute("aria-invalid", String(texto !== "" && !valido));
  return valido ? qtd : 0;
}

// pedidos em "Carga horária" pedem também as páginas
function usaPaginas() {
  return Boolean(escolha.linha && ppu[escolha.linha]?.un === UN_PAGINAS);
}

// devolve {paginas, horas}; paginas 0 quando vazio ou inválido
function lerPaginas() {
  const texto = $("paginas").value.trim();
  const paginas = Number(texto);
  const valido = texto !== "" && Number.isInteger(paginas) && paginas > 0 && paginas <= MAX_PAGINAS;
  $("paginas").setAttribute("aria-invalid", String(texto !== "" && !valido));
  return valido ? { paginas, horas: horasDasPaginas(paginas) } : { paginas: 0, horas: 0, texto };
}

function paginasConferem(qtd) {
  if (!usaPaginas()) return true;
  const { paginas, horas } = lerPaginas();
  return Boolean(paginas && horas === qtd);
}

function conta(rotulo, valor, classe = "") {
  const div = criar("div", `conta ${classe}`);
  div.append(criar("span", "", rotulo), criar("span", "", valor));
  return div;
}

// mostra a prévia do débito enquanto o usuário escolhe, sem alterar o saldo
function atualizarPedido() {
  const caixa = $("pedido-atual");
  const previa = $("previa");
  caixa.replaceChildren();
  previa.replaceChildren();
  $("campo-quantidade").hidden = !escolha.linha;
  $("campo-paginas").hidden = !usaPaginas();
  $("ver-paginas").hidden = !usaPaginas();
  const qtd = lerQuantidade();
  $("enviar").disabled = !(temProjeto() && escolha.un && escolha.linha && qtd && paginasConferem(qtd));

  if (!temProjeto() || !escolha.un) {
    caixa.append(criar("p", "vazio", "Preencha o código e o nome do projeto e escolha o mês da medição e a unidade no topo."));
    return;
  }
  caixa.append(conta("Projeto", escolha.projeto.codigo), conta("Mês da medição", nomeMes(escolha.mes)));
  if (!escolha.linha) {
    caixa.append(criar("p", "vazio dica", "Marque na coluna Debitar a linha do pedido."));
    return;
  }

  const n = escolha.linha;
  caixa.append(criar("p", "linha-escolhida", nomeLinha(n)), conta("Saldo atual", `${inteiro(saldos[n])} · ${ppu[n].un}`));

  const marcadas = [...escolha.cobrir].sort(porCodigo);
  const listaCobrir = criar("div", "cobrir-com");
  listaCobrir.append(criar("span", "", "Cobrir com"));
  if (marcadas.length) {
    const chips = criar("div", "chips");
    for (const m of marcadas) chips.append(criar("span", "chip", `${m} · ${ppu[m].item}`));
    listaCobrir.append(chips);
  } else {
    listaCobrir.append(criar("span", "vazio", "nenhuma linha marcada"));
  }
  previa.append(listaCobrir);

  if (usaPaginas()) {
    const { paginas, horas, texto } = lerPaginas();
    if (texto) {
      previa.append(criar("p", "nota", `Informe as páginas com um número inteiro de 1 a ${MAX_PAGINAS}.`));
    } else if (!paginas) {
      previa.append(criar("p", "nota neutra", "Informe a quantidade de páginas. Ela vai para as evidências do pedido."));
    } else if (qtd && horas !== qtd) {
      previa.append(criar("p", "nota", `${inteiro(paginas)} páginas correspondem a ${horas} h pela tabela de páginas, mas a quantidade está ${inteiro(qtd)}. Ajuste uma das duas.`));
    } else {
      previa.append(conta("Páginas", `${inteiro(paginas)} → ${horas} h`));
    }
  }
  if (!qtd) return;

  const preco = ppu[n].preco_centavos;
  const propria = Math.min(qtd, Math.max(saldos[n], 0));
  const falta = (qtd - propria) * preco;
  const disponivel = marcadas.reduce((soma, m) => soma + Math.max(saldos[m], 0) * ppu[m].preco_centavos, 0);
  previa.append(
    conta("Pago com o próprio saldo", `${inteiro(propria)} × ${reais(preco)} = ${reais(propria * preco)}`),
    conta("Falta cobrir", reais(falta)),
  );
  if (falta) previa.append(conta("Disponível nas marcadas", reais(disponivel)));
  previa.append(conta("Total", reais(qtd * preco), "total"));

  if (falta && !marcadas.length) {
    previa.append(criar("p", "nota", `Faltam ${reais(falta)} e nenhuma linha está marcada em Cobrir com. Esse valor ficará sem cobertura.`));
  } else if (falta && disponivel < falta) {
    previa.append(criar("p", "nota", `As linhas marcadas só têm ${reais(disponivel)}. O restante ficará sem cobertura.`));
  } else if (falta) {
    previa.append(criar("p", "nota neutra", "O algoritmo vai escolher a combinação das linhas marcadas que chega mais perto do valor que falta, sem passar."));
  }
}

function legenda() {
  const div = criar("div", "legenda");
  for (const [cor, texto] of [["--primaria", "Pago com o próprio saldo"], ["--laranja", "Faltou ou foi coberto"]]) {
    const entrada = criar("span");
    const marca = criar("i");
    marca.style.background = `var(${cor})`;
    entrada.append(marca, texto);
    div.append(entrada);
  }
  return div;
}

function mostrarResultado() {
  const pedido = historico.find((p) => p.id === selecionado);
  $("resultado-cartao").hidden = !pedido;
  if (!pedido) return;

  $("resultado-titulo").textContent = `Pedido - ${pedido.projetoNome}: ${reais(pedido.total)}`;
  $("resultado-resumo").textContent = pedido.falta
    ? `Faltaram ${reais(pedido.falta)}, cobertos ${reais(pedido.soma)}, sem cobertura ${reais(pedido.falta - pedido.soma)}.`
    : "Tudo pago com o saldo da própria linha.";

  const caixa = $("resultado");
  caixa.replaceChildren();
  caixa.append(
    criar("p", "detalhe", [pedido.projetoCodigo, pedido.mesMedicao && `Medição ${nomeMes(pedido.mesMedicao)}`, pedido.un, new Date(pedido.data).toLocaleString("pt-BR")].filter(Boolean).join(" · ")),
    criar("p", "detalhe", `Debitado por ${pedido.usuario}`),
  );
  if (pedido.falta) caixa.append(legenda());

  const preco = pedido.total / pedido.qtd;
  const linha = criar("div", "barra-linha");
  const texto = criar("span", "barra-texto", nomeLinha(pedido.linha));
  texto.append(criar("small", "", `${inteiro(pedido.qtd)} × ${reais(preco)} = ${reais(pedido.total)} · saldo ${inteiro(pedido.saldoAntes)} → ${inteiro(pedido.saldoDepois)}`));
  const barra = criar("div", "barra");
  if (pedido.propria) {
    const propria = criar("span", "propria");
    propria.style.width = `${((pedido.propria * preco) / pedido.total) * 100}%`;
    barra.append(propria);
  }
  if (pedido.falta) {
    const faltou = criar("span", "faltou");
    faltou.style.width = `${(pedido.falta / pedido.total) * 100}%`;
    barra.append(faltou);
  }
  linha.append(texto, barra);
  caixa.append(linha);

  if (pedido.falta) mostrarCobertura(caixa, pedido);
  if (pedido.evidencias.length) mostrarEvidencias(caixa, pedido);
}

// páginas digitadas → faixa de páginas (mínimo a máximo) da carga horária que cada linha pagou
function mostrarEvidencias(caixa, pedido) {
  caixa.append(
    criar("h3", "subtitulo", "Evidências"),
    criar("p", "detalhe", `Digitado: ${inteiro(pedido.paginas)} páginas (${inteiro(pedido.qtd)} h) na linha ${pedido.linha}.`),
  );
  const lista = criar("ul", "evidencias");
  for (const e of pedido.evidencias) {
    const item = criar("li", e.substituida ? "substituida" : "");
    const texto = criar("span", "barra-texto", nomeLinha(e.linha));
    let paginas;
    if (!e.substituida) paginas = `${inteiro(e.digitado)} páginas, como digitado`;
    else if (e.min == null) paginas = `de ${inteiro(e.digitado)} páginas para fora da tabela (mais de ${MAX_PAGINAS} páginas)`;
    else paginas = `de ${inteiro(e.digitado)} páginas para ${inteiro(e.min)} a ${inteiro(e.max)} páginas`;
    texto.append(criar("small", "", `${inteiro(e.horas)} h · ${paginas}`));
    item.append(texto);
    lista.append(item);
  }
  caixa.append(lista);
}

function mostrarCobertura(caixa, pedido) {
  caixa.append(criar("h3", "subtitulo", "Como o que faltou foi coberto"));
  const cobertura = Object.entries(pedido.combinacao)
    .map(([n, qtd]) => ({ n, qtd, total: qtd * (ppu[n]?.preco_centavos ?? 0) }))
    .sort((a, b) => b.total - a.total);
  if (!pedido.candidatas.length) caixa.append(criar("p", "vazio", "Nenhuma linha com saldo foi marcada para cobrir."));
  else if (!cobertura.length) caixa.append(criar("p", "vazio", "Nenhuma das linhas marcadas cabe nesse valor."));

  // cada barra começa onde a anterior terminou; a borda tracejada marca o valor que faltou
  const cascata = criar("div", "cobertura");
  let acumulado = 0;
  for (const c of cobertura) {
    const item = criar("div", "barra-linha");
    const rotulo = criar("span", "barra-texto", nomeLinha(c.n));
    rotulo.append(criar("small", "", `${inteiro(c.qtd)} × ${reais(ppu[c.n]?.preco_centavos ?? 0)} = ${reais(c.total)}`));
    const trilho = criar("div", "barra");
    const parte = criar("span", "faltou");
    parte.style.marginLeft = `${(acumulado / pedido.falta) * 100}%`;
    parte.style.width = `${(c.total / pedido.falta) * 100}%`;
    trilho.append(parte);
    item.append(rotulo, trilho);
    cascata.append(item);
    acumulado += c.total;
  }
  if (cobertura.length) caixa.append(cascata);
}

function mostrarHistorico() {
  $("historico-cartao").hidden = historico.length === 0;
  $("historico").replaceChildren(
    ...[...historico].reverse().map((pedido) => {
      const item = criar("li");
      const botao = criar("button");
      botao.type = "button";
      botao.setAttribute("aria-current", String(pedido.id === selecionado));
      const descricao = criar("span", "", `Pedido ${pedido.numero} · linha ${pedido.linha}`);
      descricao.append(criar("small", "", [pedido.projetoCodigo, nomeMes(pedido.mesMedicao), pedido.usuario].filter(Boolean).join(" · ")));
      botao.append(descricao, criar("span", "", reais(pedido.total)));
      botao.addEventListener("click", () => {
        selecionado = pedido.id;
        mostrarResultado();
        mostrarHistorico();
        mostrarPedidosDoMes();
      });
      item.append(botao);
      return item;
    }),
  );
}

// todos os pedidos do mês de medição escolhido no topo, do mais novo para o mais antigo
function mostrarPedidosDoMes() {
  const doMes = historico.filter((p) => p.mesMedicao === escolha.mes).reverse();
  const semCobertura = (p) => Math.max((p.falta || 0) - (p.soma || 0), 0);
  $("pedidos-mes-titulo").textContent = `Pedidos da medição · ${nomeMes(escolha.mes)}`;
  $("pedidos-mes-vazio").hidden = doMes.length > 0;
  if ($("exportar-relatorio").textContent === "Exportar relatório") $("exportar-relatorio").disabled = doMes.length === 0;
  $("pedidos-mes-rolagem").hidden = doMes.length === 0;

  const total = doMes.reduce((soma, p) => soma + p.total, 0);
  const naoCobertoMes = doMes.reduce((soma, p) => soma + semCobertura(p), 0);
  $("pedidos-mes-resumo").textContent = doMes.length
    ? `${doMes.length} ${doMes.length === 1 ? "pedido" : "pedidos"} · ${reais(total)} · não coberto ${reais(naoCobertoMes)}`
    : "";

  $("pedidos-mes").replaceChildren(
    ...doMes.map((p) => {
      const tr = criar("tr");
      tr.classList.toggle("selecionado", p.id === selecionado);
      tr.tabIndex = 0;
      tr.title = "Ver o resultado deste pedido";
      tr.append(
        criar("td", "num", String(p.numero)),
        criar("td", "", new Date(p.data).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })),
        criar("td", "", `${p.projetoCodigo} · ${p.projetoNome}`),
        criar("td", "", nomeLinha(p.linha)),
        criar("td", "num", `${inteiro(p.qtd)}`),
        criar("td", "num", p.paginas ? inteiro(p.paginas) : "–"),
        criar("td", "num", reais(p.total)),
        criar("td", `num${semCobertura(p) ? " alerta" : ""}`, reais(semCobertura(p))),
        criar("td", "", p.usuario),
      );
      const abrir = () => {
        selecionado = p.id;
        mostrarResultado();
        mostrarHistorico();
        mostrarPedidosDoMes();
        $("resultado-cartao").scrollIntoView({ behavior: "smooth", block: "start" });
      };
      tr.addEventListener("click", abrir);
      tr.addEventListener("keydown", (evento) => {
        if (evento.key === "Enter") abrir();
      });
      return tr;
    }),
  );

  const rodape = criar("tr");
  const rotulo = criar("td", "", "Total da medição");
  rotulo.colSpan = 6;
  const vazio = criar("td");
  rodape.append(rotulo, criar("td", "num", reais(total)), criar("td", "num", reais(naoCobertoMes)), vazio);
  $("pedidos-mes-total").replaceChildren(...(doMes.length ? [rodape] : []));
}

function atualizar() {
  atualizarTabela();
  atualizarResumo();
  atualizarPedido();
}

function atualizarTudo() {
  atualizar();
  mostrarResultado();
  mostrarHistorico();
  mostrarPedidosDoMes();
}

function avisar(erro) {
  $("aviso").textContent = erro.message;
  $("aviso").hidden = false;
}

// chamado na primeira leitura e sempre que alguém altera o /ppu
function receber(dados) {
  const linhasAntes = codigosDaUnidade().join("|");
  ppu = dados.ppu;
  saldos = Object.fromEntries(Object.entries(ppu).map(([n, linha]) => [n, linha.saldo_atual]));
  historico = dados.pedidos;
  naoCoberto = dados.naoCoberto;

  if (!historico.some((p) => p.id === selecionado)) selecionado = historico.at(-1)?.id ?? null;
  if (escolha.linha && !(escolha.linha in ppu)) escolha.linha = null;
  for (const n of [...escolha.cobrir]) if (!(n in ppu)) escolha.cobrir.delete(n);

  preencherUnidades();
  if (codigosDaUnidade().join("|") !== linhasAntes || !linhas.size) montarTabela();
  $("carregando").hidden = true;
  atualizarTudo();
}

function falharLeitura(erro) {
  $("carregando").hidden = true;
  $("sem-unidade").hidden = false;
  $("sem-unidade").textContent =
    erro?.code === "PERMISSION_DENIED" || /permission/i.test(erro?.message ?? "")
      ? "Sem permissão para ler o /ppu. Confira as regras do Realtime Database."
      : `Não consegui ler o banco: ${erro?.message ?? erro}`;
}

function mensagemDeLogin(erro) {
  const mensagens = {
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/invalid-email": "E-mail inválido.",
    "auth/user-disabled": "Este usuário está desativado.",
    "auth/too-many-requests": "Muitas tentativas. Espere alguns minutos e tente de novo.",
    "auth/network-request-failed": "Sem conexão com o Firebase. Confira a internet.",
  };
  return mensagens[erro?.code] ?? "Não consegui entrar. Tente de novo.";
}

$("form-login").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const botao = $("entrar");
  $("erro-login").hidden = true;
  botao.disabled = true;
  botao.textContent = "Entrando...";
  try {
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("senha").value);
    $("senha").value = "";
  } catch (erro) {
    $("erro-login").textContent = mensagemDeLogin(erro);
    $("erro-login").hidden = false;
  } finally {
    botao.disabled = false;
    botao.textContent = "Entrar";
  }
});

$("sair").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (atual) => {
  usuario = atual;
  $("tela-login").hidden = Boolean(atual);
  $("tela-app").hidden = !atual;
  pararDeObservar?.();
  pararDeObservar = null;

  if (!atual) {
    $("email").focus();
    return;
  }
  $("usuario").textContent = atual.email;
  $("carregando").hidden = false;
  pararDeObservar = observar(receber, falharLeitura);
});

for (const campo of ["projeto-codigo", "projeto-nome"]) {
  $(campo).addEventListener("input", () => {
    escolha.projeto = { codigo: $("projeto-codigo").value.trim(), nome: $("projeto-nome").value.trim() };
    atualizarPedido();
  });
}

// card com a tabela de páginas × carga horária; destaca a faixa das páginas digitadas no pedido
function abrirTabelaPaginas() {
  const digitadas = usaPaginas() ? lerPaginas().horas : 0;
  $("tabela-paginas").replaceChildren(
    ...FAIXAS_PAGINAS.map((faixa, i) => {
      const tr = criar("tr", faixa.horas === digitadas ? "atual" : "");
      const paginas = i === 0 ? `Até ${faixa.max} páginas` : `De ${faixa.min} a ${faixa.max} páginas`;
      tr.append(criar("td", "", paginas), criar("td", "num", `${faixa.horas} h`));
      return tr;
    }),
  );
  $("modal-paginas").showModal();
  $("fechar-paginas").focus();
}

$("abrir-paginas").addEventListener("click", abrirTabelaPaginas);
$("ver-paginas").addEventListener("click", abrirTabelaPaginas);
$("fechar-paginas").addEventListener("click", () => $("modal-paginas").close());
// clicar fora do card fecha
$("modal-paginas").addEventListener("click", (evento) => {
  if (evento.target === evento.currentTarget) evento.currentTarget.close();
});

// relatório .xlsx com os pedidos do mês escolhido no topo
$("exportar-relatorio").addEventListener("click", async () => {
  const botao = $("exportar-relatorio");
  const pedidos = historico.filter((p) => p.mesMedicao === escolha.mes);
  if (!pedidos.length) return;
  $("aviso-relatorio").hidden = true;
  botao.disabled = true;
  botao.textContent = "Gerando…";
  try {
    await exportarRelatorio({
      mes: escolha.mes,
      rotuloMes: nomeMes(escolha.mes),
      pedidos,
      ppu,
      saldos,
      usuario: usuario?.email ?? "",
      naoCobertoTotal: naoCoberto,
    });
  } catch (erro) {
    $("aviso-relatorio").textContent = erro.message;
    $("aviso-relatorio").hidden = false;
  } finally {
    botao.textContent = "Exportar relatório";
    botao.disabled = historico.every((p) => p.mesMedicao !== escolha.mes);
  }
});

// recolher e expandir a área dos pedidos da medição; a escolha fica guardada neste navegador
function abrirPedidosDoMes(aberto) {
  $("pedidos-mes-alternar").setAttribute("aria-expanded", String(aberto));
  $("pedidos-mes-conteudo").hidden = !aberto;
  try {
    localStorage.setItem("pedidosMesAberto", aberto ? "1" : "0");
  } catch {}
}
let pedidosMesAberto = true;
try {
  pedidosMesAberto = localStorage.getItem("pedidosMesAberto") !== "0";
} catch {}
abrirPedidosDoMes(pedidosMesAberto);
$("pedidos-mes-alternar").addEventListener("click", () => {
  abrirPedidosDoMes($("pedidos-mes-conteudo").hidden);
});

preencherMeses();
$("mes-medicao").addEventListener("change", (evento) => {
  escolha.mes = evento.target.value;
  atualizarPedido();
  mostrarPedidosDoMes();
});

$("unidade").addEventListener("change", (evento) => {
  escolha.un = evento.target.value;
  escolha.linha = null;
  escolha.cobrir.clear();
  $("quantidade").value = "";
  $("paginas").value = "";
  montarTabela();
  atualizar();
});

$("quantidade").addEventListener("input", atualizarPedido);

// as páginas já preenchem a quantidade (carga horária) pela tabela
$("paginas").addEventListener("input", () => {
  const { horas } = lerPaginas();
  if (horas) $("quantidade").value = horas;
  atualizarPedido();
});

$("busca").addEventListener("input", (evento) => {
  const termo = evento.target.value.trim().toLowerCase();
  for (const [n, linha] of linhas) {
    linha.tr.hidden = !`${n} ${ppu[n].item}`.toLowerCase().includes(termo);
  }
});

$("pedido").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const qtd = lerQuantidade();
  if (!temProjeto() || !escolha.un || !escolha.linha || !qtd || !paginasConferem(qtd)) return;
  const paginas = usaPaginas() ? lerPaginas().paginas : null;

  $("aviso").hidden = true;
  const botao = $("enviar");
  botao.disabled = true;
  botao.textContent = "Calculando...";
  // deixa o navegador mostrar o "Calculando..." antes da conta pesada
  await new Promise((pronto) => setTimeout(pronto, 20));

  try {
    const id = await registrarPedido({
      linha: escolha.linha,
      qtd,
      candidatas: [...escolha.cobrir],
      projeto: { ...escolha.projeto },
      mes: escolha.mes,
      usuario: usuario.email,
      paginas,
    });
    selecionado = id;
    escolha.linha = null;
    escolha.cobrir.clear();
    $("quantidade").value = "";
    $("paginas").value = "";
    atualizarTudo();
  } catch (erro) {
    avisar(erro);
  } finally {
    botao.textContent = "Debitar";
    atualizarPedido();
  }
});

// card de confirmação do Desfazer; resolve true só se a pessoa clicar em "Desfazer pedido"
function confirmarDesfazer(pedido) {
  const modal = $("modal-desfazer");
  $("modal-titulo").textContent = `Desfazer o pedido ${pedido.numero}?`;

  const corpo = $("modal-corpo");
  corpo.replaceChildren(
    conta("Projeto", `${pedido.projetoCodigo} · ${pedido.projetoNome}`),
    ...(pedido.mesMedicao ? [conta("Mês da medição", nomeMes(pedido.mesMedicao))] : []),
    conta("Linha", nomeLinha(pedido.linha)),
    conta("Quantidade", `${inteiro(pedido.qtd)} · ${pedido.un}`),
    conta("Valor do pedido", reais(pedido.total), "total"),
  );

  const voltas = Object.entries(pedido.alteracoes).sort(([a], [b]) => porCodigo(a, b));
  if (voltas.length) {
    corpo.append(criar("h3", "subtitulo", "Os saldos voltam para"));
    for (const [n, antes] of voltas) corpo.append(conta(nomeLinha(n), `${inteiro(saldos[n] ?? antes)} → ${inteiro(antes)}`));
  }
  const semCobertura = Math.max((pedido.falta || 0) - (pedido.soma || 0), 0);
  if (semCobertura) corpo.append(criar("p", "nota neutra", `O valor total não coberto diminui ${reais(semCobertura)}.`));
  corpo.append(criar("p", "nota", "O pedido é apagado do histórico e do banco."));

  return new Promise((resolver) => {
    fecharModal = (confirmou) => {
      fecharModal = null;
      if (modal.open) modal.close();
      resolver(confirmou);
    };
    modal.showModal();
    $("modal-cancelar").focus();
  });
}

let fecharModal = null;
$("modal-confirmar").addEventListener("click", () => fecharModal?.(true));
$("modal-cancelar").addEventListener("click", () => fecharModal?.(false));
// Esc fecha o card sem desfazer
$("modal-desfazer").addEventListener("cancel", (evento) => {
  evento.preventDefault();
  fecharModal?.(false);
});
// se o card fechar por outro caminho; um "close" atrasado de uma vez anterior não fecha o card aberto agora
$("modal-desfazer").addEventListener("close", (evento) => {
  if (!evento.currentTarget.open) fecharModal?.(false);
});
// clicar fora do card também
$("modal-desfazer").addEventListener("click", (evento) => {
  if (evento.target === evento.currentTarget) fecharModal?.(false);
});

$("desfazer").addEventListener("click", async () => {
  const ultimo = historico.at(-1);
  if (!ultimo || !(await confirmarDesfazer(ultimo))) return;
  $("desfazer").disabled = true;
  try {
    await desfazerPedido(ultimo.id, usuario.email);
  } catch (erro) {
    avisar(erro);
  } finally {
    atualizarResumo();
  }
});
