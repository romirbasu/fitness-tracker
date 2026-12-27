"""Ask for the Hevy API key, check it with Hevy, then save it in .env."""
import re
from getpass import getpass

import requests

from config import ROOT


def save(key, path=ROOT / ".env"):
    text = path.read_text(encoding="utf-8-sig")
    path.write_text(re.sub(r"(?m)^HEVY_API_KEY=.*$", lambda _: f"HEVY_API_KEY={key}", text), encoding="utf-8")


def main():
    print("Get your key at https://developers.hevy.com/api-key")
    while True:
        typed = getpass("Paste your Hevy API key, then press Enter (it stays hidden): ")
        key = "".join(c for c in typed if c.isprintable()).strip()
        if not key:
            print("Nothing arrived. Try right-clicking to paste.")
            continue
        r = requests.get(
            "https://api.hevyapp.com/v1/workouts/count", headers={"api-key": key}, timeout=30
        )
        if r.ok:
            save(key)
            print(f"Connected. Hevy has {r.json().get('workout_count')} workouts. Key saved.")
            return
        print(f"Hevy didn't accept that key (error {r.status_code}). Copy it again and retry.")


if __name__ == "__main__":
    main()
