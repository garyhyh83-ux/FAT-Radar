from __future__ import annotations
import httpx


class LLMClient:
    """DeepSeek（OpenAI 兼容）聊天客户端。"""

    def __init__(self, api_key: str, base_url: str = "https://api.deepseek.com", model: str = "deepseek-chat"):
        self._key = api_key
        self._base = base_url.rstrip("/")
        self._model = model

    async def chat(self, system: str, user: str, temperature: float = 0.6, max_tokens: int = 1200) -> str:
        url = f"{self._base}/chat/completions"
        headers = {"Authorization": f"Bearer {self._key}", "Content-Type": "application/json"}
        payload = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": False,
        }
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
        return data["choices"][0]["message"]["content"]
