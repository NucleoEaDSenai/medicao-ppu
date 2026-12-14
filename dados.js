// Camada de dados: tudo fica no nó /ppu do Realtime Database.
// As linhas da PPU são os filhos de /ppu (10, 11, 20...), os pedidos ficam em /ppu/pedidos
// e o total que ficou sem cobertura fica em /ppu/valor_nao_coberto_centavos.

import { debitar } from "./algoritmo.js";
import { db, onValue, push, ref, runTransaction } from "./firebase.js";
import { montarEvidencias, UN_PAGINAS } from "./paginas.js";

const NO_PPU = "ppu";
const NO_PEDIDOS = "pedidos";
// soma, pedido a pedido, do valor que ficou sem cobertura (falta - soma), em centavos
const NO_NAO_COBERTO = "valor_nao_coberto_centavos";

const semCobertura = (pedido) => Math.max((pedido.falta || 0) - (pedido.soma || 0), 0);

// valor guardado no banco; se o campo ainda não existir, parte da soma dos pedidos que já existem
function naoCobertoAtual(no, pedidos) {
  const guardado = no?.[NO_NAO_COBERTO];
  return typeof guardado === "number" ? guardado : pedidos.reduce((total, p) => total + semCobertura(p), 0);
}

// o banco guarda objetos de chaves numéricas como lista às vezes; aqui sempre vira objeto
function paraObjeto(valor) {
  if (!valor) return {};
  if (Array.isArray(valor)) return Object.fromEntries(valor.map((v, i) => [String(i), v]).filter(([, v]) => v != null));
  return valor;
}

function separar(no) {
  const ppu = {};
  for (const [n, linha] of Object.entries(paraObjeto(no))) {
    if (n !== NO_PEDIDOS && linha && typeof linha.preco_centavos === "number") ppu[n] = linha;
  }
  const pedidos = Object.entries(paraObjeto(no?.[NO_PEDIDOS]))
    .map(([id, pedido]) => ({
      ...pedido,
      id,
      combinacao: paraObjeto(pedido.combinacao),
      alteracoes: paraObjeto(pedido.alteracoes),
      candidatas: Array.isArray(pedido.candidatas) ? pedido.candidatas : Object.values(pedido.candidatas || {}),
      evidencias: Array.isArray(pedido.evidencias) ? pedido.evidencias : Object.values(pedido.evidencias || {}),
    }))
    .sort((a, b) => a.numero - b.numero);
  return { ppu, pedidos, naoCoberto: naoCobertoAtual(no, pedidos) };
}

// chama aoMudar({ppu, pedidos, naoCoberto}) agora e a cada alteração feita por qualquer pessoa
export function observar(aoMudar, aoFalhar) {
  return onValue(ref(db, NO_PPU), (foto) => aoMudar(separar(foto.val())), aoFalhar);
}

// transação: se duas pessoas debitarem juntas, o Firebase refaz a conta com o saldo mais novo
// paginas: só nos pedidos em "Carga horária"; vira as evidências do pedido
// mes: mês da medição no formato "AAAA-MM"
export async function registrarPedido({ linha, qtd, candidatas, projeto, mes, usuario, paginas = null }) {
  const id = push(ref(db, `${NO_PPU}/${NO_PEDIDOS}`)).key;
  let erro = null;

  const { committed } = await runTransaction(ref(db, NO_PPU), (atual) => {
    // na primeira chamada o SDK pode não ter os dados ainda; devolver o mesmo valor faz ele buscar e repetir
    if (!atual) return atual;
    erro = null;
    const { ppu, pedidos, naoCoberto } = separar(atual);
    const saldos = Object.fromEntries(Object.entries(ppu).map(([n, l]) => [n, l.saldo_atual]));
    try {
      const { saldos: novos, resultado } = debitar(ppu, saldos, { linha, qtd, candidatas });
      const alteracoes = {};
      for (const n of Object.keys(novos)) {
        if (novos[n] !== saldos[n]) {
          alteracoes[n] = saldos[n];
          atual[n].saldo_atual = novos[n];
        }
      }
      const comPaginas = ppu[linha].un === UN_PAGINAS && paginas;
      atual[NO_PEDIDOS] = paraObjeto(atual[NO_PEDIDOS]);
      atual[NO_PEDIDOS][id] = {
        ...resultado,
        // o Firebase não aceita undefined: os campos de páginas só entram quando existem
        ...(comPaginas ? { paginas, evidencias: montarEvidencias(resultado, paginas) } : {}),
        numero: (pedidos.at(-1)?.numero || 0) + 1,
        data: new Date().toISOString(),
        un: ppu[linha].un,
        projetoCodigo: projeto.codigo,
        projetoNome: projeto.nome,
        ...(mes ? { mesMedicao: mes } : {}),
        usuario,
        alteracoes,
      };
      atual[NO_NAO_COBERTO] = naoCoberto + semCobertura(resultado);
      return atual;
    } catch (falha) {
      erro = falha;
      return undefined; // cancela a transação
    }
  });

  if (erro) throw erro;
  if (!committed) throw new Error("O débito não foi gravado. Tente de novo.");
  return id;
}

// só desfaz o último pedido do banco, e só se ele for de quem está pedindo
export async function desfazerPedido(id, usuario) {
  let erro = null;

  const { committed } = await runTransaction(ref(db, NO_PPU), (atual) => {
    if (!atual) return atual;
    erro = null;
    const { pedidos, naoCoberto } = separar(atual);
    const ultimo = pedidos.at(-1);
    if (!ultimo || ultimo.id !== id) {
      erro = new Error("Outra pessoa debitou depois deste pedido. Só o último pedido pode ser desfeito.");
      return undefined;
    }
    if (ultimo.usuario !== usuario) {
      erro = new Error("Só quem fez o pedido pode desfazê-lo.");
      return undefined;
    }
    for (const [n, saldo] of Object.entries(ultimo.alteracoes)) {
      if (atual[n]) atual[n].saldo_atual = saldo;
    }
    atual[NO_PEDIDOS] = paraObjeto(atual[NO_PEDIDOS]);
    delete atual[NO_PEDIDOS][id];
    atual[NO_NAO_COBERTO] = Math.max(naoCoberto - semCobertura(ultimo), 0);
    return atual;
  });

  if (erro) throw erro;
  if (!committed) throw new Error("O pedido não foi desfeito. Tente de novo.");
}
