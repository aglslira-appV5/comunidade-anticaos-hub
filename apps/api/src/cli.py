"""978 · CLI do hub: conferência dos códigos de produto do banco contra a tabela única."""

from __future__ import annotations

import asyncio
import os

import typer
from sqlalchemy.ext.asyncio import create_async_engine
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from config.config import get_learnhouse_config
from src.db.kit_entitlements import KitEntitlement
from src.services.entitlements.produtos import codigos_estranhos

cli = typer.Typer()


def _to_async_url(url: str) -> str:
    if "+asyncpg" in url:
        return url
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return url


def _obter_sql_url() -> str:
    url = os.environ.get("LEARNHOUSE_SQL_CONNECTION_STRING") or os.environ.get("DATABASE_URL")
    if url:
        return url
    learnhouse_config = get_learnhouse_config()
    return str(learnhouse_config.database_config.sql_connection_string)  # type: ignore


async def _conferir_produtos_async() -> list[str]:
    sql_url = _obter_sql_url()
    async_engine = create_async_engine(_to_async_url(sql_url), echo=False, pool_pre_ping=True)
    try:
        async with AsyncSession(async_engine, expire_on_commit=False) as db_session:
            stmt = select(KitEntitlement.kit).distinct()
            codigos = (await db_session.execute(stmt)).scalars().all()
            return codigos_estranhos(codigos)
    finally:
        await async_engine.dispose()


@cli.command(name="conferir-produtos")
def conferir_produtos() -> None:
    """Confere os códigos distintos de kit_entitlement no banco contra a tabela única de produtos."""
    estranhos = asyncio.run(_conferir_produtos_async())
    if estranhos:
        for codigo in estranhos:
            print(codigo)
        raise typer.Exit(code=1)
    print("OK")


@cli.command()
def main() -> None:
    cli()


if __name__ == "__main__":
    cli()
