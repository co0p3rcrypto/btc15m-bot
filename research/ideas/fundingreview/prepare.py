"""Replay the existing broad study in an ignored scratch area without altering earlier results."""
from pathlib import Path
import json,subprocess,sys
base=Path(__file__).resolve().parents[2]
data=base/'data'/'carry'
src=base/'ideas'/'carry'
root=base/'data'/'fundingreview'
inputs=root/'cache'
scripts=root/'scripts'
for folder in [root,inputs,scripts]:folder.mkdir(exist_ok=True)
for name in ['ctx','hl','hl_api','bn','by','okx','px','spot']:
    if not (inputs/name).exists():(inputs/name).symlink_to(data/name,target_is_directory=True)
for name in ['build_panel.py','lib_carry.py','run_weekly.py','run_s3.py','risk.py','s3_universe.json']:
    text=(src/name).read_text()
    text=text.replace('/Users/cooperthorne/Downloads/btc15m-bot/research/data/carry/',str(inputs)+'/')
    text=text.replace('/Users/cooperthorne/Downloads/btc15m-bot/research/ideas/carry/',str(scripts)+'/')
    (scripts/name).write_text(text)
def run(name,*args):
    path=root/(name+'-'.join(args)+'.log')
    with path.open('w') as f:subprocess.run([sys.executable,'-IB',scripts/(name+'.py'),*args],check=True,stdout=f)
    print(path.name,path.read_text()[:240],flush=True)
run('build_panel')
check=json.loads((inputs/'cdn_validation.json').read_text())
if not check['coin_days'] or check['rate']<.99:raise ValueError('Earlier history failed validation. Use only directly observed funding.')
if '--panel' not in sys.argv:
    run('run_weekly','s1')
    run('run_weekly','s2')
    run('run_s3')
    run('risk','prep')
