export const HOUR = 3600000
export const windows = [1, 6, 24, 168, 0]

// 下采样只影响画线，窗口首尾、差分、涨幅和汇总均使用全部快照。
function reduceSeries(series) {
  if (series.length <= 120) return series
  return Array.from({length:120},(_,i)=>series[Math.round(i*(series.length-1)/119)])
}

export function summarize({videos,last}, hours) {
  if (!windows.includes(hours)) throw new Error('不支持的统计时段')
  const from = hours ? last-hours*HOUR :
    videos.reduce((t,v)=>Math.min(t, v.series[0]?.[0]??t),last)
  const bins = Array(24).fill(0)
  let measured = 0
  const items = videos.map(({series,...video})=>{
    const points = series.filter(p=>p[0]>=from)
    const baseline = points.length>=2 ? points[0] : null
    const delta = baseline ? points.at(-1)[1]-baseline[1] : null
    const rate = baseline?.[1]>0 ? delta/baseline[1] : null
    if (baseline) measured++
    for (let i=1; i<points.length; i++) {
      // 按后一次观测归桶，不估算采集间隔内的数据。
      const bin = Math.max(0,Math.min(23,Math.ceil((points[i][0]-from)/(last-from)*24)-1))
      bins[bin] += points[i][1]-points[i-1][1]
    }
    return {...video, baseline, delta, rate, samples:points.length, series:reduceSeries(points)}
  })
  let sum = 0
  const timeline = measured ? [[from,0],...bins.map((d,i)=>[Math.round(from+(last-from)*(i+1)/24),sum+=d])] : []
  return {videos:items, last, from, measured, timeline}
}
