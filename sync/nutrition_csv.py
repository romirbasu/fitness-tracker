"""Reads daily or per-meal exports from Cronometer, MyFitnessPal, MacroFactor and similar."""
import csv
from datetime import datetime

COLUMNS = {
    "kcal": ("energy (kcal)", "calories", "calories (kcal)", "kcal"),
    "protein": ("protein (g)", "protein"),
    "carbs": ("carbs (g)", "carbohydrates (g)", "carbs", "carbohydrates"),
    "fat": ("fat (g)", "fat"),
}


def parse_date(text):
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%m/%d/%Y"):
        try:
            return datetime.strptime(text.strip()[:10], fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError(f"Can't read the date {text!r}")


def read(path):
    days = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            row = {(k or "").strip().lower(): v for k, v in row.items()}
            if not row.get("date"):
                continue
            day = days.setdefault(parse_date(row["date"]), {})
            for field, names in COLUMNS.items():
                value = next((row[n] for n in names if row.get(n)), None)
                if value:
                    day[field] = round(day.get(field, 0) + float(value.replace(",", "")), 1)
    return days


def read_all(folder):
    days = {}
    for path in sorted(folder.glob("*.csv"), key=lambda p: p.stat().st_mtime):
        days.update(read(path))
    return days
