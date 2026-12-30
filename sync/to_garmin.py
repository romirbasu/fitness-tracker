"""Send finished Hevy workouts to Garmin Connect. Off unless SEND_TO_GARMIN_FROM is set in .env.

Talks only to Garmin, with the login the sync already has.
"""
import json
import re
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fit_tool.fit_file_builder import FitFileBuilder
from fit_tool.profile.messages.activity_message import ActivityMessage
from fit_tool.profile.messages.event_message import EventMessage
from fit_tool.profile.messages.exercise_title_message import ExerciseTitleMessage
from fit_tool.profile.messages.file_id_message import FileIdMessage
from fit_tool.profile.messages.lap_message import LapMessage
from fit_tool.profile.messages.record_message import RecordMessage
from fit_tool.profile.messages.session_message import SessionMessage
from fit_tool.profile.messages.set_message import SetMessage
from fit_tool.profile.messages.sport_message import SportMessage
from fit_tool.profile.profile_type import Activity, Event, EventType, FileType, Manufacturer, SetType, Sport, SubSport
from garminconnect import Garmin

from config import GARMIN_TOKENS

WAIT = timedelta(hours=2)  # lets the watch upload its own recording first
NEAR, SHORT = timedelta(minutes=30), timedelta(minutes=10)
GIVE_UP = timedelta(days=2)  # on naming a workout that Garmin never listed
UNKNOWN = (65534, 65535)
SET, REST, NEXT_EXERCISE = 40, 75, 120  # usual seconds; Hevy only knows when the workout began and ended
MET = 3.5  # energy use of ordinary strength training
FIT_EPOCH = 631065600


