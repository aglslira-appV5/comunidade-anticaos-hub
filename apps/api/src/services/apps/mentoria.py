"""997 · a regra da "mentoria concluída" (Caminho anticaos), pura: sem banco, sem importar nada pesado.

Concluída = matriculado na mentoria (direito `mentoria` não revogado e não vencido) E com o certificado
Neuroestrategista Black (`neuro_black`) cujo direito, se houver, não foi revogado. Decisão do André (01/12).
"""

from datetime import datetime, timezone
from typing import Iterable

KIT_MENTORIA = "mentoria"
KIT_CERTIFICADO_BLACK = "neuro_black"


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _matriculado(direito, agora: datetime) -> bool:
    if direito.kit != KIT_MENTORIA or direito.revoked_at is not None:
        return False
    return direito.expires_at is None or _utc(direito.expires_at) > _utc(agora)


def mentoria_concluida(direitos: Iterable, certificados: Iterable, revogados: set, agora: datetime) -> bool:
    if not any(_matriculado(d, agora) for d in direitos):
        return False
    return any(
        c.kit == KIT_CERTIFICADO_BLACK and (c.entitlement_id is None or c.entitlement_id not in revogados)
        for c in certificados
    )
