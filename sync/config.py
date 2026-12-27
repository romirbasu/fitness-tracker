import os
import ssl
from pathlib import Path

import certifi

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SNAPSHOT = DATA / "fitness.json"
GARMIN_TOKENS = str(Path.home() / ".fitness-dashboard" / "garmin")


def load_env():
    path = ROOT / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.partition("=")
            if sep and not key.lstrip().startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


def trust_windows():
    """Check certificates against Windows' trusted list as well as Python's own.

    Antivirus such as Norton re-signs secure connections with a certificate only Windows knows.
    """
    trusted = ssl.create_default_context().get_ca_certs(binary_form=True)
    bundle = Path.home() / ".fitness-dashboard" / "trusted.pem"
    bundle.parent.mkdir(exist_ok=True)
    bundle.write_text(Path(certifi.where()).read_text(encoding="utf-8") + "".join(map(ssl.DER_cert_to_PEM_cert, trusted)), encoding="utf-8")
    os.environ["REQUESTS_CA_BUNDLE"] = str(bundle)


trust_windows()
