"""Checked CSV reader for the Binance public archives."""
import csv, hashlib, io, subprocess, zipfile
from pathlib import Path

BASE = 'https://data.binance.vision/data/futures/um/'
ROOT = Path('research/data/um')
ROOT.mkdir(exist_ok=True, parents=True)
def get(url):
    return subprocess.check_output(['curl', '-fsSL', '--retry', '3', '--max-time', '75', url])

def verified_csv(url):
    name = url.rsplit("/", 1)[1]
    dest = ROOT / name
    check = ROOT / (name+'.CHECKSUM')
    if not check.exists():
        check.write_bytes(get(url+'.CHECKSUM'))
    sha = check.read_text().split()[0]
    blob = dest.read_bytes() if dest.exists() else get(url)
    if hashlib.sha256(blob).hexdigest() != sha:
        raise ValueError('Checksum failed for '+name)
    if not dest.exists():
        dest.write_bytes(blob)
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        if len(z.namelist()) != 1:
            raise ValueError('Unexpected archive layout')
        with z.open(z.namelist()[0]) as f:
            yield from csv.reader(io.TextIOWrapper(f))
