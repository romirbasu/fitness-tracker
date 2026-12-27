from datetime import datetime

import requests

BASE = "https://api.hevyapp.com/v1"


def pages(key, path, field, size=10, **params):
    page = 1
    while True:
        r = requests.get(
            f"{BASE}/{path}",
            headers={"api-key": key},
            params={"page": page, "pageSize": size, **params},
            timeout=30,
        )
        if r.status_code == 401:
            raise RuntimeError("Hevy rejected the API key")
        if r.status_code == 404:  # an empty list
            return
        r.raise_for_status()
        body = r.json()
        yield from body.get(field) or []
        if page >= (body.get("page_count") or 0):
            return
        page += 1


def local(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone()


def slim_workout(w, muscles):
    start, end = local(w["start_time"]), local(w["end_time"])
    return {
        "id": w["id"],
        "date": start.date().isoformat(),
        "start": start.isoformat(),
        "title": w["title"],
        "minutes": round((end - start).total_seconds() / 60),
        "exercises": [
            {
                "name": e["title"],
                "muscle": muscles.get(e["exercise_template_id"], "other"),
                "sets": [
                    {
                        "type": s.get("type") or "normal",
                        "kg": s.get("weight_kg"),
                        "reps": s.get("reps"),
                        "m": s.get("distance_meters"),
                        "s": s.get("duration_seconds"),
                    }
                    for s in e["sets"]
                ],
            }
            for e in w["exercises"]
        ],
    }


def sync(key, since, workouts):
    """Update `workouts` (id -> workout) in place and return {date: weight fields}."""
    muscles = {
        t["id"]: t["primary_muscle_group"]
        for t in pages(key, "exercise_templates", "exercise_templates", size=100)
    }
    if since:
        # Events come newest first, so the first one seen for a workout wins.
        seen = set()
        for ev in pages(key, "workouts/events", "events", since=since):
            wid = ev["id"] if ev["type"] == "deleted" else ev["workout"]["id"]
            if wid in seen:
                continue
            seen.add(wid)
            if ev["type"] == "deleted":
                workouts.pop(wid, None)
            else:
                workouts[wid] = slim_workout(ev["workout"], muscles)
    else:
        for w in pages(key, "workouts", "workouts"):
            workouts[w["id"]] = slim_workout(w, muscles)

    return {
        m["date"]: {"weight": m.get("weight_kg"), "bodyfat": m.get("fat_percent")}
        for m in pages(key, "body_measurements", "body_measurements")
    }
