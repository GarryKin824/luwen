"""One instance, backed by a private SQLite volume. Never store text, raw IPs or keys."""
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

DAY = 86400
LEASE = 360
JOB_TTL = 2 * 3600
LIMITS = {"off": None, "low": 10, "high": 3}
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
            """)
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

    def _days(self, db, now, uid):
        # Count one delivered job, including its in-flight reservation. A retry
        # after a failed first call or a follow-up in the same job is not a new job.
        rows = db.execute("""
          SELECT level,COUNT(*) FROM (
            SELECT level,job,MIN(t) AS began FROM calls
            WHERE visitor=? AND (state='ok' OR (state='hold' AND t>?))
            GROUP BY level,job HAVING began>=?
          ) GROUP BY level""", (uid, now - LEASE, today(now))).fetchall()
        return {k: max(0, n - dict(rows).get(k, 0)) for k, n in LIMITS.items() if n}

    def _pause(self, db, now):
        return db.execute('SELECT code,reset FROM pause WHERE id=1 AND until>?', (now,)).fetchone()

    def status(self, uid, min_charge=8192):
        now = int(self.clock())
        with self.transaction() as db:
            pause = self._pause(db, now)
            windows, retry = self._balance(db, now, min_charge)
            state, reset = pause or (('budget', retry) if retry else ('ready', 0))
            return dict(state=state, retryAt=reset, now=now, daily=self._days(db, now, uid),
                        limits=LIMITS, dayReset=today(now) + DAY, windows=windows)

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
                if self._days(db, now, uid).get(level, 1) <= 0:
                    raise Denied('daily', today(now)+DAY)
            if db.execute("SELECT COUNT(*) FROM calls WHERE visitor=? AND job=? AND stage=?",
                          (uid, job, stage)).fetchone()[0] >= 3:
                raise Denied('expired')
            _, retry = self._balance(db, now, maximum)
            if retry:
                raise Denied('budget', retry)
            return db.execute("INSERT INTO calls(t,visitor,net,job,stage,level,tokens,state) VALUES(?,?,?,?,?,?,?,'hold')",
                              (now, uid, net, job, stage, level, maximum)).lastrowid

    def settle(self, call, success, tokens, pause=None):
        # Missing final usage (e.g. a broken connection) keeps the conservative
        # token reservation. Failed calls never consume daily personal credits.
        with self.transaction() as db:
            db.execute("""UPDATE calls SET tokens=COALESCE(?,tokens),state=?
                          WHERE id=? AND state='hold'""", (tokens, 'ok' if success else 'failed', call))
            if pause:
                code, check_at, reset = pause
                db.execute("""INSERT INTO pause VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET
                              code=excluded.code,until=excluded.until,reset=excluded.reset
                              WHERE excluded.until>pause.until""", (code, check_at, reset))
