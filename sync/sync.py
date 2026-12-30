"""Pull everything into data/fitness.json, then send it to the web app if one is set up.

Add --full to read the whole Garmin history again.
"""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone

import requests

import garmin
import hevy
import nutrition_csv
from config import DATA, SNAPSHOT, load_env


def empty():
    return {"sources": {}, "garminDays": {}, "hevyDays": {}, "csvDays": {}, "workouts": {}, "activities": {}}


def combine(state):
    """Merge the per-source records into what the dashboard reads."""
    days = {}
    # Later sources win: Garmin's scale readings and food log over Hevy, a food CSV over both.
    for source in ("hevyDays", "garminDays", "csvDays"):
        for d, fields in state[source].items():
            days.setdefault(d, {}).update({k: v for k, v in fields.items() if v is not None})

    workouts = [dict(w) for w in state["workouts"].values()]
    activities = []
    for a in state["activities"].values():
        # The watch and Hevy often record the same gym session. Keep one, with the watch's heart rate.
        twin = next(
            (w for w in workouts if a["type"] == "strength_training" and w["date"] == a["date"] and "hr" not in w), None
        )
        if twin:
            twin["hr"], twin["kcal"] = a["hr"], a["kcal"]
        else:
            activities.append(a)
    newest = lambda x: x["start"][:19]
    return {
        "synced": datetime.now(timezone.utc).isoformat(),
        "sources": state["sources"],
        "days": dict(sorted(days.items())),
        "workouts": sorted(workouts, key=newest, reverse=True),
        "activities": sorted(activities, key=newest, reverse=True),
    }


def run_hevy(state):
    key = os.environ["HEVY_API_KEY"]
    started = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    since = state["sources"].get("hevy", {}).get("cursor")
    state["hevyDays"] = hevy.sync(key, since, state["workouts"])
    return {"cursor": started}


def run_garmin(state):
    end = date.today()
    history = int(os.environ.get("HISTORY_DAYS") or 180)
    start = end - timedelta(days=history)
    last = state["sources"].get("garmin", {}).get("last")
    if last and "--full" not in sys.argv:
        # Go back two weeks before the last good sync: Garmin revises recent days.
        start = max(start, date.fromisoformat(last[:10]) - timedelta(days=14))
    raw, missing = garmin.fetch(start, end)
    days, activities = garmin.parse(raw)
    for d, fields in days.items():
        state["garminDays"].setdefault(d, {}).update(fields)
    if "activities" in raw:
        kept = {k: a for k, a in state["activities"].items() if a["date"] < start.isoformat()}
        state["activities"] = kept | {a["id"]: a for a in activities}
    return {"missing": missing}


def run_csv(state):
    state["csvDays"] = nutrition_csv.read_all(DATA / "nutrition")
    return {}


def run_to_garmin(state):
    import to_garmin

    to_garmin.run(state, os.environ["SEND_TO_GARMIN_FROM"].strip())
    return {}


def main():
    load_env()
    (DATA / "nutrition").mkdir(parents=True, exist_ok=True)
    state_file = DATA / "state.json"
    state = json.loads(state_file.read_text(encoding="utf-8")) if state_file.exists() else empty()

    failed = False
    jobs = {"garmin": run_garmin, "foodCsv": run_csv}
    if os.environ.get("HEVY_API_KEY"):
        jobs = {"hevy": run_hevy, **jobs}
    else:
        print("hevy: skipped, no HEVY_API_KEY in .env")
    if os.environ.get("SEND_TO_GARMIN_FROM"):
        jobs["hevyToGarmin"] = run_to_garmin  # last, so today's workouts and weight are in
    for name, job in jobs.items():
        previous = state["sources"].get(name, {})
        try:
            info = job(state)
            state["sources"][name] = {**info, "ok": True, "last": datetime.now(timezone.utc).isoformat()}
            print(f"{name}: ok")
        except Exception as err:  # one broken source must not stop the others
            failed = True
            state["sources"][name] = {**previous, "ok": False, "error": f"{type(err).__name__}: {err}"[:200]}
            print(f"{name}: FAILED - {err}")

    state_file.write_text(json.dumps(state), encoding="utf-8")
    snapshot = combine(state)
    SNAPSHOT.write_text(json.dumps(snapshot), encoding="utf-8")
    print(f"{len(snapshot['days'])} days, {len(snapshot['workouts'])} workouts, {len(snapshot['activities'])} activities")

    if os.environ.get("APP_URL"):
        r = requests.post(
            os.environ["APP_URL"].rstrip("/") + "/api/ingest",
            headers={"Authorization": f"Bearer {os.environ['SYNC_TOKEN']}"},
            json=snapshot,
            timeout=60,
        )
        r.raise_for_status()
        print("Sent to the web app.")
    return failed


if __name__ == "__main__":
    sys.exit(main())
