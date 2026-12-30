import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import garmin
import hevy
import nutrition_csv
import sync
import to_garmin


def workout(wid, title="Push"):
    return {
        "id": wid, "title": title, "start_time": "2026-12-01T12:00:00Z", "end_time": "2026-12-01T13:05:00Z",
        "exercises": [{"title": "Bench Press (Barbell)", "exercise_template_id": "T1",
                       "sets": [{"type": "normal", "weight_kg": 80, "reps": 5}]}],
    }


class Hevy(unittest.TestCase):
    def fake(self, data):
        return patch.object(hevy, "pages", lambda key, path, field, **kw: iter(data.get(path, [])))

    def test_first_sync(self):
        out = {}
        with self.fake({"exercise_templates": [{"id": "T1", "primary_muscle_group": "chest"}],
                        "workouts": [workout("a")],
                        "body_measurements": [{"date": "2026-12-01", "weight_kg": 80.5}]}):
            days = hevy.sync("k", None, out)
        self.assertEqual(out["a"]["minutes"], 65)
        self.assertEqual(out["a"]["exercises"][0]["muscle"], "chest")
        self.assertEqual(days["2026-12-01"]["weight"], 80.5)

    def test_newest_event_wins(self):
        out = {"a": {}, "b": {}}
        with self.fake({"workouts/events": [
            {"type": "deleted", "id": "a"},
            {"type": "updated", "workout": workout("a")},
            {"type": "updated", "workout": workout("b", "New")},
            {"type": "updated", "workout": workout("b", "Old")}]}):
            hevy.sync("k", "2026-12-01T00:00:00Z", out)
        self.assertNotIn("a", out)
        self.assertEqual(out["b"]["title"], "New")


class Garmin(unittest.TestCase):
    def test_parse(self):
        days, acts = garmin.parse({
            "sleep": [{"calendarDate": "2026-12-01", "values": {"totalSleepTimeInSeconds": 27000, "localSleepEndTimeInMillis": 1796107500000, "sleepScore": 81}}],
            "hrv": {"hrvSummaries": [{"calendarDate": "2026-12-01", "lastNightAvg": 62, "baseline": {"balancedLow": 55, "balancedUpper": 70}}]},
            "readiness": [{"calendarDate": "2026-12-01", "timestamp": "2026-12-01T18:00", "score": 40},
                          {"calendarDate": "2026-12-01", "timestamp": "2026-12-01T07:00", "score": 75}],
            "weight": {"dateWeightList": [{"calendarDate": "2026-12-01", "weight": 80100.0}]},
            "nutrition": {"data": {"calorieSummaryDailyStats": {"dailyNutritionContents": [
                {"mealDate": "2026-12-01", "nutritionContent": {"calories": 2500, "protein": 160}, "nutritionGoals": None}]}}},
            "activities": [{"activityId": 1, "startTimeLocal": "2026-12-01 07:00:00", "duration": 1800, "distance": 5000}],
        })
        d = days["2026-12-01"]
        self.assertEqual((d["sleep"], d["wake"], d["sleepScore"], d["hrv"], d["readiness"], d["weight"], d["kcal"]),
                         (450, 405, 81, 62, 75, 80.1, 2500))
        self.assertEqual((acts[0]["km"], acts[0]["minutes"]), (5.0, 30))


class Merge(unittest.TestCase):
    def test_same_gym_session_counted_once(self):
        act = lambda i, t: {"id": i, "date": "2026-12-01", "start": "2026-12-01T12:00:00", "type": t, "hr": 120, "kcal": 300}
        s = sync.empty()
        s["workouts"]["a"] = {"id": "a", "date": "2026-12-01", "start": "2026-12-01T12:00:00+00:00"}
        s["activities"] = {"1": act("1", "strength_training"), "2": act("2", "running")}
        s["hevyDays"] = {"2026-12-01": {"weight": 80, "bodyfat": 15}}
        s["garminDays"] = {"2026-12-01": {"weight": 81, "bodyfat": None}}
        out = sync.combine(s)
        self.assertEqual([a["type"] for a in out["activities"]], ["running"])
        self.assertEqual(out["workouts"][0]["hr"], 120)
        self.assertEqual(out["days"]["2026-12-01"], {"weight": 81, "bodyfat": 15})

    def test_failed_source_keeps_old_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            state = sync.empty()
            state["garminDays"]["2026-12-01"] = {"hrv": 60}
            (tmp / "state.json").write_text(sync.json.dumps(state))
            with patch.multiple(sync, DATA=tmp, SNAPSHOT=tmp / "f.json", load_env=lambda: None), \
                 patch.dict(sync.os.environ, {}, clear=True), \
                 patch.object(garmin, "fetch", side_effect=RuntimeError("down")):
                self.assertTrue(sync.main())
            snap = sync.json.loads((tmp / "f.json").read_text())
            self.assertEqual(snap["days"]["2026-12-01"]["hrv"], 60)
            self.assertFalse(snap["sources"]["garmin"]["ok"])


class FakeGarmin:
    """Lists what was uploaded, as Garmin would."""

    def __init__(self, listed=(), lists_uploads=True, fail=()):
        self.listed, self.lists_uploads, self.fail = list(listed), lists_uploads, list(fail)
        self.files, self.names = [], {}

    def get_activities_by_date(self, start, end):
        return self.listed

    def get_heart_rates(self, day):
        at = datetime(2026, 12, 30, 17, 30, tzinfo=timezone.utc).timestamp() * 1000
        return {"heartRateValues": [[at, 120], [at + 60000, None], [at + 120000, 140], [at + 9e6, 60]]}

    def upload_activity(self, path):
        if self.fail:
            raise self.fail.pop()
        self.files.append(Path(path).read_bytes())
        if self.lists_uploads:
            self.listed.append(recorded("2026-12-30 17:00:00", 3600, "strength_training", 9))
        return {"detailedImportResult": {"successes": [], "failures": []}}

    def set_activity_name(self, activity, name):
        self.names[activity] = name