def plain(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


EXERCISES = {
    plain(name): tuple(pair)
    for name, pair in json.loads(Path(__file__).with_name("garmin_exercises.json").read_text(encoding="utf-8")).items()
}


def times(w):
    start = datetime.fromisoformat(w["start"])
    return start, start + timedelta(minutes=w["minutes"])


def timeline(w):
    """(exercise number, set, start, end, end of the rest) in seconds, spread over the workout."""
    sets = [(i, s, j == len(e["sets"]) - 1) for i, e in enumerate(w["exercises"]) for j, s in enumerate(e["sets"])]
    work = [s.get("s") or SET for _, s, _ in sets]
    rest = [NEXT_EXERCISE if last else REST for _, _, last in sets]
    rest[-1:] = [0]
    total, left = w["minutes"] * 60, w["minutes"] * 60 - sum(work)
    if left < 0 or not sum(rest):
        work, rest = [x * total / sum(work) for x in work], [0] * len(rest)
    else:
        rest = [x * left / sum(rest) for x in rest]
    out, at = [], 0
    for (i, s, _), a, b in zip(sets, work, rest):
        out.append((i, s, at, at + a, at + a + b))
        at += a + b
    return out


def build(w, heart=(), weight=None):
    """The workout as the bytes of a FIT file. `heart` is [(ms, bpm)]."""
    start, end = times(w)
    t0, t1 = (round(t.timestamp() * 1000) for t in (start, end))
    seconds = (t1 - t0) / 1000
    file = FitFileBuilder(auto_define=True, min_string_size=50)

    def add(message, **fields):
        for name, value in fields.items():
            if value is not None:
                setattr(message, name, value)
        file.add(message)

    training = {"sport": Sport.TRAINING, "sub_sport": SubSport.STRENGTH_TRAINING}
    add(FileIdMessage(), type=FileType.ACTIVITY, manufacturer=Manufacturer.DEVELOPMENT, serial_number=1, time_created=t0)
    add(SportMessage(), **training)
    known = [EXERCISES.get(plain(e["name"]), UNKNOWN) for e in w["exercises"]]
    for i, (e, (category, exercise)) in enumerate(zip(w["exercises"], known)):
        add(ExerciseTitleMessage(), message_index=i, exercise_category=category, exercise_name=exercise, workout_step_name=e["name"])
    add(EventMessage(), timestamp=t0, event=Event.TIMER, event_type=EventType.START)

    messages = [(ms, 0, RecordMessage(), {"timestamp": ms, "heart_rate": bpm}) for ms, bpm in heart]
    ms = lambda s: t0 + round(s * 1000)
    for i, s, a, b, c in timeline(w):
        category, exercise = known[i]
        messages.append((ms(b), 1, SetMessage(), {
            "timestamp": ms(b), "start_time": ms(a), "duration": b - a, "set_type": SetType.ACTIVE, "workout_step_index": i,
            "category": [category], "category_subtype": [exercise],
            "repetitions": None if s.get("reps") is None else int(s["reps"]),
            "weight": None if s.get("kg") is None else max(0.0, float(s["kg"])),
        }))
        if c > b:
            messages.append((ms(c), 1, SetMessage(), {
                "timestamp": ms(c), "start_time": ms(b), "duration": c - b, "set_type": SetType.REST, "workout_step_index": i}))
    number = 0
    for _, is_set, message, fields in sorted(messages, key=lambda m: m[:2]):
        add(message, **fields, **({"message_index": number} if is_set else {}))
        number += is_set

    add(EventMessage(), timestamp=t1, event=Event.TIMER, event_type=EventType.STOP_ALL)
    bpms = [bpm for _, bpm in heart]
    totals = {
        **training, "timestamp": t1, "start_time": t0, "total_elapsed_time": seconds, "total_timer_time": seconds,
        "message_index": 0, "event": Event.LAP, "event_type": EventType.STOP,
        "total_distance": sum(s.get("m") or 0 for e in w["exercises"] for s in e["sets"]) or None,
        "total_calories": round(MET * weight * seconds / 3600) if weight else None,
        "avg_heart_rate": round(sum(bpms) / len(bpms)) if bpms else None, "max_heart_rate": max(bpms, default=None),
    }
    add(LapMessage(), **totals)
    add(SessionMessage(), **totals, first_lap_index=0, num_laps=1)
    add(ActivityMessage(), timestamp=t1, total_timer_time=seconds, num_sessions=1, type=Activity.MANUAL, event=Event.ACTIVITY,
        event_type=EventType.STOP, local_timestamp=t1 // 1000 + int(start.utcoffset().total_seconds()) - FIT_EPOCH)
    return file.build().to_bytes()


def recordings(g, w):
    """Garmin's activities around a workout, with when each began and ended."""
    start, end = times(w)
    for a in g.get_activities_by_date((start - timedelta(days=1)).date().isoformat(), (end + timedelta(days=1)).date().isoformat()):
        begin = datetime.fromisoformat(a["startTimeGMT"]).replace(tzinfo=timezone.utc)
        yield a, (a.get("activityType") or {}).get("typeKey"), begin, begin + timedelta(seconds=a.get("duration") or 0)


def same_session(g, w, ours=()):
    """The watch's own recording of this workout, if any. `ours` are the activities sent from here.

    That is strength training during the workout or right before or after it (Hevy is often started late),
    or anything else that covers half of it. Recordings of a few minutes were started by accident.
    """
    start, end = times(w)
    for a, kind, begin, stop in recordings(g, w):
        if str(a["activityId"]) in ours:
            continue
        strength = kind == "strength_training" and stop - begin >= SHORT and begin - end <= NEAR and start - stop <= NEAR
        if strength or min(end, stop) - max(start, begin) >= (end - start) / 2:
            return a
    return None


def heart_rate(g, w):
    start, end = (t.timestamp() * 1000 for t in times(w))
    days = sorted({t.date().isoformat() for t in times(w)})
    values = [v for d in days for v in (g.get_heart_rates(d) or {}).get("heartRateValues") or []]
    return sorted({ms: bpm for ms, bpm in values if bpm and start <= ms <= end}.items())


def finish(g, w, record, tries=1):
    """Give an uploaded workout its Hevy title once Garmin lists it."""
    for attempt in range(tries):
        if attempt:
            time.sleep(4)
        for a, kind, begin, _ in recordings(g, w):
            if kind == "strength_training" and abs(begin - times(w)[0]) < timedelta(minutes=1):
                g.set_activity_name(a["activityId"], w["title"])
                record.update(status="sent", activity=str(a["activityId"]))
                return


def due(state, since, now):
    """Workouts from `since` on that ended a while ago and still need something done, oldest first."""
    done = state["toGarmin"]
    return sorted(
        (w for w in state["workouts"].values()
         if w["date"] >= since and w["minutes"] > 0 and any(e["sets"] for e in w["exercises"])
         and times(w)[1] + WAIT <= now
         and (w["id"] not in done or (done[w["id"]]["status"] == "uploaded" and now - times(w)[1] < GIVE_UP))),
        key=lambda w: times(w)[0])


def run(state, since, now=None, connect=None):
    """Send what is due. state["toGarmin"] remembers each workout, so none goes twice."""
    datetime.fromisoformat(since)  # a mistyped date must not send the whole history
    done = state.setdefault("toGarmin", {})
    todo = due(state, since, now or datetime.now(timezone.utc))
    if not todo:
        return
    if connect:
        g = connect()
    else:
        g = Garmin()
        g.login(GARMIN_TOKENS)
    weights = [day["weight"] for source in ("hevyDays", "garminDays") for _, day in sorted(state[source].items()) if day.get("weight")]
    problems = []
    for w in todo:
        try:
            if w["id"] in done:
                finish(g, w, done[w["id"]])
                continue
            if found := same_session(g, w, {r.get("activity") for r in done.values() if r["status"] == "sent"}):
                done[w["id"]] = {"status": "already there", "activity": str(found["activityId"])}
                print(f"  {w['date']} {w['title']}: already in Garmin")
                continue
            try:
                heart = heart_rate(g, w)
            except Exception as err:  # worth sending without it
                heart = []
                print(f"  heart rate: skipped ({type(err).__name__})")
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "workout.fit"
                path.write_bytes(build(w, heart, weights[-1] if weights else None))
                reply = g.upload_activity(str(path))
            result = (reply.get("detailedImportResult") or {}) if isinstance(reply, dict) else {}
            if result.get("failures"):
                raise RuntimeError(f"Garmin refused it: {result['failures']}")
            done[w["id"]] = {"status": "uploaded"}
            print(f"  {w['date']} {w['title']}: sent")
            finish(g, w, done[w["id"]], tries=6)
        except Exception as err:  # one bad workout must not stop the others
            problems.append(f"{w['title']}: {type(err).__name__}: {err}")
    if problems:
        raise RuntimeError("; ".join(problems))
