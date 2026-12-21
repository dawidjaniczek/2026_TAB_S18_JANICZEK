from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.db import get_connection
from app.migrations import ensure_schema_and_seed
from app.routers import (
    auth,
    bookings,
    client_portal,
    clients,
    contracts,
    groups,
    instructors,
    passes,
    reports,
    schedule,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_schema_and_seed()
    yield


app = FastAPI(title="SwimSchool Manager API", lifespan=lifespan)

# Pozwala frontendowi (React + Vite na porcie 5173) łączyć się z API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(clients.router)
app.include_router(instructors.router)
app.include_router(groups.router)
app.include_router(schedule.router)
app.include_router(bookings.router)
app.include_router(passes.router)
app.include_router(reports.router)
app.include_router(contracts.router)
app.include_router(client_portal.router)


@app.get("/api/health", tags=["System"])
def health_check():
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 AS ok;")
            cur.fetchone()
    return {"status": "ok", "database": "connected"}
