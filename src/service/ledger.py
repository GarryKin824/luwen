"""One instance, backed by a private SQLite volume. Trial prompts, model replies, raw IPs and credentials are never stored."""
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

DAY = 86400
LEASE = 360
REWARD_MAX = 3
JOB_TTL = 2 * 3600
LIMITS = {"off": None, "low": 10, "high": 3}
# The badge and the reservation must agree about the minimum size of a
# single request. The actual request also pays for its input, which varies.
OUTPUT = {'off': 8192, 'low': 16384, 'high': 32768}
OVERHEAD = 512
# Token allowances belong to this application. These are NOT provider balances.
WINDOWS = ((18000, 1200000), (7 * DAY, 6000000))
CONTINUES = {
    "design": {"review"}, "courseDesign": {"courseReview"},
    "draft": {"plan", "revisit", "audit", "source"},
    "plan": {"repair", "final"}, "repair": {"final"},
    "final": {"check"}, "lookup": {"refine"},
    "revisit": {"audit"},
}


class Denied(Exception):
    def __init__(self, code, until=0):
        self.code = code
        self.until = int(until)
        super().__init__(code)


def today(t):
    return (t + 28800) // DAY * DAY - 28800


class Ledger:
    def __init__(self, path, windows=WINDOWS, clock=time.time):
        self.path = Path(path)
        self.windows = windows
        self.clock = clock
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.transaction() as db:
            db.executescript("""
              CREATE TABLE IF NOT EXISTS calls(
                id INTEGER PRIMARY KEY, t INTEGER NOT NULL, visitor TEXT NOT NULL,
                net TEXT NOT NULL, job TEXT NOT NULL, stage TEXT NOT NULL, level TEXT NOT NULL,
                tokens INTEGER NOT NULL, state TEXT NOT NULL);
              CREATE INDEX IF NOT EXISTS call_time ON calls(t);
              CREATE INDEX IF NOT EXISTS call_user ON calls(visitor,job);
              CREATE INDEX IF NOT EXISTS call_net ON calls(net,t);
              CREATE TABLE IF NOT EXISTS pause(id INTEGER PRIMARY KEY, code TEXT, until INTEGER,
                reset INTEGER);
              CREATE TABLE IF NOT EXISTS credits(
                id INTEGER PRIMARY KEY, visitor TEXT, source TEXT NOT NULL, origin INTEGER,
                created INTEGER NOT NULL, activated INTEGER, expires INTEGER NOT NULL,
                days INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL,
                code_hash TEXT UNIQUE, secret BLOB, spent INTEGER NOT NULL DEFAULT 0,
                revoked INTEGER NOT NULL DEFAULT 0, UNIQUE(source,origin));
              CREATE INDEX IF NOT EXISTS credit_owner ON credits(visitor,expires);
              CREATE INDEX IF NOT EXISTS credit_day ON credits(visitor,source,created);
            """)
            if 'funding' not in {r[1] for r in db.execute('PRAGMA table_info(calls)')}:
                db.execute('ALTER TABLE calls ADD COLUMN funding INTEGER NOT NULL DEFAULT 0')
            db.execute('CREATE INDEX IF NOT EXISTS funding_state ON calls(funding,state,t)')
        self.last_clean = 0
        if os.name != 'nt':
            os.chmod(self.path, 0o600)

    @contextmanager
    def transaction(self):
        db = sqlite3.connect(self.path, isolation_level=None, timeout=2)
        try:
            db.execute('BEGIN IMMEDIATE')
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def _balance(self, db, now, need=0):
        windows, blocked = [], 0
        for period, cap in self.windows:
            left = cap - db.execute('SELECT COALESCE(SUM(tokens),0) FROM calls WHERE t>?',
                                    (now - period,)).fetchone()[0]
            reset = 0
            if left < need:
                released = left
                for at, amount in db.execute('SELECT t,tokens FROM calls WHERE t>? ORDER BY t,id',
                                             (now - period,)):
                    released += amount
                    reset = at + period
                    if released >= need:
                        break
                blocked = max(blocked, reset)
            windows.append({"seconds": period, "remaining": max(0, left) * 100 // cap,
                            "retryAt": reset})
        return windows, blocked

    @staticmethod
    def earned(db, uid, now):
        return db.execute("""SELECT COUNT(*) FROM credits WHERE source='feedback'
                           AND visitor=? AND created>=?""",(uid,today(now))).fetchone()[0]

    def _balance_for_user(self, db, now, uid):
        limits = dict(LIMITS)
        available = []
        unlimited = daily_until = 0
        for gid,kind,amount,expires,left,source in db.execute("""
            SELECT id,kind,amount,expires,amount-spent-(
              SELECT COUNT(*) FROM calls WHERE funding=credits.id AND state='hold' AND t>?
            ),source FROM credits WHERE visitor=? AND revoked=0 AND expires>? ORDER BY expires,id""",
            (now-LEASE,uid,now)):
            if kind=='extra' and left>0:
                available.append((gid,expires,left,source))
            elif kind=='unlimited':
                unlimited=max(unlimited,expires)
            elif kind=='daily' and amount>=limits['high']:
                limits['high']=amount
                daily_until=expires
        # Group by the minute shown to students. Charging still uses the exact expiry.
        batches={}
        for _,expiry,count,_ in available:
            minute=expiry//60
            if minute not in batches:
                batches[minute]=[expiry,0]
            batches[minute][1]+=count
        bonus=dict(earned=self.earned(db,uid,now),cap=REWARD_MAX,expiries=list(batches.values()),
                   remaining=sum(r[2] for r in available),
                   nextExpiry=available[0][1] if available else 0,
                   ownerExtra=sum(r[2] for r in available if r[3]!='feedback'),
                   unlimitedUntil=unlimited,dailyUntil=daily_until)
        daily=self._days(db,now,uid,limits)
        return daily,limits,bonus,available

    def _days(self, db, now, uid, limits=None):
        # Count one delivered job, including its in-flight reservation. A retry
        # after a failed first call or a follow-up in the same job is not a new job.
        rows = db.execute("""
          SELECT level,COUNT(*) FROM (
            SELECT level,job,MIN(t) AS began FROM calls
            WHERE visitor=? AND (state='ok' OR (state='hold' AND t>?))
            GROUP BY level,job HAVING began>=? AND MAX(funding)=0
          ) GROUP BY level""", (uid, now - LEASE, today(now))).fetchall()
        return {k: max(0, n - dict(rows).get(k, 0)) for k, n in (limits or LIMITS).items() if n}

    def _pause(self, db, now):
        return db.execute('SELECT code,reset FROM pause WHERE id=1 AND until>?', (now,)).fetchone()

    def status(self, uid, min_charge=OUTPUT['off']+OVERHEAD+1):
        now = int(self.clock())
        with self.transaction() as db:
            pause = self._pause(db, now)
            windows, retry = self._balance(db, now, min_charge)
            state, reset = pause or (('budget', retry) if retry else ('ready', 0))
            # Don't run more SQL on the normal path. The percentages are
            # rounded down, so this is a lower bound on the remaining budget.
            headroom = min(int(info['remaining']) * cap // 100
                           for info, (_, cap) in zip(windows, self.windows))
            level_retry = {}
            for level, ceiling in OUTPUT.items():
                need = ceiling + OVERHEAD + 1
                if headroom < need:
                    at = retry if need == min_charge else self._balance(db, now, need)[1]
                    if at:
                        level_retry[level] = at
            daily,limits,bonus,_=self._balance_for_user(db,now,uid)
            return dict(state=state, retryAt=reset, now=now, daily=daily, bonus=bonus,
                        levelRetry=level_retry, tight=headroom < max(OUTPUT.values())+OVERHEAD,
                        limits=limits, dayReset=today(now) + DAY, windows=windows)

    def reserve(self, uid, net, job, level, stage, maximum):
        now = int(self.clock())
        with self.transaction() as db:
            if self.last_clean < now - 900:
                db.execute('DELETE FROM calls WHERE t<?', (now - 7 * DAY - JOB_TTL,))
                self.last_clean = now
            pause = self._pause(db, now)
            if pause:
                raise Denied(*pause)
            c = db.execute("""SELECT COUNT(*), COALESCE(SUM(net=?),0),
                                COALESCE(SUM(visitor=?),0)
                              FROM calls WHERE state='hold' AND t>?""", (net, uid, now - LEASE)).fetchone()
            if c[0] >= 6 or c[1] >= 3 or c[2]:
                raise Denied('busy', now + 10)
            hits = db.execute("""SELECT SUM(t>? AND visitor=?), SUM(t>? AND net=?),
                                SUM(t>? AND net=? AND level=?), SUM(t>?), COUNT(DISTINCT
                                CASE WHEN t>? AND net=? THEN visitor END)
                                FROM calls WHERE t>?""",
                              (now - 60, uid, now - 60, net, now - 3600, net, level,
                               now - 60, now - 600, net, now - 3600)).fetchone()
            device, addr, hourly, burst, people = (n or 0 for n in hits)
            if device >= 10 or addr >= 32 or burst >= 70:
                raise Denied('rapid', now + 60)
            if hourly >= {"off": 140, "low": 70, "high": 35}[level]:
                raise Denied('rapid', now + 300)
            if people >= 15 and not db.execute(
                    'SELECT 1 FROM calls WHERE net=? AND visitor=? AND t>?', (net, uid, now-600)).fetchone():
                raise Denied('rapid', now + 300)
            past = db.execute("SELECT t,stage,level FROM calls WHERE visitor=? AND job=? AND state='ok' ORDER BY id",
                              (uid, job)).fetchall()
            funding = 0
            if past:
                done = {r[1] for r in past}
                if past[0][0] <= now - JOB_TTL or past[0][2] != level:
                    raise Denied('expired')
                if stage in done or not any(stage in CONTINUES.get(s, ()) for s in done):
                    raise Denied('duplicate')
                if stage=='repair' and 'final' in done:
                    raise Denied('duplicate')
            else:
                if stage in ('review', 'courseReview'):
                    raise Denied('expired')
                daily,_,bonus,available=self._balance_for_user(db,now,uid)
                # A delivered task spends at most one credit. All following
                # stages stay attached to it, including across midnight.
                if bonus['unlimitedUntil']:
                    funding=-1
                elif daily.get(level,1)<=0:
                    if level=='high' and available:
                        funding=available[0][0]
                    else:
                        raise Denied('daily', today(now)+DAY)
            if db.execute("SELECT COUNT(*) FROM calls WHERE visitor=? AND job=? AND stage=?",
                          (uid, job, stage)).fetchone()[0] >= 3:
                raise Denied('expired')
            _, retry = self._balance(db, now, maximum)
            if retry:
                raise Denied('budget', retry)
            return db.execute("INSERT INTO calls(t,visitor,net,job,stage,level,tokens,state,funding) VALUES(?,?,?,?,?,?,?,'hold',?)",
                              (now, uid, net, job, stage, level, maximum, funding)).lastrowid

    def settle(self, call, success, tokens, pause=None):
        # Missing final usage (e.g. a broken connection) keeps the conservative
        # token reservation. Failed calls never consume daily personal credits.
        with self.transaction() as db:
            if success:
                db.execute("""UPDATE credits SET spent=spent+1 WHERE id=(
                    SELECT funding FROM calls WHERE id=? AND state='hold' AND funding>0
                )""",(call,))
            db.execute("""UPDATE calls SET tokens=COALESCE(?,tokens),state=?
                          WHERE id=? AND state='hold'""", (tokens, 'ok' if success else 'failed', call))
            if pause:
                code, check_at, reset = pause
                db.execute("""INSERT INTO pause VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET
                              code=excluded.code,until=excluded.until,reset=excluded.reset
                              WHERE excluded.until>pause.until""", (code, check_at, reset))
