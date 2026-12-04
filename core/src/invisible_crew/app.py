from fastapi import FastAPI

from invisible_crew.errors import register_error_handlers

app = FastAPI(title="invisible-crew")
register_error_handlers(app)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
