from fastapi import FastAPI

app = FastAPI(title="invisible-crew")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
