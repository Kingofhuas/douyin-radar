import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'

const run = promisify(execFile)

export async function openDashboard(address) {
  // 只向系统启动器传递本地服务生成的地址。
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(address)) throw new Error('工作台地址无效')
  if (process.platform === 'win32') {
    await run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'start', '""', address], {
      windowsHide: true, windowsVerbatimArguments: true, timeout: 10000
    })
  } else {
    await run(process.platform === 'darwin' ? 'open' : 'xdg-open', [address], {timeout: 10000})
  }
}

async function isRadar(address) {
  try {
    const response = await fetch(address, {
      method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(2000)
    })
    return response.ok && response.headers.get('x-douyin-radar') === '1'
  } catch {
    return false
  }
}

export async function launch(server, {port, openBrowser}) {
  const address = 'http://127.0.0.1:' + port
  let reused = false
  try {
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
  } catch (error) {
    server.close()
    if (error.code !== 'EADDRINUSE' || !openBrowser || !await isRadar(address)) throw error
    reused = true
  }
  if (openBrowser) await openBrowser(address)
  return {address, reused}
}
