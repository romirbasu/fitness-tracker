# Fitness tracker

Scores each day out of 100 from Hevy and Garmin: training, steps, food, sleep and getting up early.

Your PC runs the sync every hour and sends the result to a password-protected web app you can open on your phone. Garmin has no public API for personal use, so this relies on the unofficial [garminconnect](https://github.com/cyberjunky/python-garminconnect) library and may break when Garmin changes something.

## Set up

You need Windows, Python, Node, a Garmin account and Hevy Pro (for its API key). In PowerShell:

1. `python -m venv .venv` then `.venv\Scripts\pip install -r sync\requirements.txt`
2. Copy `.env.example` to `.env`
3. Connect Hevy: `.venv\Scripts\python sync\connect_hevy.py` (get the key at https://developers.hevy.com/api-key)
4. Sign in to Garmin: `.venv\Scripts\python sync\connect_garmin.py`
5. Sync: `.venv\Scripts\python sync\sync.py` (add `--full` to read all history again)

The Garmin password is never saved. A login token is kept in `.fitness-dashboard` in your user folder; treat it like a password.

## Make it yours

The weekly routine, goals and scoring are at the top of `web/public/goals.js`.

## Food and weight

Both come through Garmin when they are logged there, including MyFitnessPal if it is linked to Garmin. Weight is also read from Hevy.
A finished day with no food logged scores 0 for food.
For any other food app, put its CSV export in `data/nutrition` of the installed copy (see Automatic sync) and sync.

## Hevy workouts in Garmin

Set `SEND_TO_GARMIN_FROM` in `.env` to a date, and each Hevy workout from that day on is sent to Garmin Connect with its exercises, sets, reps and weights, plus heart rate if you wore the watch.
It goes out with the first sync two hours after you finish. A session the watch already recorded is skipped, and later edits in Hevy are not sent.
An exercise that shows as unknown in Garmin can be added to `sync/garmin_exercises.json` as `[category, exercise]`, using the numbers of the Garmin FIT SDK.

## Run it here

- Your data: `npm run local` inside `web`
- With sign-in, like the online version: set `APP_PASSWORD` (12+ characters) and `SYNC_TOKEN` (32+ characters), then `npm run dev` inside `web`

## Tests

`.venv\Scripts\python -m unittest discover -s sync` and `npm test` inside `web`

## Online

1. `npm install` inside `web`, then deploy it to Vercel with `vercel deploy --prod` and connect a private Blob store
2. Set `SYNC_TOKEN` (32+ random characters) on Vercel and in `.env`, and set `APP_URL` in `.env` to your address
3. Choose the password: `.venv\Scripts\python sync\set_password.py`

## Automatic sync

`powershell -ExecutionPolicy Bypass -File sync\install.ps1` copies the sync to `.fitness-dashboard\app` in your user folder and schedules it every hour. Run it again after changing the code. The last result is in `sync.log` there.

- Sync now: `Start-ScheduledTask 'Fitness tracker sync'`
- Stop it: `Unregister-ScheduledTask 'Fitness tracker sync'`

## License

The code is under the [MIT license](LICENSE).

## Credits

The exercise list for Garmin is based on [hevy2garmin](https://github.com/drkostas/hevy2garmin), under its earlier MIT license (`sync/garmin_exercises-license.txt`).
The [Archivo](https://github.com/Omnibus-Type/Archivo) typeface is used under the SIL Open Font License (`web/public/archivo-license.txt`).
