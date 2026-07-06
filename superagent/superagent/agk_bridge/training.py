"""AGK GRPO training bridge — triggers and monitors GRPO self-optimization pipelines."""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from .client import global_agk

logger = logging.getLogger(__name__)


@dataclass
class TrainingRun:
    id: str
    status: str = "pending"
    dataset_id: str = ""
    config: dict = field(default_factory=dict)
    metrics: dict = field(default_factory=dict)
    started_at: float = 0.0
    completed_at: float = 0.0
    error: str = ""


class GRPOTrainer:
    def __init__(self, agk_client=None):
        self.client = agk_client or global_agk
        self._runs: dict[str, TrainingRun] = {}
        self._default_config = {
            "learning_rate": 3e-4,
            "num_epochs": 5,
            "batch_size": 16,
            "top_n_generations": 4,
            "kl_coeff": 0.1,
        }

    async def start_training(self, dataset_id: str = "latest", config: dict | None = None) -> str:
        run_id = f"grpo-{int(time.time())}"
        cfg = {**self._default_config, **(config or {})}

        run = TrainingRun(
            id=run_id,
            status="starting",
            dataset_id=dataset_id,
            config=cfg,
            started_at=time.time(),
        )
        self._runs[run_id] = run

        try:
            payload = {
                "dataset": dataset_id,
                **cfg,
            }
            result = await self.client._request("POST", "/train/start", json=payload)
            run.status = result.get("status", "running")
            logger.info(f"GRPO training {run_id} started (dataset={dataset_id})")
        except Exception as e:
            run.status = "failed"
            run.error = str(e)
            logger.error(f"GRPO training {run_id} failed to start: {e}")

        return run_id

    async def check_status(self, run_id: str) -> dict:
        run = self._runs.get(run_id)
        if not run:
            return {"error": "Run not found"}

        try:
            result = await self.client._request("GET", f"/train/status/{run_id}")
            if isinstance(result, dict):
                run.status = result.get("status", run.status)
                run.metrics = result.get("metrics", {})
                if result.get("status") in ("completed", "failed"):
                    run.completed_at = time.time()
        except Exception:
            pass

        return {
            "id": run.id,
            "status": run.status,
            "dataset_id": run.dataset_id,
            "metrics": run.metrics,
            "error": run.error,
            "duration": (run.completed_at or time.time()) - run.started_at if run.started_at else 0,
        }

    async def get_metrics(self, run_id: str) -> dict:
        run = self._runs.get(run_id)
        if not run:
            return {"error": "Run not found"}
        try:
            result = await self.client._request("GET", f"/train/metrics/{run_id}")
            return result if isinstance(result, dict) else {"raw": result}
        except Exception as e:
            return {"error": str(e), "cached": run.metrics}

    async def list_runs(self, limit: int = 20) -> list[dict]:
        runs = sorted(self._runs.values(), key=lambda r: r.started_at, reverse=True)[:limit]
        return [
            {
                "id": r.id,
                "status": r.status,
                "dataset": r.dataset_id,
                "duration": (r.completed_at or time.time()) - r.started_at if r.started_at else 0,
            }
            for r in runs
        ]

    def get_run(self, run_id: str) -> TrainingRun | None:
        return self._runs.get(run_id)

    async def export_data(self, run_id: str) -> str:
        try:
            result = await self.client._request("GET", f"/train/export/{run_id}")
            return json.dumps(result, indent=2) if isinstance(result, dict) else str(result)
        except Exception as e:
            return json.dumps({"error": str(e)})


global_trainer = GRPOTrainer()
