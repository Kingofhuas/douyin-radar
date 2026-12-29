import { fetchPosts } from './tikhub.mjs'

export const intervals = [0,30,60,180,360,720,1440]

// 轮询仅在当前进程有效。手动同步与定时同步共用一把锁，不重试失败的付费请求。
export class Collector {
  constructor(store,token='',fetcher=fetchPosts) {
    this.store=store
    this.token=token.trim()
    this.fetcher=fetcher
    this.running=false
    this.minutes=0
    this.next=null
  }
  status() {
    return {configured:!!this.token, running:this.running, minutes:this.minutes, next:this.next}
  }
  active() { return this.store.trackers().filter(t=>t.enabled) }
  check() {
    if (this.running) throw new Error('本轮同步尚未完成，请稍后再试。')
    if (!this.token) throw new Error('请先配置 TikHub 密钥。')
    if (!this.active().length) throw new Error('请先添加或启用追踪账号。')
  }
  schedule(minutes) {
    if (!intervals.includes(minutes)) throw new Error('无效的同步频率。')
    if (minutes) this.check()
    this.minutes=minutes
    this.plan()
  }
  plan() {
    clearTimeout(this.timer)
    this.next=null
    if (!this.minutes) return
    const ms=this.minutes*60000
    this.next=Date.now()+ms
    this.timer=setTimeout(async()=>{
      this.next=null
      try { await this.run() }
      catch { this.schedule(0) }
    },ms)
    this.timer.unref()
  }
  async run() {
    this.check()
    this.running=true
    clearTimeout(this.timer)
    this.next=null
    let successful=0, failed=0, posts=0
    try {
      for (const t of this.active()) {
        try {
          const rows=await this.fetcher(t.sec,this.token)
          this.store.write(rows,t.sec)
          this.store.log(t.sec,rows.length?'已同步 '+rows.length+' 条作品':'没有可用的公开作品',false,rows[0]?.account)
          successful++
          posts+=rows.length
        } catch (err) {
          failed++
          this.store.log(t.sec,err.code?'写入失败，请检查本地存储。':err.message,true)
        }
      }
      // 避免持续调用发生故障的服务。
      if (!successful) this.minutes=0
      return {successful,failed,posts}
    } finally {
      this.running=false
      this.plan()
    }
  }
}
