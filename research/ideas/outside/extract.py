"""Offline reconstruction from receipt timestamps. All prices are historical observations."""
from pathlib import Path
import json
import duckdb
root=Path('research/data/outside')
db=duckdb.connect(config={'memory_limit':'2GB','threads':3,'temp_directory':str(root/'temp')})
db.sql("SET TimeZone='UTC'")
db.sql("SET preserve_insertion_order=false")
db.sql(f"CREATE VIEW b AS SELECT * FROM '{root}/bbo.parquet'")
db.sql(f"CREATE VIEW m AS SELECT * FROM '{root}/markets.parquet' WHERE crypto='BTC' AND timeframe='15-minute'")
db.sql(f"CREATE VIEW s AS SELECT * FROM read_csv('{root}/labels.csv',all_varchar=true)")
print('book fields',db.sql('describe b').fetchall(),flush=True)
print('coverage',db.sql('select min(ts_ms),max(ts_ms),count(*),count(distinct market_id), min(best_ask_size),max(best_ask_size) from b').fetchall(),flush=True)
db.sql('''create table market as
 select m.market_id as id,m.end_ts-900 as t,m.end_ts as expiry,m.closed_ts,m.up_token_id,m.down_token_id,
 m.condition_id,s.slug,cast(s.label_up as int) as up,m.resolution,cast(s.start_ts as bigint) as label_t,
 cast(s.end_ts as bigint) as label_close from m inner join s on m.condition_id=s.condition_id''')
n,nid,nt,mismatch=db.sql("""select count(*),count(distinct id),count(distinct t),
 count(*) filter(where t!=label_t or expiry!=label_close or t%900!=0 or up not in (0,1) or
 slug!='btc-updown-15m-'||t::varchar or (resolution>=0 and up!=resolution)) from market""").fetchall()[0]
assert n==nid==nt and mismatch==0,(n,nid,nt,mismatch)
# Last observed update of each second. Omit the second for that side when
# the last receipt timestamp has conflicting updates and no sequence number.
db.sql('''create temp table timed as
 select m.t,greatest(b.ts_ms,b.local_recv_ts_ns//1000000) as ts_ms,
 greatest(b.ts_ms,b.local_recv_ts_ns//1000000)//1000-m.t as sec,b.outcome,b.best_bid as bid,b.best_ask as ask,
 b.best_ask_size as qty,b.token_id=(case when b.outcome='Up' then m.up_token_id else m.down_token_id end) as aligned
 from b inner join market m on b.market_id=m.id where b.ts_ms>=m.t*1000 and b.ts_ms<(m.t+321)*1000 and greatest(b.ts_ms,b.local_recv_ts_ns//1000000)<(m.t+321)*1000''')
print('token match',db.sql('select outcome,aligned,count(*) from timed group by 1,2').fetchall(),flush=True)
db.sql('''create table pairs as
 with latest as (select t,sec,outcome,max(ts_ms) as ms from timed group by all),
 lastrow as (select t,sec,outcome,ts_ms, min(bid) as bid,min(ask) as ask,min(qty) as qty,
 count(distinct (bid,ask,qty)) as versions,bool_and(aligned) as aligned
 from timed join latest using (t,sec,outcome) where ts_ms=ms group by t,sec,outcome,ts_ms)
 select t,sec,outcome,ts_ms,bid,ask,qty,versions,aligned from lastrow order by t,sec,outcome''')
print('last conflicts',db.sql('select versions>1,count(*) from pairs group by 1').fetchall(),flush=True)
a,b=db.sql('select min(t),max(t) from pairs').fetchall()[0]
assert a and b
print('first last',a,b,flush=True)
path=root/'pairs.csv'
db.sql(f"COPY pairs TO '{path}' (FORMAT CSV,HEADER true)")
r=db.sql(f'select t,id,condition_id,slug,up,closed_ts from market where t between {a} and {b} order by t').fetchall()
(root/'windows.json').write_text(json.dumps(r))
print('market count',len(r),'start date',db.sql(f'select to_timestamp({a}),to_timestamp({b})').fetchall()[0],flush=True)
