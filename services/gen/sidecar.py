"""PyInstaller entrypoint for the bundled generation service."""

from __future__ import annotations

import os
import threading
import time

import uvicorn

from app.main import app


def _watch_parent() -> None:
    """Exit when the Tauri parent dies, even on SIGKILL/crash."""
    raw = os.environ.get("AIGM_PARENT_PID")
    if not raw:
        return
    try:
        parent = int(raw)
    except ValueError:
        return

    while True:
        time.sleep(1.0)
        try:
            os.kill(parent, 0)
        except ProcessLookupError:
            os._exit(0)
        except PermissionError:
            continue


def main() -> None:
    threading.Thread(target=_watch_parent, daemon=True).start()
    port = int(os.environ.get("AIGM_GEN_PORT", "8787"))
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=port,
        log_level="info",
        access_log=False,
    )


if __name__ == "__main__":
    main()
