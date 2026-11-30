"""976 · A tabela única de produtos do anticaos, e todas as listas que nascem dela.

Só é produto o que está em `produtos.json`. Nenhuma lista de produto se escreve à mão em
nenhum outro lugar do hub: todas saem daqui. O teste 974 é o guarda dessa regra.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, FrozenSet, List, Tuple

TABELA_PATH = Path(__file__).parent / "produtos.json"

CAMPOS = (
    "codigo", "nome", "familia", "entrega", "a_venda",
    "gratuito", "esteira", "licenca_de_canvas", "enderecos", "nomes_na_maisfy",
)
FAMILIAS = frozenset({"kit", "diagnostico", "combo", "mentoria", "complementar", "assinatura", "externo"})


def _carregar() -> List[Dict[str, Any]]:
    with open(TABELA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)["produtos"]


PRODUTOS: Tuple[Dict[str, Any], ...] = tuple(_carregar())

# Quem é entregue dentro do app.
_NO_APP = tuple(p for p in PRODUTOS if p["entrega"] == "app")

# 553 · quem tem pelo menos um destes ativo é aluno.
# Grátis não conta (todo mundo tem) e complementar não conta sozinho: é como está hoje.
PRODUTOS_DE_ALUNO: FrozenSet[str] = frozenset(
    p["codigo"] for p in _NO_APP
    if p["familia"] in ("kit", "diagnostico", "combo", "mentoria") and not p["gratuito"]
)

# 602 · o Desafio Wi-Fi Humano é instalar os apps do Kit: só Kit ou Combo entra.
KITS_DO_DESAFIO: FrozenSet[str] = frozenset(
    p["codigo"] for p in _NO_APP
    if p["familia"] == "combo" or (p["familia"] == "kit" and p["esteira"] is not None)
)

# A esteira, na ordem.
ESTEIRA: Tuple[str, ...] = tuple(
    p["codigo"] for p in sorted((p for p in _NO_APP if p["esteira"]), key=lambda p: p["esteira"])
)

KITS_COM_LICENCA: FrozenSet[str] = frozenset(p["codigo"] for p in _NO_APP if p["licenca_de_canvas"])

# Grátis: todo aluno logado tem, sem registro de direito.
KITS_GRATUITOS: FrozenSet[str] = frozenset(p["codigo"] for p in PRODUTOS if p["gratuito"])

# Apelido de endereço de canvas -> código do direito.
KIT_ALIASES: Dict[str, str] = {
    endereco: p["codigo"] for p in _NO_APP for endereco in p["enderecos"]
}

# A tranca do crachá (VALID_KITS) e o KIT_ALIASES NÃO saem daqui ainda: são a porta do crachá e têm
# membros próprios. Ficam para a 977, com coluna própria e prova própria.

# O mapa da Maisfy. SÓ para quem é entregue no app: produto de fora não vira direito.
MAISFY_KITS_MAP: Dict[str, List[str]] = {
    p["codigo"]: list(p["nomes_na_maisfy"]) for p in _NO_APP if p["nomes_na_maisfy"]
}

# Todo nome que a Maisfy pode mandar e que a gente conhece (inclusive os de fora do app),
# para a conferência diária não acusar produto conhecido como desconhecido.
NOMES_CONHECIDOS_NA_MAISFY: FrozenSet[str] = frozenset(
    nome for p in PRODUTOS for nome in p["nomes_na_maisfy"]
)


def produto(codigo: str) -> Dict[str, Any] | None:
    for p in PRODUTOS:
        if p["codigo"] == codigo:
            return p
    return None


def nome_do_produto(codigo: str) -> str:
    p = produto(codigo)
    return p["nome"] if p else codigo


# ── 978 · reconhecer um nome vindo da Maisfy, e conferir o banco contra a tabela ──

def _normalizar_nome(nome: str) -> str:
    """Mesma normalização que o webhook da Maisfy usa: sem acento, minúsculo, espaços colapsados."""
    import unicodedata

    if not nome:
        return ""
    nfkd = unicodedata.normalize("NFKD", nome)
    sem_acento = "".join(c for c in nfkd if not unicodedata.combining(c))
    return " ".join(sem_acento.lower().split())


CODIGO_POR_NOME_NA_MAISFY: Dict[str, str] = {
    _normalizar_nome(nome): p["codigo"] for p in PRODUTOS for nome in p["nomes_na_maisfy"]
}


def codigo_por_nome_na_maisfy(nome: str) -> str | None:
    """O código do produto, venha ele de dentro ou de fora do app. None se a tabela não o conhece."""
    return CODIGO_POR_NOME_NA_MAISFY.get(_normalizar_nome(nome))


def e_entregue_fora(codigo: str) -> bool:
    p = produto(codigo)
    return bool(p and p["entrega"] == "fora")


def codigos_estranhos(codigos) -> List[str]:
    """Códigos que existem no banco e não estão na tabela. Só é produto o que está na tabela."""
    conhecidos = {p["codigo"] for p in PRODUTOS}
    return sorted({str(c).strip().lower() for c in codigos} - conhecidos)


def deve_alarmar_venda_sem_entrega(nome_do_produto: str, pago: bool) -> bool:
    """978: pagaram por um produto que a tabela não conhece de jeito nenhum?

    Produto declarado como vendido FORA do app (os Ladrões, o Mentor IA, os PDFs) não alarma:
    não entregar ali é o esperado. O que alarma é o produto que ninguém declarou, porque aí
    entrou dinheiro, nada foi entregue, e isso tem de chegar em alguém.
    """
    if not pago:
        return False
    codigo = codigo_por_nome_na_maisfy(nome_do_produto)
    if codigo is None:
        return True
    return not e_entregue_fora(codigo)


# ── 977 · a tranca do crachá sai da tabela ──

# Canvas que não está aqui não recebe crachá nenhum: é a porta de entrada do canvas.
# São os códigos de quem tem canvas, mais os apelidos que a tranca aceita.
ENDERECOS_DO_CRACHA: FrozenSet[str] = frozenset(
    {p["codigo"] for p in PRODUTOS if p["abre_canvas"]}
    | {a for p in PRODUTOS if p["abre_canvas"] for a in p["apelidos_do_cracha"]}
)
