"""1001 · quando o admin pode emitir o certificado Neuroestrategista Black, puro: sem banco, sem importar nada pesado.

Regra do André (01/12): o Black é só de quem concluiu a mentoria e nunca é escolhido. Quem emite é o admin (papel 1),
manualmente. Só se emite para quem está MATRICULADO na mentoria (direito `mentoria` não revogado e não vencido).
Emitir de novo não duplica. O certificado fica preso ao direito da mentoria: revogada a matrícula, o Black deixa de valer
(a regra de mentoria_concluida da 997 já lê isso).
"""

from datetime import datetime, timezone
from typing import Iterable, Optional

KIT_MENTORIA = "mentoria"
KIT_CERTIFICADO_BLACK = "neuro_black"
TITULO_BLACK = "Neuroestrategista Black"
VIA_BLACK = "admin"
ADMIN_ROLE_ID = 1

EMITIR = "emitir"
JA_EMITIDO = "ja_emitido"
SEM_MENTORIA = "sem_mentoria"


def pode_emitir_black(role_id: Optional[int]) -> bool:
    return role_id == ADMIN_ROLE_ID


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _matricula_valida(direito, agora: datetime) -> bool:
    if direito.kit != KIT_MENTORIA or direito.revoked_at is not None:
        return False
    return direito.expires_at is None or _utc(direito.expires_at) > _utc(agora)


def decidir_emissao_black(direitos: Iterable, certificados: Iterable, agora: datetime) -> tuple[str, Optional[int]]:
    """Devolve (decisao, id_do_direito_da_mentoria). Já tem o Black: JA_EMITIDO. Sem matrícula válida: SEM_MENTORIA."""
    if any(c.kit == KIT_CERTIFICADO_BLACK for c in certificados):
        return JA_EMITIDO, None
    validos = [d for d in direitos if _matricula_valida(d, agora)]
    if not validos:
        return SEM_MENTORIA, None
    return EMITIR, validos[0].id
