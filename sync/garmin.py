import json
from datetime import datetime, timedelta, timezone

from garminconnect import Garmin

from config import DATA, GARMIN_TOKENS

NUTRITION = (
    'query {{ calorieSummaryDailyStats(startDate: "{0}", endDate: "{1}", currentDate: "{1}") '
    "{{ dailyNutritionContents {{ mealDate nutritionContent {{ calories carbs fat protein }} "
    "nutritionGoals {{ calories protein }} }} }} }}"
)


def first(row, *names):
    """First value present, looking in the row and in its nested `values`."""
    for source in (row.get("values") or {}, row):
        for name in names:
            if source.get(name) is not None:
                return source[name]
    return None


def minutes(seconds):
    return None if seconds is None else round(seconds / 60)


def clock(ms):
    """Minutes after midnight. Garmin stores local time as if it were UTC."""
    if ms is None:
        return None
    t = datetime.fromtimestamp(ms / 1000, timezone.utc)
    return t.hour * 60 + t.minute


def parse(raw):
    """Turn raw Garmin responses into {date: fields} and a list of activities."""
    days = {}

    def put(date, **fields):
        days.setdefault(date, {}).update({k: v for k, v in fields.items() if v is not None})

    for r in raw.get("steps") or []:
        put(r["calendarDate"], steps=r.get("totalSteps") or None)  # 0 means the watch was off
    for r in raw.get("rhr") or []:
        put(r["calendarDate"], rhr=r["value"])
    for r in raw.get("sleep") or []:
        put(
            r["calendarDate"],
            sleep=minutes(first(r, "totalSleepTimeInSeconds", "sleepTimeSeconds")),
            deep=minutes(first(r, "deepTime", "deepSleepSeconds")),
            rem=minutes(first(r, "remTime", "remSleepSeconds")),
            wake=clock(first(r, "localSleepEndTimeInMillis")),
            sleepScore=first(r, "sleepScore", "overallSleepScore"),
        )
    for r in (raw.get("hrv") or {}).get("hrvSummaries") or []:
        base = r.get("baseline") or {}
        put(
            r["calendarDate"],
            hrv=r.get("lastNightAvg"),
            hrvLow=base.get("balancedLow"),
            hrvHigh=base.get("balancedUpper"),
        )
    # Garmin recalculates readiness during the day; keep the first score of the morning.
    for r in sorted(raw.get("readiness") or [], key=lambda r: r.get("timestamp") or "", reverse=True):
        if r.get("validSleep") is not False:  # without sleep the score is only a guess
            put(r["calendarDate"], readiness=r.get("score"))
    for r in (raw.get("weight") or {}).get("dateWeightList") or []:
        if r.get("weight"):
            put(r["calendarDate"], weight=round(r["weight"] / 1000, 2), bodyfat=r.get("bodyFat"))
    summary = ((raw.get("nutrition") or {}).get("data") or {}).get("calorieSummaryDailyStats") or {}
    for r in summary.get("dailyNutritionContents") or []:
        food, goal = r.get("nutritionContent") or {}, r.get("nutritionGoals") or {}
        if food.get("calories"):
            put(
                r["mealDate"],
                kcal=food["calories"],
                protein=food.get("protein"),
                carbs=food.get("carbs"),
                fat=food.get("fat"),
                kcalGoal=goal.get("calories"),
                proteinGoal=goal.get("protein"),
            )

    activities = [
        {
            "id": str(a["activityId"]),
            "date": a["startTimeLocal"][:10],
            "start": a["startTimeLocal"].replace(" ", "T"),
            "type": (a.get("activityType") or {}).get("typeKey", "other"),
            "title": a.get("activityName") or "Activity",
            "minutes": round((a.get("duration") or 0) / 60),
            "km": round((a.get("distance") or 0) / 1000, 2) or None,
            "hr": a.get("averageHR"),
            "kcal": a.get("calories"),
        }
        for a in raw.get("activities") or []
        if (a.get("activityType") or {}).get("typeKey") != "stop_watch"
    ]
    return days, activities


def fetch(start, end):
    """Fetch each metric on its own, so one that the watch lacks doesn't stop the rest."""
    g = Garmin()
    g.login(GARMIN_TOKENS)
    s, e = start.isoformat(), end.isoformat()

    def in_chunks(call, days=28):
        out, at = [], start
        while at <= end:
            stop = min(at + timedelta(days=days - 1), end)
            out.append(call(at.isoformat(), stop.isoformat()))
            at = stop + timedelta(days=1)
        return out

    def hrv():
        parts = in_chunks(g.get_hrv_data_range)
        return {"hrvSummaries": [r for p in parts if p for r in p.get("hrvSummaries") or []]}

    def nutrition():
        parts = in_chunks(lambda a, b: g.query_garmin_graphql({"query": NUTRITION.format(a, b)}))
        rows = []
        for p in parts:
            stats = ((p or {}).get("data") or {}).get("calorieSummaryDailyStats") or {}
            rows += stats.get("dailyNutritionContents") or []
        return {"data": {"calorieSummaryDailyStats": {"dailyNutritionContents": rows}}}

    calls = {
        "activities": lambda: g.get_activities_by_date(s, e),
        "steps": lambda: g.get_daily_steps(s, e),
        "rhr": lambda: g.get_rhr_daily(s, e),
        "sleep": lambda: g.get_sleep_daily(s, e),
        "hrv": hrv,
        "readiness": lambda: [r for p in in_chunks(g.get_training_readiness_range) for r in p or []],
        "weight": lambda: g.get_body_composition(s, e),
        "nutrition": nutrition,
    }
    raw, missing = {}, []
    for name, call in calls.items():
        try:
            raw[name] = call()
        except Exception as err:
            missing.append(name)
            print(f"  Garmin {name}: skipped ({type(err).__name__}: {err})")
    if len(missing) == len(calls):
        raise RuntimeError("Garmin returned nothing")
    (DATA / "garmin_raw.json").write_text(json.dumps(raw), encoding="utf-8")
    return raw, missing
