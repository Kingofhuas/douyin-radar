// 单文件预览不读取 .env、数据库或其他用户文件。只能体验演示数据。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=name=>readFileSync(join(root,name),'utf8')
const uri=(file,type)=>'data:'+type+';base64,'+readFileSync(join(root,file)).toString('base64')
const moduleURL=file=>uri(file,'text/javascript')
const css=read('public/styles.css').replace('/covers.webp',uri('public/covers.webp','image/webp'))
const logo=uri('public/logo.svg','image/svg+xml')
const icons=read('public/icons.svg').replace('<svg ','<svg style="display:none" ')
const app=read('public/app.mjs').replaceAll('/logo.svg',logo).replaceAll('/icons.svg#','#')
  .replace("'./ideas.mjs'",()=>"'"+moduleURL('public/ideas.mjs')+"'")

// 内存中模拟演示空间的两个操作，刷新后重置。
const bootstrap=`
import {makeDemo} from '${moduleURL('lib/demo.mjs')}'
import {summarize} from '${moduleURL('lib/trends.mjs')}'
import {formatCsv} from '${moduleURL('lib/csv.mjs')}'
const sample=makeDemo(Date.now())
const selections=new Map()
const rows=sample.videos.flatMap(v=>v.series.map(([observed,likes])=>({...v,observed,likes})))
window.radarExport=URL.createObjectURL(new Blob([formatCsv(rows)],{type:'text/csv;charset=utf-8'}))
window.radarPreview=(path,body)=>{
  if(path==='save'){
    if(body.saved) selections.set(body.id,body.note)
    else selections.delete(body.id)
    return {ok:true}
  }
  if(!path.startsWith('board?')) throw new Error('请在完整版中使用此功能。')
  const hours=Number(new URLSearchParams(path.split('?')[1]).get('hours'))
  const result=summarize(sample,hours)
  for(const v of result.videos) {
    v.saved=selections.has(v.id)
    v.note=selections.get(v.id)||''
  }
  return {...result,space:'demo',hours,trackers:[],sync:{}}
}
`
const html=read('public/index.html')
  .replace('/logo.svg',logo)
  .replace('<link rel="stylesheet" href="/styles.css">',()=>'<style>'+css+'</style>')
  .replace('<body>',()=>'<body>'+icons)
  .replace('<script type="module" src="/app.mjs"></script>',()=>'<script type="module">'+bootstrap+'\n'+app+'</script>')
  .replace('</html>',()=>'<!-- Lucide Icons\n'+read('docs/LICENSE-lucide.txt').replaceAll('--','—')+'-->\n</html>')
const dir=join(root,'dist')
mkdirSync(dir,{recursive:true})
writeFileSync(join(dir,'index.html'),html)
console.log('已生成 dist/index.html（纯演示，不连接外部服务）')
