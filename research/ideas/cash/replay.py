"""Public reserve data only. CASH units, no borrowing, compounding or reinvestment orders."""
from decimal import Decimal as D
from pathlib import Path
import json
import subprocess

HERE = Path(__file__).resolve().parent
MARKET = '7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF'
RESERVE = 'ApQkX32ULJUzszZDe986aobLDLMNDoGQK8tRm6oD6SsA'
MINT = 'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH'
URL = (f'https://api.kamino.finance/kamino-market/{MARKET}/reserves/{RESERVE}/metrics/history'
       '?env=mainnet-beta&start=2026-06-01T00:00:00Z&end=2026-12-17T00:00:00Z&frequency=day')
UNIT = 10**6

def fetch():
    data = json.loads(subprocess.check_output(['curl','-fsS','--max-time','30',URL]))
    if data['reserve'] != RESERVE:
        raise ValueError('Unexpected reserve')
    from datetime import date, timedelta
    rows = []
    for i, record in enumerate(data['history']):
        m = record['metrics']
        expected = (date(2026,6,1)+timedelta(days=i)).isoformat()+'T00:00:00.000Z'
        if record['timestamp'] != expected or m['mintAddress'] != MINT or m['decimals'] != 6 or m['status']!='Active':
            raise ValueError('Unexpected history')
        rate = D(m['exchangeRate'])
        if rate <= 0:
            raise ValueError('Invalid exchange rate')
        rows.append((rate,D(m['actualAvailableLiquidity']),D(m['reserveDepositLimit'])/UNIT-D(m['totalSupply'])))
    if len(rows)!=199:
        raise ValueError('Incomplete historical period')
    return rows

def simulate(rows, stake):
    amount = int(stake*UNIT)
    if rows[0][2]<stake:
        raise ValueError('Deposit cap')
    shares = int(amount*rows[0][0])
    payouts = [int(shares/r) for r,_,_ in rows]
    if any(cash*UNIT<p for p,(_,cash,_) in zip(payouts,rows)):
        raise ValueError('Withdrawal liquidity')
    gross = payouts[-1]-amount
    return dict(principal=stake, grossCash=gross/UNIT, weeklyCash=gross/UNIT*7/(len(rows)-1),
                fullWeeksPositive=sum(payouts[i]>payouts[i-7] for i in range(7,len(rows),7)),
                netByRoundTripCost={str(c):(gross-round(c*UNIT))/UNIT for c in [.002,.01,.02,.05,.10]},
                firstDayAboveTwoCentCost=next((i for i,v in enumerate(payouts) if v>amount+20000),None))

if __name__=='__main__':
    rows=fetch()
    result=dict(source=URL,minimumAvailable=float(min(x[1] for x in rows)),
                rates=[str(x[0]) for x in rows],one=simulate(rows,1),idleIllustration=simulate(rows,23.50))
    (HERE/'history.json').write_text(json.dumps(result,indent=2)+'\n')
    print(result['one'],result['idleIllustration'])
