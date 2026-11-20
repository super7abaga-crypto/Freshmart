"""Read-only, token-gated data export.

Used to take a logical backup of production while the database is only reachable
from inside Render. Enabled only when BACKUP_TOKEN is set; every call is refused
otherwise. Remove the token (or this router) once the backup has been taken.
"""

from __future__ import annotations

import hmac
from datetime import UTC, datetime

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse

from .. import config, db

router = APIRouter()


@router.get("/backup")
async def export_all(request: Request, x_backup_token: str = Header(default="")):
    if not config.BACKUP_TOKEN:
        return JSONResponse({"error": "Not found."}, status_code=404)
    if not hmac.compare_digest(x_backup_token, config.BACKUP_TOKEN):
        return JSONResponse({"error": "Not authorised."}, status_code=401)

    users = await db.list_users()
    orders = await db.get_all_orders()
    sms = await db.get_store_sms()
    return {
        "exportedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "counts": {"users": len(users), "orders": len(orders), "storeSms": len(sms)},
        "tables": {"users": users, "orders": orders, "store_sms": sms},
    }
