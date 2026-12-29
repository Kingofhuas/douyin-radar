import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve,join } from 'node:path'
import { launch, openDashboard } from './lib/launch.mjs'
import { Store } from './lib/store.mjs'
import { windows } from './lib/trends.mjs'
import { Collector } from './lib/collector.mjs'
import { parseAccount } from './lib/tikhub.mjs'
import { parseCsv, formatCsv, templateCsv } from './lib/csv.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const assets=new Map(Object.entries({
  'index.html':'text/html', 'app.mjs':'text/javascript', 'ideas.mjs':'text/javascript',
  'styles.css':'text/css', 'icons.svg':'image/svg+xml','logo.svg':'image/svg+xml','covers.webp':'image/webp'
}))

function check(condition,reason) {
  if (!condition) throw new Error(reason)
}
function validSpace(space) {
  check(['demo','local'].includes(space),'无效的数据空间。')
  return space
}
async function bodyOf(req) {
  const chunks=[]
  let total=0
  for await (const chunk of req) {
    total+=chunk.length
    check(total<=8*1024*1024,'请将 CSV 拆成小于 6 MB 的文件后重试。')
    chunks.push(chunk)
  }
  let body
  try { body=JSON.parse(Buffer.concat(chunks).toString()) }
  catch { throw new Error('请求格式错误。') }
  check(body&&typeof body==='object'&&!Array.isArray(body),'请求格式错误。')
  return body
}

export function createApp({filename=':memory:',token='',fetcher}={}) {
  const db=new Store(filename)
  const collector=new Collector(db,token,fetcher)

  async function mutate(path,b) {
    if (path==='/api/import') return db.write(parseCsv(b.csv))
    if (path==='/api/save') {
      check(typeof b.id==='string'&&typeof b.saved==='boolean'&&typeof b.note==='string'&&b.note.length<=3000,'请检查视频 ID 或笔记长度。')
      db.save(validSpace(b.space),b.id,b.saved,b.note)
      return {ok:true}
    }
    if (path==='/api/schedule'&&b.minutes===0) {
      collector.schedule(0)
      return {ok:true}
    }
    check(!collector.running,'正在同步数据，请稍后再试。')
    if (path==='/api/token') {
      check(typeof b.token==='string'&&/^[!-~]{1,4096}$/.test(b.token.trim()),'请填写有效密钥，不要带 Bearer 前缀。')
      collector.schedule(0)
      collector.token=b.token.trim()
      return {ok:true}
    }
    if (path==='/api/track') {
      const sec=parseAccount(b.profile)
      const label=typeof b.label==='string'?b.label.trim():''
      check(label.length<=80,'账号备注不能超过 80 字。')
      db.track(sec,label||sec.slice(0,12)+'…'+sec.slice(-4))
      collector.schedule(0)
      return {ok:true}
    }
    if (path==='/api/tracker') {
      check(['enable','pause','remove'].includes(b.action),'请指定账号操作。')
      db.update(parseAccount(b.sec),b.action)
      collector.schedule(0)
      return {ok:true}
    }
    if (path==='/api/sync'||path==='/api/schedule') {
      check(b.confirmed===true&&b.count===collector.active().length,'启用的账号数量有变化，请刷新后重新确认请求次数。')
      if (path==='/api/sync') return collector.run()
      collector.schedule(b.minutes)
      return {ok:true}
    }
    throw new Error('未知操作。')
  }

  const server=createServer(async(req,res)=>{
    const send=(status,body,type='application/json')=>{
      res.writeHead(status,{'Content-Type':type+(type==='image/webp'?'':'; charset=utf-8')})
      res.end(type==='application/json'?JSON.stringify(body):body)
    }
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; img-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'")
    const host=req.headers.host
    const port=req.socket.localPort
    if (!['127.0.0.1:'+port,'localhost:'+port].includes(host)||
        (req.headers.origin&&req.headers.origin!=='http://'+host)||
        req.headers['sec-fetch-site']==='cross-site') {
      return send(403,{error:'仅允许本机同源访问。'})
    }
    try {
      const {pathname,searchParams:q}=new URL(req.url,'http://'+host)
      if (req.method==='HEAD' && pathname==='/') {
        res.writeHead(200,{'X-Douyin-Radar':'1'})
        return res.end()
      }
      if (req.method==='GET') {
        const file=pathname==='/'?'index.html':pathname.slice(1)
        if (assets.has(file)) return send(200,readFileSync(join(root,'public',file)),assets.get(file))
        if (pathname==='/api/template'||pathname==='/api/export') {
          const template=pathname.endsWith('template')
          const csv=template?templateCsv():formatCsv(db.records(validSpace(q.get('space'))))
          res.setHeader('Content-Disposition','attachment; filename="radar-'+(template?'template':'snapshots')+'.csv"')
          return send(200,csv,'text/csv')
        }
        if (pathname==='/api/board') {
          const space=validSpace(q.get('space')||'demo')
          const hours=Number(q.get('hours')??24)
          check(windows.includes(hours),'无效的统计时段。')
          return send(200,{space,hours,...db.board(space,hours),
            trackers:space==='local'?db.trackers():[],sync:collector.status()})
        }
      } else if (req.method==='POST') {
        if (req.headers['x-radar']!=='1'||req.headers['content-type']?.split(';')[0]!=='application/json') {
          return send(403,{error:'请从本地工作台发起操作。'})
        }
        return send(200,await mutate(pathname,await bodyOf(req)))
      }
      return send(404,{error:'找不到此页面。'})
    } catch(err) {
      if (err.code) {
        console.error('本地服务错误',err.code)
        return send(500,{error:'本地读写失败，请检查文件权限和磁盘空间。'})
      }
      send(400,{error:err.message})
    }
  })
  server.once('close',()=>{collector.schedule(0);db.close()})
  return server
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (existsSync(join(root,'.env'))) process.loadEnvFile(join(root,'.env'))
  const port=Number(process.env.PORT||4173)
  check(Number.isInteger(port)&&port>0&&port<=65535,'PORT 需为 1 到 65535 的整数。')
  mkdirSync(join(root,'data'),{recursive:true})
  const server=createApp({filename:join(root,'data','radar.sqlite'),token:process.env.TIKHUB_TOKEN})
  try {
    const openBrowser=process.argv.includes('--open') ? async address=>{
      try { await openDashboard(address) }
      catch {
        console.error('未能自动打开默认浏览器，请手动访问 '+address)
        process.exitCode=1
      }
    } : undefined
    const {address,reused}=await launch(server,{port,openBrowser})
    console.log('选题雷达  '+address+(reused?'   已在运行':'   按 Ctrl+C 停止服务'))
  } catch (error) {
    console.error(error.code==='EADDRINUSE'?'端口 '+port+' 已被占用，请检查是否已启动，或修改 .env 中的 PORT。':error.message)
    process.exitCode=1
  }
}
