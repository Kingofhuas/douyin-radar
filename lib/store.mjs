import { DatabaseSync } from 'node:sqlite'
import { summarize, HOUR } from './trends.mjs'
import { makeDemo } from './demo.mjs'

export class Store {
  constructor(filename, now=Date.now()) {
    this.demo=makeDemo(now)
    this.db=new DatabaseSync(filename)
    this.db.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=3000;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS videos (
        id TEXT PRIMARY KEY, account TEXT NOT NULL, title TEXT NOT NULL, published INTEGER NOT NULL,
        url TEXT NOT NULL, seen INTEGER NOT NULL, source TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS samples (
        id TEXT REFERENCES videos(id), observed INTEGER NOT NULL, likes INTEGER NOT NULL CHECK(likes>=0),
        PRIMARY KEY(id,observed)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS by_time ON samples(observed);
      CREATE TABLE IF NOT EXISTS saved (
        space TEXT NOT NULL, id TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL,
        PRIMARY KEY(space,id)
      );
      CREATE TABLE IF NOT EXISTS trackers (
        sec TEXT PRIMARY KEY, label TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
        lastRun INTEGER, message TEXT NOT NULL DEFAULT '', failed INTEGER NOT NULL DEFAULT 0
      );
    `)
  }
  close() { this.db.close() }
  write(rows, source='') {
    const upsert=this.db.prepare(`INSERT INTO videos VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET account=excluded.account, title=excluded.title,
        published=excluded.published, seen=excluded.seen,
        url=coalesce(nullif(excluded.url,''),videos.url),
        source=coalesce(nullif(excluded.source,''),videos.source)
      WHERE excluded.seen>=videos.seen`)
    const record=this.db.prepare(`INSERT INTO samples VALUES(?,?,?)
      ON CONFLICT(id,observed) DO UPDATE SET likes=excluded.likes WHERE excluded.likes<>samples.likes`)
    const invalid=this.db.prepare(`SELECT v.id FROM videos v WHERE v.id=? AND v.published>(
      SELECT min(observed) FROM samples WHERE id=v.id)`)
    let changed=0
    const ids=new Set()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const r of rows) {
        ids.add(r.id)
        upsert.run(r.id,r.account,r.title,r.published,r.url||'',r.observed,source)
        changed+=record.run(r.id,r.observed,r.likes).changes
      }
      for (const id of ids) {
        if (invalid.get(id)) throw new Error('视频 '+id+' 的发布时间晚于已有采集记录，请核对视频 ID 和发布时间。')
      }
      this.db.exec('COMMIT')
    } catch(error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return {changed, videos:ids.size, rows:rows.length}
  }
  list(hours) {
    const last=this.db.prepare('SELECT max(observed) AS t FROM samples').get().t
    if (last===null) return {last:null, videos:[]}
    const videos=this.db.prepare(`SELECT v.id,v.account,v.title,v.published,v.url,v.source,s.likes,s.observed
      FROM videos v JOIN samples s ON s.id=v.id AND s.observed=v.seen`).all()
    const index=new Map(videos.map(v=>[v.id,v.series=[]]))
    const sql='SELECT * FROM samples WHERE observed>=? ORDER BY observed'
    for (const row of this.db.prepare(sql).iterate(hours?last-hours*HOUR:-8640000000000000)) {
      index.get(row.id).push([row.observed,row.likes])
    }
    return {last,videos}
  }
  board(space,hours) {
    const result=summarize(space==='demo'?this.demo:this.list(hours),hours)
    const saved=new Map(this.db.prepare('SELECT * FROM saved WHERE space=?').all(space).map(s=>[s.id,s]))
    for (const v of result.videos) {
      const entry=saved.get(v.id)
      v.saved=!!entry
      v.note=entry?.note||''
      v.created=entry?.created??null
    }
    return result
  }
  save(space,id,saved,note) {
    const found=space==='demo'?this.demo.videos.some(v=>v.id===id):this.db.prepare('SELECT 1 FROM videos WHERE id=?').get(id)
    if (!found) throw new Error('视频不存在，请刷新榜单。')
    if (saved) this.db.prepare(`INSERT INTO saved VALUES (?,?,?,?)
      ON CONFLICT(space,id) DO UPDATE SET note=excluded.note`).run(space,id,note,Date.now())
    else this.db.prepare('DELETE FROM saved WHERE space=? AND id=?').run(space,id)
  }
  *records(space) {
    if (space==='demo') {
      for (const v of this.demo.videos) for (const [observed,likes] of v.series) yield {...v,observed,likes}
    } else yield* this.db.prepare(`SELECT v.*,s.likes,s.observed FROM videos v JOIN samples s USING(id)
      ORDER BY v.id,s.observed`).iterate()
  }
  trackers() {
    return this.db.prepare(`SELECT t.*, (SELECT count(*) FROM videos v WHERE v.source=t.sec) AS count
      FROM trackers t ORDER BY t.rowid DESC`).all()
  }
  track(sec,label) {
    const inserted=this.db.prepare('INSERT OR IGNORE INTO trackers(sec,label) VALUES(?,?)').run(sec,label)
    if (!inserted.changes) throw new Error('该账号已在追踪列表中。')
  }
  update(sec,action) {
    const stmt=action==='remove'?this.db.prepare('DELETE FROM trackers WHERE sec=?'):
      this.db.prepare('UPDATE trackers SET enabled='+(action==='enable'?1:0)+' WHERE sec=?')
    if (!stmt.run(sec).changes) throw new Error('账号不存在。')
  }
  log(sec,message,failed,label='') {
    this.db.prepare(`UPDATE trackers SET lastRun=?,message=?,failed=?,
      label=coalesce(nullif(?,''),label) WHERE sec=?`).run(Date.now(),message,+failed,label,sec)
  }
}
