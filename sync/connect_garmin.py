"""Sign in to Garmin once. Saves a login token on this PC, never the password."""
from getpass import getpass

from garminconnect import Garmin

from config import GARMIN_TOKENS

email = input("Garmin email: ").strip()
password = getpass("Garmin password (nothing shows as you type): ")
garmin = Garmin(email, password, prompt_mfa=lambda: input("Code Garmin sent you: ").strip())
garmin.login(GARMIN_TOKENS)
print("Connected. You can now run sync.py.")
