"""What the scheduled task runs: a sync with no window, writing its result to sync.log."""
import sys

from config import ROOT

with open(ROOT / "sync.log", "w", encoding="utf-8", buffering=1) as log:
    sys.stdout = sys.stderr = log
    import traceback
    from datetime import datetime

    print(datetime.now().isoformat(timespec="seconds"))
    try:
        import sync

        failed = sync.main()
    except Exception:
        traceback.print_exc()
        failed = True
sys.exit(bool(failed))
