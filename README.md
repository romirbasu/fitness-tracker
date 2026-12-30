# Fitness tracker

One score out of 100 for each day, filled in automatically from [Hevy](https://hevyapp.com) and [Garmin](https://connect.garmin.com). It can also send your Hevy workouts to Garmin Connect, which Hevy can't do itself.

<img src="docs/screenshot.png" width="420" alt="Today's score of 92 out of 100, with training, steps, calories, sleep and wake-up time, above a grid of the week">

*Example data.*

## What it does

- **Scores your day** on training, steps, food, sleep and getting up early, and shows the week at a glance.
- **Fills itself in.** Your PC syncs every hour. You can correct any value by tapping it.
- **Sends Hevy workouts to Garmin** with exercises, sets, reps, weights and heart rate, without doubling what your watch recorded. Optional.
- **Works on your phone** through your own password-protected web app. Also optional: it runs on your PC alone too.
- **Keeps your data yours.** It goes only between Hevy, Garmin, your PC and your own web app.

## How the score works

The day's score is the average of these goals. A goal without data is left out, and a day needs at least three to get a score.

| Goal | 100 points | Fewer points |
|---|---|---|
| Training | The session planned for that day | A different session gives 40 or 80, none gives 0. Rest days don't count |
| Steps | 10,000 | In proportion |
| Food | 1,900 to 2,350 kcal, 120 g protein, 250 g carbs, creatine | Calories are half of it, protein 30%, carbs and creatine 10% each. A finished day with nothing logged gives 0 |
| Sleep | 7 hours | Down to 0 at 4 hours |
| Up early | By 7:00 | 85 at 8:00, 55 at 9:00, 0 at 10:30 |

These are one person's goals. Change the food goals in the app, and everything else, including the weekly routine (`PLAN` and `PLAN_START`), at the top of `web/public/goals.js`.

## Before you start

You need:

- Windows, [Python](https://www.python.org) and [Node](https://nodejs.org)
- A Garmin account
- Hevy Pro, because Hevy only gives API keys to Pro accounts

Garmin has no public API for personal use, so this relies on the unofficial [garminconnect](https://github.com/cyberjunky/python-garminconnect) library. It may break when Garmin changes something. This project isn't connected to Hevy or Garmin.

## Set up

In PowerShell:

1. Get the code: `git clone https://github.com/romirbasu/fitness-tracker`, then `cd fitness-tracker`
2. Install: `python -m venv .venv`, then `.venv\Scripts\pip install -r sync\requirements.txt`
3. Make your settings file: `copy .env.example .env`
4. Connect Hevy: `.venv\Scripts\python sync\connect_hevy.py` (get the key at https://developers.hevy.com/api-key)
5. Sign in to Garmin: `.venv\Scripts\python sync\connect_garmin.py`
6. Sync: `.venv\Scripts\python sync\sync.py` (add `--full` to read all history again)
7. See it: `cd web`, `npm install`, then `npm run local`, and open the address it shows

The Garmin password is never saved. A login token is kept in `.fitness-dashboard` in your user folder; treat it like a password.

## Sync every hour

`powershell -ExecutionPolicy Bypass -File sync\install.ps1` copies the sync to `.fitness-dashboard\app` in your user folder and schedules it every hour. Run it again after changing the code or `.env`. The last result is in `sync.log` there.

- Sync now: `Start-ScheduledTask 'Fitness tracker sync'`
- Stop it: `Unregister-ScheduledTask 'Fitness tracker sync'`

## Send Hevy workouts to Garmin

Set `SEND_TO_GARMIN_FROM` in `.env` to a date like `2027-01-31`, and each Hevy workout from that day on is sent to Garmin Connect. This works without the web app.

- A workout goes out with the first sync two hours after you finish. That gives your watch time to upload first.
- A session the watch already recorded is skipped, and so are later edits in Hevy.
- Heart rate is added if you wore the watch.
- About 470 exercises are recognized. If one shows as unknown in Garmin, add it to `sync/garmin_exercises.json` as `[category, exercise]`, using the numbers of the Garmin FIT SDK.

## Put it online

1. `npm install` inside `web`, then deploy it to Vercel with `vercel deploy --prod` and connect a private Blob store
2. Set `SYNC_TOKEN` (32+ random characters) on Vercel and in `.env`, and set `APP_URL` in `.env` to your address
3. Choose the password: `.venv\Scripts\python sync\set_password.py`

To try sign-in on your PC first, set `APP_PASSWORD` (12+ characters) and `SYNC_TOKEN`, then run `npm run dev` inside `web`.

## Food and weight

Both come through Garmin when they are logged there, including MyFitnessPal if it is linked to Garmin. Weight is also read from Hevy.
For any other food app, put its CSV export in `data/nutrition` of the installed copy (see Sync every hour) and sync.

## Tests

`.venv\Scripts\python -m unittest discover -s sync` and `npm test` inside `web`

## License

The code is under the [MIT license](LICENSE).

## Credits

The exercise list for Garmin is based on [hevy2garmin](https://github.com/drkostas/hevy2garmin), under its earlier MIT license (`sync/garmin_exercises-license.txt`).
The [Archivo](https://github.com/Omnibus-Type/Archivo) typeface is used under the SIL Open Font License (`web/public/archivo-license.txt`).
