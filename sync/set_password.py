"""Choose the password for the online dashboard, then publish it. Signs out every device."""
import shutil
import subprocess
from getpass import getpass

from config import ROOT

while True:
    password = getpass("Choose a dashboard password, 12+ characters (it stays hidden): ").strip()
    if len(password) < 12:
        print("Too short. Use at least 12 characters.")
    elif getpass("Type it again: ").strip() != password:
        print("Those didn't match.")
    else:
        break

vercel = shutil.which("vercel")
web = ROOT / "web"
subprocess.run(
    [vercel, "env", "add", "APP_PASSWORD", "-e", "production", "--sensitive", "--force"],
    input=password, text=True, cwd=web, check=True,
)
subprocess.run([vercel, "deploy", "--prod", "--yes"], cwd=web, check=True)
print("Password set. The dashboard is online.")