def recorded(start, seconds, kind, number=1):
    return {"activityId": number, "startTimeGMT": start, "duration": seconds, "activityType": {"typeKey": kind}}


class ToGarmin(unittest.TestCase):
    now = datetime(2026, 12, 30, 21, tzinfo=timezone.utc)

    def setUp(self):
        self.state = sync.empty()
        self.add("a")
        patcher = patch.object(to_garmin.time, "sleep")
        patcher.start()
        self.addCleanup(patcher.stop)

    def add(self, wid, date="2026-12-30", **fields):
        self.state["workouts"][wid] = {
            "id": wid, "date": date, "start": f"{date}T12:00:00-05:00", "title": "Legs", "minutes": 60, "exercises": [
                {"name": "Squat (Barbell)", "sets": [{"kg": 100, "reps": 5}, {"kg": 102.5, "reps": 3}]},
                {"name": "Something Odd", "sets": [{"s": 60}]}], **fields}

    def send(self, garmin, now=None):
        to_garmin.run(self.state, "2026-12-30", now or self.now, lambda: garmin)
        return self.state["toGarmin"]

    def test_sent_once_with_its_name(self):
        g = FakeGarmin()
        self.assertEqual(self.send(g), {"a": {"status": "sent", "activity": "9"}})
        self.send(g)
        self.assertEqual((len(g.files), g.names), (1, {9: "Legs"}))

    def test_file_matches_the_workout(self):
        from fit_tool.fit_file import FitFile

        g = FakeGarmin()
        self.state["hevyDays"] = {"2026-12-01": {"weight": 80}}
        self.send(g)
        messages = [r.message for r in FitFile.from_bytes(g.files[0]).records]
        kind = lambda name: [m for m in messages if type(m).__name__ == name]
        sets = [m for m in kind("SetMessage") if m.set_type == 1]
        self.assertEqual([(m.repetitions, m.weight) for m in sets], [(5, 100), (3, 102.5), (None, None)])
        self.assertEqual([m.category[0] for m in sets], [28, 28, 65534])
        self.assertEqual(kind("SetMessage")[-1].timestamp, kind("SessionMessage")[0].timestamp)
        self.assertEqual([m.heart_rate for m in kind("RecordMessage")], [120, 140])
        session = kind("SessionMessage")[0]
        self.assertEqual((session.total_elapsed_time, session.total_calories, session.avg_heart_rate), (3600, 280, 130))

    def test_waits_and_leaves_old_workouts_alone(self):
        self.add("old", "2026-12-29")
        self.add("empty", exercises=[])
        g = FakeGarmin()
        self.send(g, self.now - timedelta(hours=1, minutes=1))  # 1 h 59 after the end
        self.assertEqual(g.files, [])
        self.assertEqual(list(self.send(g)), ["a"])

    def test_skips_what_the_watch_recorded(self):
        for listed, sent in [
            (recorded("2026-12-30 17:50:00", 1200, "strength_training"), 0),
            (recorded("2026-12-30 17:20:00", 2400, "indoor_cardio"), 0),
            (recorded("2026-12-30 16:45:00", 1200, "cycling"), 1),
            (recorded("2026-12-30 16:04:00", 3240, "strength_training"), 0),  # Hevy started 2 minutes after the watch stopped
            (recorded("2026-12-30 18:40:00", 1200, "strength_training"), 1),
            (recorded("2026-12-30 17:30:00", 4, "strength_training"), 1),  # started by accident
        ]:
            self.state.pop("toGarmin", None)
            g = FakeGarmin([listed], lists_uploads=False)
            self.send(g)
            self.assertEqual(len(g.files), sent, listed)

    def test_two_workouts_in_a_row_both_go(self):
        self.add("b", start="2026-12-30T13:05:00-05:00", minutes=20)
        g = FakeGarmin()
        self.send(g)
        self.assertEqual(len(g.files), 2)

    def test_failed_upload_is_tried_again_and_does_not_stop_others(self):
        self.add("b", start="2026-12-30T08:00:00-05:00")
        g = FakeGarmin(lists_uploads=False, fail=[RuntimeError("down")])
        with self.assertRaisesRegex(RuntimeError, "down"):
            self.send(g)
        self.assertEqual(list(self.state["toGarmin"]), ["a"])
        self.send(g)
        self.assertEqual((sorted(self.state["toGarmin"]), len(g.files)), (["a", "b"], 2))

    def test_named_later_without_a_second_upload(self):
        g = FakeGarmin(lists_uploads=False)
        self.assertEqual(self.send(g)["a"]["status"], "uploaded")
        g.listed.append(recorded("2026-12-30 17:00:00", 3600, "strength_training", 9))
        self.assertEqual((self.send(g)["a"]["status"], len(g.files), g.names), ("sent", 1, {9: "Legs"}))

    def test_bad_date_sends_nothing(self):
        with self.assertRaises(ValueError):
            to_garmin.run(self.state, "yes", self.now, FakeGarmin)


class Csv(unittest.TestCase):
    def test_meals_add_up(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "x.csv"
            p.write_text('Date,Meal,Calories,Protein (g)\n2026-12-01,Lunch,"1,200",60\n2026-12-01,Dinner,800,50\n')
            self.assertEqual(nutrition_csv.read(p), {"2026-12-01": {"kcal": 2000, "protein": 110}})


if __name__ == "__main__":
    unittest.main()
