from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.core.settings_store import FEATURES

router = APIRouter()


class SettingsPayload(BaseModel):
    ths_api_key: str | None = None
    ths_base_url: str | None = None
    llm_api_key: str | None = None
    llm_base_url: str | None = None
    llm_model: str | None = None
    features: dict[str, bool] | None = None


@router.get("/api/radar/settings")
async def get_settings(request: Request):
    s = request.app.state.app_settings
    return {"settings": s.masked(), "features": FEATURES}


@router.post("/api/radar/settings")
async def save_settings(request: Request, payload: SettingsPayload):
    s = request.app.state.app_settings
    s.save(payload.model_dump(exclude_none=True))

    # 热更新客户端（内存内替换 key/base_url/model）
    data = s.get()
    ths = request.app.state.ths
    ths.set_config(api_key=data["ths_api_key"], base_url=data["ths_base_url"])
    llm = getattr(request.app.state, "llm", None)
    if llm is not None:
        llm.set_config(api_key=data["llm_api_key"], base_url=data["llm_base_url"], model=data["llm_model"])

    return {"settings": s.masked(), "features": FEATURES}
