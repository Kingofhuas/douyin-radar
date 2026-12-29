// 虚构的摄影赛道样本。一次启动期间固定快照，刷新页面不会伪造增长。
const creators = ['阿梨的镜头','旷野旅行记','一帧阿森','南窗日记','小屿拍照啦','柯柯的相机','周末去远方','小齐爱生活']
const examples = [
  ['海边拍照别再比耶了！这 5 个动作太出片了',0, '人像摄影 手机摄影', 186520,56320,1750],
  ['原来国内也有这样的地方，像走进了电影里',1,'旅行摄影 风光摄影',142680,38950,2660],
  ['手机夜景这样拍，路边小店也有电影感',2,'手机摄影 拍照技巧', 97350,27160,1138],
  ['花了 300 块，把出租屋改成我的摄影棚',3,'日常随拍 居家改造',125870,22380,3178],
  ['雨天才是氛围感的神，一把红伞就够了',4,'人像摄影 拍照技巧', 89300,17560,1972],
  ['买相机前，先搞懂这 3 个参数',5,'摄影入门 拍照技巧',68410,13590,952],
  ['下班路上，等到了整座城市的橘子海',6,'风光摄影 日常随拍', 72390,9800,2891],
  ['一个人拍咖啡店 Vlog，机位都在这里了',7,'手机摄影 日常随拍', 58170,8310,827],
  ['周末逃离城市，去森林找一场薄雾',1,'旅行摄影 风光摄影', 49080,7320,3380],
  ['不会摆姿势？教你拍出自然的街头人像',4,'人像摄影 拍照技巧',32070,6910,1129],
  ['第一次拍星空，参数直接分享给你',5,'摄影入门 风光摄影',43520,5220,4393],
  ['用手机拍花，试试这个低角度',0,'手机摄影 拍照技巧',38950,3880,630],
  ['我家橘猫把阳光当成了被子',3,'日常随拍 宠物摄影',32660,3080,3780],
  ['早起一小时，拍下城市醒来的瞬间',2,'日常随拍 街头摄影',34300,2890,1629],
  ['坐飞机选哪边，才能拍到日落？',6,'旅行摄影 拍照技巧',29860,1590,4760],
  ['早餐也有仪式感，从摆盘到拍照全过程',7,'手机摄影 美食摄影', 9340,610,402]
]
const HOUR = 3600000
export function makeDemo(now) {
  const end = Math.floor(now/60000)*60000
  const videos = examples.map(([title,a,tags,likes,delta,age],cover) => {
    const published = end-age*60000
    const start = Math.max(published+120000, end-24*HOUR)
    const n = Math.ceil((end-start)/(HOUR/2))
    // 不同发布时间与两个传播波峰，便于比较增量、速度及累计点赞。
    const weights = Array.from({length:n},(_,i)=>{
      const t=i/n, peak = (x,w)=> Math.exp(-(((t-x)/w)**2))
      return 0.08 + peak(0.24 + 0.09*(cover%4),0.13) * (cover%3+1)
        + 3.7 * peak(0.84-0.06*(cover%5),0.10) + 0.45*Math.sin((i+cover)*0.7)**2
    })
    const total = weights.reduce((a,b)=>a+b,0)
    let sum = 0
    const series = [[start,likes-delta]]
    for (const [i,w] of weights.entries()) {
      sum+=w
      series.push([Math.round(start+(end-start)*(i+1)/n),likes-delta+Math.round(delta*sum/total)])
    }
    if (published<start-600000) series.unshift([published+60000,Math.round((likes-delta)*0.04)])
    return {id:'demo-'+cover, title:title+' #'+tags.split(' ').join(' #'), account:creators[a],
      published,likes, observed:end, cover, url:'', series}
  })
  return { videos, last:end }
}
