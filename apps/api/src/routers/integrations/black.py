"""1001 · Emissão manual do certificado Neuroestrategista Black pelo administrador.

POST /api/v1/integrations/black/emitir
Restrito ao administrador (role_id == 1 em DEFAULT_ORG_ID, via pode_emitir_black).
Não cria rota de revogação (fora da 1001).
"""

from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from src.core.events.database import get_db_session
from src.db.kit_certificates import KitCertificate
from src.db.kit_entitlements import KitEntitlement
from src.db.user_organizations import UserOrganization
from src.db.users import AnonymousUser, User
from src.security.api_token_utils import reject_api_token_access
from src.security.auth import get_current_user
from src.services.apps.black import (
    JA_EMITIDO,
    KIT_CERTIFICADO_BLACK,
    SEM_MENTORIA,
    TITULO_BLACK,
    VIA_BLACK,
    decidir_emissao_black,
    pode_emitir_black,
)
from src.services.certificates.constants import generate_certificate_code

logger = logging.getLogger(__name__)
router = APIRouter()


class EmitirBlackBody(BaseModel):
    user_id: Optional[int] = Field(default=None, gt=0)
    email: Optional[str] = None

    @model_validator(mode="after")
    def _exigir_identificador(self) -> "EmitirBlackBody":
        email_limpo = (self.email or "").strip().lower()
        self.email = email_limpo or None
        if self.user_id is None and self.email is None:
            raise ValueError("Informe user_id ou email do aluno.")
        return self


def _get_default_org_id() -> int:
    return int(os.environ.get("DEFAULT_ORG_ID", "1"))


def _exigir_usuario_autenticado(current_user: Any) -> int:
    reject_api_token_access(current_user)
    user_id = getattr(current_user, "id", None)
    if isinstance(current_user, AnonymousUser) or not user_id or user_id == 0:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autenticação necessária",
        )
    return int(user_id)


def _serializar_certificado(cert: KitCertificate, *, ja_emitido: bool) -> dict[str, Any]:
    issued_iso = (
        cert.issued_at.isoformat()
        if hasattr(cert.issued_at, "isoformat")
        else str(cert.issued_at)
    )
    return {
        "code": cert.code,
        "url": f"https://hub.souanticaos.app/certificado/{cert.code}",
        "kit": cert.kit,
        "entitlement_id": cert.entitlement_id,
        "full_name": cert.full_name,
        "formal_title": cert.formal_title,
        "via": cert.via,
        "issued_at": issued_iso,
        "ja_emitido": ja_emitido,
    }


async def _buscar_aluno(db_session: AsyncSession, body: EmitirBlackBody) -> User:
    if body.user_id is not None:
        user = await db_session.get(User, body.user_id)
        if user is not None and body.email is not None:
            if (user.email or "").strip().lower() != body.email:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="user_id e email não correspondem ao mesmo aluno",
                )
    else:
        user = (
            await db_session.execute(
                select(User).where(func.lower(User.email) == body.email)
            )
        ).scalars().first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Aluno não encontrado",
        )
    return user


@router.post(
    "/emitir",
    summary=f"Emite manualmente o certificado {TITULO_BLACK} (somente admin)",
    status_code=status.HTTP_200_OK,
)
async def emitir_certificado_black(
    body: EmitirBlackBody,
    db_session: AsyncSession = Depends(get_db_session),
    current_user: Any = Depends(get_current_user),
) -> dict[str, Any]:
    caller_id = _exigir_usuario_autenticado(current_user)
    default_org_id = _get_default_org_id()

    caller_org = (
        await db_session.execute(
            select(UserOrganization).where(
                UserOrganization.user_id == caller_id,
                UserOrganization.org_id == default_org_id,
            )
        )
    ).scalars().first()
    role_id = caller_org.role_id if caller_org is not None else None
    if not pode_emitir_black(role_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acesso restrito ao administrador",
        )

    user = await _buscar_aluno(db_session, body)
    target_user_id = int(user.id)
    agora = datetime.now(timezone.utc)

    direitos = (
        await db_session.execute(
            select(KitEntitlement)
            .where(KitEntitlement.user_id == target_user_id)
            .order_by(KitEntitlement.id.asc())
        )
    ).scalars().all()
    certificados = (
        await db_session.execute(
            select(KitCertificate).where(KitCertificate.user_id == target_user_id)
        )
    ).scalars().all()

    decisao, entitlement_id = decidir_emissao_black(direitos, certificados, agora)

    if decisao == JA_EMITIDO:
        existente = next(
            (c for c in certificados if c.kit == KIT_CERTIFICADO_BLACK), None
        )
        assert existente is not None
        return _serializar_certificado(existente, ja_emitido=True)

    if decisao == SEM_MENTORIA:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Aluno não possui matrícula ativa na mentoria para emitir o certificado {TITULO_BLACK}.",
        )

    first_name = (user.first_name or "").strip()
    last_name = (user.last_name or "").strip()
    full_name = f"{first_name} {last_name}".strip()
    if not full_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Aluno sem nome e sobrenome no perfil do hub para emitir o certificado.",
        )

    org_id = next(
        (d.org_id for d in direitos if d.id == entitlement_id), default_org_id
    )

    while True:
        code = generate_certificate_code(10)
        code_exists = (
            await db_session.execute(
                select(KitCertificate).where(KitCertificate.code == code)
            )
        ).scalars().first()
        if not code_exists:
            break

    cert = KitCertificate(
        code=code,
        user_id=target_user_id,
        org_id=org_id,
        kit=KIT_CERTIFICADO_BLACK,
        entitlement_id=entitlement_id,
        full_name=full_name,
        formal_title=TITULO_BLACK,
        issued_at=agora,
        via=VIA_BLACK,
        created_at=agora,
        updated_at=agora,
    )
    try:
        db_session.add(cert)
        await db_session.commit()
        await db_session.refresh(cert)
    except IntegrityError:
        await db_session.rollback()
        existente = (
            await db_session.execute(
                select(KitCertificate).where(
                    KitCertificate.user_id == target_user_id,
                    KitCertificate.kit == KIT_CERTIFICADO_BLACK,
                )
            )
        ).scalars().first()
        if existente is not None:
            return _serializar_certificado(existente, ja_emitido=True)
        return {
            "kit": KIT_CERTIFICADO_BLACK,
            "entitlement_id": entitlement_id,
            "full_name": full_name,
            "formal_title": TITULO_BLACK,
            "via": VIA_BLACK,
            "ja_emitido": True,
        }

    logger.info(
        "[Black] certificado emitido admin_user_id=%s user_id=%s entitlement_id=%s issued_at=%s code=%s",
        caller_id,
        target_user_id,
        entitlement_id,
        agora.isoformat(),
        cert.code,
    )
    return _serializar_certificado(cert, ja_emitido=False)
