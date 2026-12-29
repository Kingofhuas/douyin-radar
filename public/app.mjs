import { tagsFor, topicsFor, anglesFor } from './ideas.mjs'

const $ = sel=>document.querySelector(sel)
const main=$('#main'), dialog=$('#dialog')
const pages={board:'爆款榜单', accounts:'追踪账号', saved:'选题库'}
const periods={1:'近 1 小时',6:'近 6 小时',24:'近 24 小时',168:'近 7 天',0:'全部时间'}
const sorts={delta:'新增点赞',rate:'涨幅最高',likes:'累计点赞',published:'最新发布'}
const preview=!!window.radarPreview
const size=10
let state, space=!preview&&localStorage.radarSpace==='local'?'local':'demo', hours=24, page='board'
let sort='delta', query='', account='', tag='', minimum=0, index=1, idea=0, request=0, busy=false
let topics=[]
let toastTimer
const demo=()=>space==='demo'
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=(id,n=18)=>`<svg aria-hidden="true" width="${n}" height="${n}" class="icon"><use href="/icons.svg#${id}"/></svg>`
const option=(value,label,current)=>`<option value="${esc(value)}" ${String(value)===String(current)?'selected':''}>${esc(label)}</option>`
const options=(list,current)=>Object.entries(list).map(([value,label])=>option(value,label,current)).join('')
const fmt=n=>n==null?'—':n.toLocaleString('zh-CN')
const delta=n=>n==null?'—':(n>0?'+':'')+fmt(n)
const rate=n=>n==null?'—':(n>0?'+':'')+(n*100).toFixed(1)+'%'
const dt=t=>new Date(t+28800000).toISOString().slice(0,19).replace('T',' ')
const short=t=>dt(t).slice(5,16)
const clock=t=>dt(t).slice(11,16)
const timeLabel=t=>hours&&hours<24?clock(t):short(t)
const period=()=>periods[hours]
const names=()=>[...new Set(state.videos.map(v=>v.account))]
const title=v=>v.title.replace(/#[^\s#]+/gu,'').trim()||v.title
const byId=id=>state.videos.find(v=>v.id===id)
const action=(cmd,svg,label,css='btn')=>`<button class="${css}" data-act="${cmd}">${icon(svg,17)}${label}</button>`
const mini=(cmd,svg,tip,attrs='')=>`<button class="mini" data-act="${cmd}" title="${tip}" aria-label="${tip}" ${attrs}>${icon(svg)}</button>`
const badge=(svg,text)=>`<span class="badge">${icon(svg,15)}${esc(text)}</span>`
const dataHint='统计区间以最后一次采集时间为终点，比较窗口内每条视频的首末两次点赞数。少于两次采集不计入增长。'
const active=()=>state.trackers.filter(t=>t.enabled).length

function notify(text) {
  clearTimeout(toastTimer)
  const toast=$('#toast')
  toast.hidden=false
  toast.textContent=text
  toastTimer=setTimeout(()=>{toast.hidden=true},3500)
}
async function api(path,body) {
  if(preview) return window.radarPreview(path,body)
  const res=await fetch('/api/'+path,body?{
    method:'POST',headers:{'Content-Type':'application/json','X-Radar':'1'},body:JSON.stringify(body)
  }:{})
  const data=await res.json()
  if(!res.ok) throw new Error(data.error||'请求失败，请稍后重试。')
  return data
}
function errorText(err) {
  return err instanceof TypeError?'无法连接本地服务，请检查启动窗口是否仍在运行。':err.message
}
function clearFilters() {
  index=1;query='';account='';tag='';minimum=0;idea=0
}
async function load() {
  const turn=++request
  const response=await api('board?space='+space+'&hours='+hours)
  if(turn!==request) return
  state=response
  topics=topicsFor(state.videos)
  if(!preview) localStorage.radarSpace=space
  render()
}
function header() {
  const menu=preview?{demo:'离线演示'}:{demo:'演示空间',local:'我的数据'}
  $('#header').innerHTML=`<div class="wrap top">
    <a href="#" class="brand" data-act="board"><img src="/logo.svg" width="36" height="36" alt="">选题雷达</a>
    <nav>${Object.entries(pages).map(([id,label],i)=>`<button data-act="${id}" ${page===id?'aria-current="page"':''}>${icon(['ChartNoAxesCombined','Users','Bookmark'][i],18)}${label}</button>`).join('')}</nav>
    <div class="toolbox">
      <label class="space${demo()?' demo':''}">${icon(demo()?'Database':'HardDrive',15)}${menu[space]}${icon('ChevronDown',14)}
        <select id="space" aria-label="切换数据空间" ${preview?'disabled':''}>${options(menu,space)}</select>
      </label>
      <span class="divider"></span>${mini('help','CircleHelp','使用帮助')}
    </div></div>`
}
function pageTitle() {
  const info=state.last?`<span class="stamp" title="最近一次采集（北京时间）">${demo()?'演示数据 · ':''}更新于 ${short(state.last)}${mini('reload','RefreshCw','重新加载本地记录，不请求第三方')}</span>`:''
  if(preview && page==='accounts') return '<div class="headline"><h1>追踪账号</h1>'+action('install','HardDrive','使用完整版','btn primary')+'</div>'
  const duration=`<label class="btn period">${icon('Clock3',16)}${period()}${icon('ChevronDown',14)}<select id="period" aria-label="统计时段">${options(periods,hours)}</select></label>`
  return `<div class="headline"><div class="heading"><h1>${pages[page]}</h1>${info}</div>
    <div class="actions">${page==='accounts'?'':duration}
      ${page==='saved'?action('notes','FileDown','导出选题'):preview?action('install','HardDrive','使用完整版','btn primary'):action('import','Upload','导入数据')+action('add','Plus','添加账号','btn primary')}
    </div></div>`
}
function cover(v) {
  if (v.cover==null) return `<span class="cover placeholder color${v.id.charCodeAt(v.id.length-1)%4}">${icon('Video',21)}</span>`
  return `<span class="cover"><i class="tile col${v.cover%4} row${Math.floor(v.cover/4)}"></i><span class="play"></span></span>`
}

// 横轴使用实际采样时间。曲线控制点留在相邻两值之间，避免平滑时虚构峰值。
function plot(points,kind='spark') {
  if(points.length<2) return `<div class="nochart">${kind==='spark'?'—':'等待更多采样'}</div>`
  const small=kind==='spark', big=kind==='detail'
  const w=small?88:big?510:290, h=small?34:big?138:75, pad=small?3:5
  const start=points[0][0], end=points.at(-1)[0]
  const vals=points.map(p=>p[1]),min=Math.min(...vals),max=Math.max(...vals)
  const xy=points.map(([t,n])=>[pad+(t-start)/(end-start)*(w-2*pad),max===min?h/2:h-pad-(n-min)/(max-min)*(h-2*pad)])
  const path=xy.map(([x,y],i)=>{
    if(!i) return 'M'+x+' '+y
    const [px,py]=xy[i-1], c=(x-px)*.34
    return `C${px+c} ${py},${x-c} ${y},${x} ${y}`
  }).join('')
  const [x,y]=xy.at(-1)
  const down=vals.at(-1)<vals[0]
  const fill=small?(down?'#17ae8e':'#4274ff'):'url(#shade-'+kind+')'
  return `<div class="plot ${kind} ${down?'down':''}">
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="由 ${fmt(vals[0])} 至 ${fmt(vals.at(-1))}">
    ${small?'':`<defs><linearGradient id="shade-${kind}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".21"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>`}
    <path d="${path} L${x} ${h} H${pad} Z" fill="${fill}" opacity="${small?'.075':'1'}"/>
    <path d="${path}" fill="none" stroke="currentColor" stroke-width="${small?1.8:2.35}" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
    ${small?'':`<circle cx="${x}" cy="${y}" r="4.2" fill="currentColor" stroke="white" stroke-width="1.6"/>`}
    ${small?'':xy.map(([cx,cy],i)=>`<circle class="point" cx="${cx}" cy="${cy}" r="5"><title>${short(points[i][0])}　${fmt(points[i][1])} 赞</title></circle>`).join('')}
    </svg></div>`
}

function sidebar() {
  const {videos,timeline,measured}=state
  const leaders=topics.slice(0,5)
  const top=Math.max(1,...leaders.map(t=>Math.max(0,t.delta)))
  const growth=timeline.at(-1)?.[1]
  const lead=matching()[0]
  return `<aside>
    <section class="panel overview">
      <div class="sidehead"><h2>${icon('Activity',19)}追踪概览</h2>${mini('help','Info','了解统计口径')}</div>
      <p class="muted" title="${dataHint}">${period()}新增点赞</p>
      <div class="total">${fmt(growth)}${growth>0?icon('TrendingUp',26):''}</div>
      ${plot(timeline,'total-chart')}
      <div class="axis">${timeline.length?[0,12,24].map(i=>`<span>${timeLabel(timeline[i][0])}</span>`).join(''):''}</div>
      <div class="counts"><div>涵盖账号<b>${names().length}</b></div><div>收录视频<b>${videos.length}</b></div><div>多次采样<b>${measured}</b></div></div>
    </section>
    <section class="panel topics"><div class="sidehead"><h2>${icon('Flame',19)}热门话题</h2><span>新增点赞</span></div>
      ${leaders.length?leaders.map(t=>`<button data-act="topic" data-tag="${esc(t.tag)}" class="topic ${tag===t.tag?'chosen':''}">
        <span><strong><i>#</i> ${esc(t.tag)}</strong><b>${delta(t.delta)}</b></span>
        <svg height="5" width="100%" aria-hidden="true"><rect width="100%" height="5" rx="2.5" fill="#f1f4fa"/><rect width="${Math.max(0,t.delta)/top*100}%" height="5" rx="2.5" fill="currentColor"/></svg>
      </button>`).join(''):'<p class="hint">导入带 #话题 的标题后查看话题榜。</p>'}
    </section>
    ${lead?`<section class="panel inspiration"><div class="sidehead"><h2>${icon('Sparkles',18)}选题灵感</h2>${mini('idea','RefreshCw','换个角度')}</div>
      <p>${esc(anglesFor(lead.title)[idea%3])}</p>
      <button class="link" data-act="detail" data-id="${esc(lead.id)}">查看参考视频 ${icon('ArrowRight',15)}</button></section>`:''}
  </aside>`
}
function matching() {
  const target=query.trim().toLowerCase()
  return state.videos.filter(v=>(page!=='saved'||v.saved)&&(!account||v.account===account)&&v.likes>=minimum&&
    (!tag||tagsFor(v.title).some(t=>t.toLowerCase()===tag.toLowerCase()))&&
    (!target||[v.title,v.account,page==='saved'?v.note:''].some(s=>s.toLowerCase().includes(target))))
    .sort((a,b)=> (b[sort]??-Infinity)-(a[sort]??-Infinity)||b.likes-a.likes||b.published-a.published)
}
function row(v,i) {
  const id=esc(v.id), rank=i+1, date=short(v.published)
  const pending=v.samples===0?'窗口外':'待采样'
  const percent=v.rate==null?(v.baseline?'基数为 0':''):rate(v.rate), byRate=sort==='rate'&&v.baseline
  return `<tr>
    <td class="rank"><span class="r${rank}">${rank}</span></td>
    <td><button class="video" data-act="detail" data-id="${id}" title="${esc(v.title)}">
      ${cover(v)}<span class="video-text"><strong>${esc(title(v))}</strong><span class="author">@${esc(v.account)}<span class="mobile-date"> · ${date}</span></span>
        ${page==='saved'&&v.note?`<span class="note">${esc(v.note)}</span>`:''}</span></button></td>
    <td class="published" title="${dt(v.published)}">${date.slice(0,5)}<br>${date.slice(-5)}</td>
    <td class="number likes" title="最后采集于 ${dt(v.observed)}">${fmt(v.likes)}</td>
    <td class="number"><span class="${v.delta==null?'pending':v.delta<0?'negative':v.delta===0?'flat':'positive'}">${v.delta==null?pending:byRate?percent:delta(v.delta)}</span>
      <small class="ratio">${byRate?delta(v.delta):percent}</small></td>
    <td class="sparkcell"><button class="inspect" data-act="detail" data-id="${id}" aria-label="查看增长曲线">${plot(v.series)}</button></td>
    <td class="bookmark">${mini('save','Bookmark',v.saved?'从选题库移除':'收藏到选题库',`data-id="${id}" aria-pressed="${v.saved}"`)}</td>
  </tr>`
}
function empty(message,help,buttons='') {
  return `<div class="empty">${icon('FolderOpen',34)}<h3>${message}</h3><p>${help}</p><div class="actions">${buttons}</div></div>`
}
function tableBody() {
  const list=matching()
  const count=Math.max(1,Math.ceil(list.length/size))
  index=Math.min(index,count)
  const offset=(index-1)*size
  const filters=(tag||account||minimum)?`<div class="filters">${tag?badge('Hash',tag):''}${account?badge('UserRound',account):''}${minimum?badge('Heart','累计点赞 ≥ '+fmt(minimum)):''}<button class="link" data-act="reset">清除筛选</button></div>`:''
  if(!list.length) {
    if(query||tag||account||minimum) return filters+empty('没有符合条件的视频','试试其他关键词或账号。',action('reset','RotateCcw','清除筛选'))
    if(page==='saved') return empty('还没有收藏选题','在榜单点击书签，或在视频详情写下创作想法。',action('board','ArrowRight','查看榜单'))
    return empty('开始追踪第一条视频','导入已有数据，或添加抖音账号后配置 TikHub 同步。',action('import','Upload','导入 CSV')+action('add','Plus','添加账号','btn primary'))
  }
  const th=(field,label,cls='')=>`<th class="${cls}"><button class="th ${sort===field?'active':''}" data-act="sort" data-value="${field}">${label}${sort===field?icon('ArrowDown',14):''}</button></th>`
  return filters+`<table class="by-${sort}"><colgroup><col class="rank"><col><col class="published"><col class="likes"><col class="gain"><col class="sparkcell"><col class="bookmark"></colgroup>
    <thead><tr><th>排名</th><th>视频信息</th>${th('published','发布时间','published')}${th('likes','累计点赞','likes')}${sort==='rate'?th('rate','点赞涨幅'):th('delta','新增点赞')}<th class="sparkcell">点赞趋势</th><th>收藏</th></tr></thead>
    <tbody>${list.slice(offset,offset+size).map((v,i)=>row(v,offset+i)).join('')}</tbody></table>
    <div class="foot"><span>共 ${list.length} 条视频</span><div class="pages">
      ${mini('prev','ChevronLeft','上一页',index===1?'disabled':'')}<b>${index} / ${count}</b>${mini('next','ChevronRight','下一页',index===count?'disabled':'')}</div></div>`
}
function rankings() {
  return `<div class="dashboard"><section class="panel board">
    <div class="toolbar"><div class="tabs">${Object.entries(sorts).map(([key,label])=>`<button data-act="sort" data-value="${key}" aria-pressed="${sort===key}">${label}</button>`).join('')}</div>
    <div class="tools">
      <label class="search">${icon('Search',16)}<input id="search" type="search" value="${esc(query)}" placeholder="搜索标题、账号" aria-label="搜索标题、账号或收藏笔记"></label>
      ${mini('filter','SlidersHorizontal','筛选账号和话题',`aria-pressed="${!!(account||tag||minimum)}"`)}
      <a class="mini" href="${preview?window.radarExport:'/api/export?space='+space}" download="radar-snapshots.csv" title="导出当前空间全部历史快照 CSV" aria-label="导出全部快照">${icon('Download',17)}</a>
    </div></div>
    <div id="rows">${tableBody()}</div></section>${page==='board'?sidebar():''}</div>`
}

function accountsPage() {
  const s=state.sync
  const list=demo()?names().map(label=>({label,enabled:1,count:state.videos.filter(v=>v.account===label).length,message:'演示样本'})):state.trackers
  const actions=preview?'':demo()?action('local','HardDrive','切换到我的数据'):action('token','KeyRound',s.configured?'更换密钥':'配置密钥')+
    (s.minutes?action('stop','Pause','关闭定时'):action('schedule','Timer','定时同步'))+
    action('sync','CloudDownload',s.running?'正在同步':'立即同步','btn primary')
  const row=t=>`<div class="acct">
    <span class="usericon">${icon('UserRound',19)}</span><div class="profile"><b>${esc(t.label)}</b>
      ${t.sec?`<a href="https://www.douyin.com/user/${esc(t.sec)}" target="_blank" rel="noreferrer">抖音主页 ${icon('ExternalLink',12)}</a>`:'<small>演示账号</small>'}</div>
    <div class="acount">${t.count} 条视频</div>
    <div class="result ${t.failed?'failed':''}">${esc(t.message||'尚未同步')}<small>${t.lastRun?short(t.lastRun):''}</small></div>
    <div class="acct-tools">${demo()?`<button data-act="browse" class="link" data-account="${esc(t.label)}">查看作品 ${icon('ArrowRight',15)}</button>`:
      `<button data-act="${t.enabled?'pause':'enable'}" class="link" data-sec="${esc(t.sec)}">${icon(t.enabled?'Pause':'Play',14)}${t.enabled?'暂停追踪':'恢复追踪'}</button>${mini('remove','Trash2','移除追踪账号',`data-sec="${esc(t.sec)}"`)}`}
    </div></div>`
  return `<section class="panel setup"><div><h2>${demo()?'演示账号 · 摄影与生活':'TikHub 作品同步'}</h2><p class="hint">${demo()?'这些账号和作品均为虚构。在完整版中导入数据或添加账号后，将切换至独立的本地空间。':
    (s.configured?'已配置密钥':'未配置密钥')+' · '+active()+' 个账号已启用 · '+(s.minutes?'每 '+s.minutes+' 分钟，'+(s.next?'下次 '+short(s.next):'正在同步'):'定时已关闭')}</p></div><div class="actions">${actions}</div></section>
    <section class="panel account-list"><h2>账号列表 <span>${list.length}</span></h2>
      ${list.map(row).join('')||empty('尚未添加追踪账号','在浏览器打开对方的抖音主页，复制完整网址即可添加。',action('add','Plus','添加账号'))}</section>
    <p class="hint below">${demo()?'演示空间不请求外部接口。':'这里只列出主动添加的追踪账号。CSV 导入的作品可以直接在榜单筛选。更改账号、密钥或重启后需重新开启定时同步。'}</p>`
}
function render() {
  header()
  main.className='wrap '+page+'-page'
  main.innerHTML=pageTitle()+(page==='accounts'?accountsPage():rankings())
  document.title=pages[page]+' · 选题雷达'
}
function modal(heading,content,submit,form='',wide=false) {
  dialog.className=wide?'wide':''
  dialog.innerHTML=`<form id="entry" data-form="${form}">
    <div class="dialog-header"><h2 id="dialog-title">${heading}</h2><button type="button" class="mini" data-act="close" aria-label="关闭">${icon('X',19)}</button></div>
    <div class="dialog-body">${content}</div>
    <p class="error" role="alert" hidden></p>
    ${submit?`<div class="dialog-foot"><button type="button" class="btn" data-act="close">取消</button><button type="submit" class="btn primary">${submit}</button></div>`:''}
  </form>`
  if(!dialog.open) dialog.showModal()
  dialog.scrollTop=0
}
function detail(v) {
  const labels=tagsFor(v.title)
  const field=(s,n)=>`<div><span>${s}</span><b>${n}</b></div>`
  const summary=v.baseline?`${short(v.baseline[0])}（${fmt(v.baseline[1])} 赞）至 ${short(v.observed)}（${fmt(v.likes)} 赞）`:
    v.samples?'本时段只有一次采样。请在下次同步后查看增量。':'本时段没有采集记录，可切换至「全部时间」。'
  modal('视频详情',`<input type="hidden" name="id" value="${esc(v.id)}">
    <div class="post">${cover(v)}<div><h3>${esc(v.title)}</h3><p class="muted">@${esc(v.account)} · ${dt(v.published)} 发布</p></div></div>
    <div class="statline">${field('累计点赞',fmt(v.likes))}${field('新增点赞',delta(v.delta))}${field('点赞涨幅',rate(v.rate))}${field('窗口内采样',v.samples+' 次')}</div>
    <div class="sidehead"><h3>${period()}点赞趋势</h3>${v.url?`<a href="${esc(v.url)}" target="_blank" rel="noreferrer" class="link">抖音原视频 ${icon('ExternalLink',14)}</a>`:badge('Video',demo()?'演示样本':'本地记录')}</div>
    ${v.baseline?plot(v.series,'detail'):''}
    <p class="hint">${summary}</p>${!v.baseline?`<p class="hint">最后采集于 ${dt(v.observed)}</p>`:''}
    <div class="ideas"><h3>${icon('Sparkles',16)}可以这样拍</h3>
      <ol>${anglesFor(v.title).map(a=>`<li>${esc(a)}</li>`).join('')}</ol></div>
    <label class="field">我的选题笔记<textarea name="note" rows="3" maxlength="3000" placeholder="记录你的切入点、开场句或镜头安排…">${esc(v.note)}</textarea></label>
    ${labels.length?`<div class="tagline">${labels.slice(0,5).map(t=>badge('Hash',t)).join('')}</div>`:''}`,
    v.saved?'保存笔记':'收藏到选题库','detail',true)
}
function openForm(cmd,value) {
  const count=active()
  const cost=`<div class="notice">本轮将向第三方 TikHub 发起 <b>${count} 次请求</b>，每个启用账号一次，每次最多 20 条最新作品。请求可能产生费用，请先确认数据权限和账户额度。</div>`
  switch(cmd) {
    case 'install':
      return modal('使用完整版',`<div class="guide"><p>此页面是离线交互演示。样本均为虚构，收藏和笔记仅保留至本页刷新或关闭。</p>
        <h3>在电脑上启动</h3><p>解压 douyin-radar.zip。在 Windows 上双击 start.cmd，或使用 Node.js 24执行 <code>node server.mjs</code>。在浏览器打开 http://127.0.0.1:4173。</p>
        <h3>分析自己的数据</h3><p>完整版提供本地 CSV 导入、SQLite 存储、可选的 TikHub 定时同步和选题导出。第三方请求可能产生费用，默认关闭。</p></div>`)
    case 'filter':
      return modal('筛选视频',`<label class="field">账号<select name="account">${option('','全部账号',account)+names().map(n=>option(n,n,account)).join('')}</select></label>
        <label class="field">话题<select name="tag">${option('','全部话题',tag)+topics.map(t=>option(t.tag,'#'+t.tag,tag)).join('')}</select></label>
        <label class="field">最低累计点赞数<input type="number" min="0" max="9007199254740991" name="minimum" placeholder="不限" value="${minimum||''}"></label>`,'应用筛选',cmd)
    case 'import':
      return modal('导入点赞快照',`<p class="hint">数据将存入「我的数据」。同一视频 ID 在不同时间的记录用于计算涨幅，同一时刻重复导入会更新该次采样。</p>
        <a href="/api/template" class="filelink" download>${icon('FileSpreadsheet',20)}下载 CSV 模板 · 含两次采样 ${icon('Download',16)}</a>
        <label class="field">选择 UTF-8 格式的 CSV<input name="file" required type="file" accept=".csv,text/csv"></label>
        <p class="hint">必填视频 ID、账号、标题、发布时间、点赞数。采集时间留空则取当前时间，视频链接可选。每批最多 10,000 行，文件不超过 6 MB。</p>`,'导入数据',cmd)
    case 'add':
      return modal('添加追踪账号',`<p class="hint">复制抖音网页版的作者主页完整链接，或填写 sec_user_id。分享短链需要先在浏览器打开。</p>
        <label class="field">抖音主页<input name="profile" placeholder="https://www.douyin.com/user/MS4w…" maxlength="2048" required autofocus></label>
        <label class="field">临时备注（选填）<input name="label" maxlength="80" placeholder="同步成功后将自动更新为作者昵称"></label>
        <p class="notice">账号将加入「我的数据」。添加本身不发起请求。请仅追踪有权使用的数据，添加后在「追踪账号」确认同步。</p>`,'添加账号',cmd)
    case 'token':
      return modal('配置 TikHub 密钥',`<p class="hint">自动同步使用第三方 <a class="link" href="https://docs.tikhub.io/186826223e0" target="_blank" rel="noreferrer">TikHub 作品接口</a>。仅导入 CSV 无需密钥。</p>
        <label class="field">API 密钥<input name="token" type="password" required autocomplete="off" placeholder="仅填写令牌，不带 Bearer"></label>
        <p class="hint">本次输入只保留在本地服务进程内，重启后清除。需要长期使用时可以在项目的 .env 文件配置 TIKHUB_TOKEN。更换密钥会关闭定时任务。</p>`,'使用此密钥',cmd)
    case 'sync':
      return modal('确认同步',cost+'<p class="hint">首次同步建立点赞基线。后续同步同一作品才能算出涨幅。</p>','确认同步',cmd)
    case 'schedule':
      return modal('设置定时同步',cost+`<label class="field">采集间隔<select id="minutes" name="minutes">${options({30:'30 分钟',60:'1 小时',180:'3 小时',360:'6 小时',720:'12 小时',1440:'24 小时'},60)}</select></label>
        <p class="hint" id="estimate">${estimate(60)}</p><p class="hint">开启后等待一个间隔再首次请求。关闭本地服务即停止，重启后需重新开启。</p>`,'确认开启',cmd)
    case 'remove':
      return modal('移除追踪账号',`<input type="hidden" name="sec" value="${esc(value)}"><p class="hint">停止追踪「${esc(state.trackers.find(t=>t.sec===value).label)}」，保留已采集的视频、点赞记录和选题笔记。</p>`,'确认移除',cmd)
    case 'unsave':
      return modal('移除选题',`<input type="hidden" name="id" value="${esc(value)}"><p class="hint">移除收藏会同时删除这条视频的选题笔记。原视频和点赞记录将保留。</p>`,'确认移除',cmd)
    case 'help':
      if (preview) return openForm('install')
      return modal('如何使用选题雷达',`<div class="guide">
        <h3>1　从自己的数据开始</h3><p>右上角可切换空间。演示空间使用虚构样本。可直接导入 CSV，或添加有权追踪的账号，在「追踪账号」配置 TikHub 密钥后确认同步。定时任务需要本地服务保持运行。</p>
        <h3>2　判断哪条视频正在起量</h3><p>${dataHint} 新增点赞为末次减首次，涨幅为新增除以首次。基数为 0 时不计算百分比。累计点赞取该视频最后一次记录。所有时间均为北京时间。</p>
        <h3>3　把参考视频变成自己的选题</h3><p>点击话题可筛选榜单，点击标题可看曲线和本地规则生成的拍摄思路。用书签收藏，在选题库导出笔记。</p>
        <p>右侧概览统计全空间。折线按 24 段汇总采样差值，增长记在后一次采集所在时段。话题优先取标题标签，缺失时从标题提取。一个视频可以属于多个话题。</p>
        <a class="link" href="/api/template" download>${icon('Download',16)}下载 CSV 模板</a></div>`)
  }
}
function estimate(minutes) {
  return '连续开启 24 小时，预计最多发起 '+fmt(active()*1440/minutes)+' 次定时请求。手动同步另计。'
}

async function save(id,saved,note='') {
  await api('save',{space,id,saved,note})
  await load()
  notify(saved?(preview?'已暂存至演示选题库，刷新后清空':'已保存到选题库'):'已从选题库移除')
}
function exportNotes() {
  const videos=matching()
  if(!videos.length) return notify('当前没有可导出的选题。')
  const text=videos.map((v,i)=>`${i+1}. ${v.title}\n@${v.account}　${dt(v.published)} 发布\n${v.url||''}\n累计点赞 ${fmt(v.likes)}　${period()}新增 ${delta(v.delta)}　涨幅 ${rate(v.rate)}\n我的笔记\n${v.note||'（暂无）'}\n拍摄参考\n${anglesFor(v.title).join('\n')}`).join('\n\n')
  const url=URL.createObjectURL(new Blob(['\uFEFF'+(demo()?'演示选题库':'我的选题库')+'\n\n'+text],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url;a.download='选题库-'+dt(Date.now()).slice(0,10)+'.txt';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
async function click(d) {
  const cmd=d.act
  if(cmd==='close') return dialog.close()
  if(Object.hasOwn(pages,cmd)) {
    page=cmd;clearFilters();sort='delta'
    window.scrollTo(0,0);return load()
  }
  switch(cmd) {
    case 'local': space='local';clearFilters();return load()
    case 'reload': await load();return notify('已重新加载本地数据')
    case 'sort': sort=d.value;index=1;break
    case 'browse': page='board';clearFilters();account=d.account;break
    case 'topic': tag=tag===d.tag?'':d.tag;index=1;break
    case 'idea': idea++;break
    case 'reset': clearFilters();break
    case 'prev': case 'next':
      index+=cmd==='prev'?-1:1
      window.scrollTo(0,0);break
    case 'detail': return detail(byId(d.id))
    case 'save': {
      const v=byId(d.id)
      if(v.saved&&v.note) return openForm('unsave',d.id)
      return save(d.id,!v.saved)
    }
    case 'notes': return exportNotes()
    case 'stop':
      await api('schedule',{minutes:0});await load();return notify('已关闭定时同步')
    case 'pause': case 'enable':
      await api('tracker',{sec:d.sec,action:cmd});await load()
      return notify((cmd==='pause'?'已暂停追踪':'已恢复追踪')+'，定时同步已关闭')
    case 'sync': case 'schedule':
      if(state.sync.running) return notify('正在同步，请稍后刷新。')
      if(!active()) return notify('请先添加或启用追踪账号。')
      if(!state.sync.configured) return openForm('token')
      return openForm(cmd)
    default: return openForm(cmd,d.sec)
  }
  render()
}
async function submit(cmd,data) {
  let message=''
  const field=k=>data.get(k)
  switch(cmd) {
    case 'filter':
      account=field('account');tag=field('tag');minimum=Number(field('minimum'));index=1;render();return
    case 'detail': return save(field('id'),true,field('note').trim())
    case 'unsave': return save(field('id'),false)
    case 'import': {
      const file=field('file')
      if(file.size>6*1024*1024) throw new Error('文件过大，请拆分成 6 MB 以内的文件。')
      const result=await api('import',{csv:await file.text()})
      message=`${result.videos} 条视频，新增或更新 ${result.changed} 条采样`
      space='local';page='board';sort='delta';clearFilters();break
    }
    case 'add':
      await api('track',{profile:field('profile'),label:field('label')})
      space='local';page='accounts';clearFilters()
      message='已添加账号，定时同步保持关闭';break
    case 'token':
      await api('token',{token:field('token')});message='密钥已载入本地服务，尚未发起请求';break
    case 'remove':
      await api('tracker',{action:'remove',sec:field('sec')});message='已移除账号，定时同步已关闭';break
    case 'sync': {
      const r=await api('sync',{confirmed:true,count:active()})
      message=`成功 ${r.successful} 个账号，采集 ${r.posts} 条作品${r.failed?'，失败 '+r.failed+' 个，请查看列表':''}`
      break
    }
    case 'schedule':
      await api('schedule',{confirmed:true,count:active(),minutes:Number(field('minutes'))})
      message='已开启定时同步';break
  }
  await load()
  if(message) notify(message)
}
document.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-act]')
  if(!btn) return
  e.preventDefault()
  if(busy) return
  try { await click(btn.dataset) }
  catch(err) { notify(errorText(err)) }
})
dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()})
dialog.addEventListener('submit',async e=>{
  e.preventDefault()
  if(busy) return
  busy=true
  const button=e.target.querySelector('[type=submit]'),original=button.textContent
  button.disabled=true
  button.textContent='处理中…'
  try {
    await submit(e.target.dataset.form,new FormData(e.target))
    dialog.close()
  } catch(err) {
    const error=dialog.querySelector('.error')
    error.hidden=false;error.textContent=errorText(err)
  } finally {
    busy=false;button.disabled=false;button.textContent=original
  }
})
document.addEventListener('input',e=>{
  if(e.target.id!=='search') return
  query=e.target.value;index=1
  $('#rows').innerHTML=tableBody()
  if(page==='board') $('aside').outerHTML=sidebar()
})
document.addEventListener('change',async e=>{
  if(e.target.id==='minutes') return $('#estimate').textContent=estimate(+e.target.value)
  if(e.target.id==='space') {space=e.target.value;clearFilters()}
  else if(e.target.id==='period') {hours=+e.target.value;index=1}
  else return
  try { await load() } catch(err) { notify(errorText(err)) }
})
setInterval(()=>{
  if(!demo()&&!document.hidden&&!dialog.open&&document.activeElement?.tagName!=='INPUT'&&
     (state?.sync.running||state?.sync.minutes||(state?.sync.next&&state.sync.next<Date.now()))) load().catch(()=>{})
},30000)
load().catch(err=>{main.innerHTML=empty('无法打开选题雷达',esc(errorText(err)),'<a class="btn" href="/">重试</a>')})
