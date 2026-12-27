import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import garmin
import hevy
import nutrition_csv
import sync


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


class Csv(unittest.TestCase):
    def test_meals_add_up(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "x.csv"
            p.write_text('Date,Meal,Calories,Protein (g)\n2026-12-01,Lunch,"1,200",60\n2026-12-01,Dinner,800,50\n')
            self.assertEqual(nutrition_csv.read(p), {"2026-12-01": {"kcal": 2000, "protein": 110}})


if __name__ == "__main__":
    unittest.main()
