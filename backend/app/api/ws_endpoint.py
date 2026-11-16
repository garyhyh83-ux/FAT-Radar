from __future__ import annotations
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()


@router.websocket("/ws/radar")
async def ws_radar(websocket: WebSocket):
    await websocket.app.state.ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()  # 心跳占位，推送由 broadcast 驱动
    except WebSocketDisconnect:
        websocket.app.state.ws_manager.disconnect(websocket)
