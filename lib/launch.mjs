import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export async function openDashboard(address) {
  // 只向系统启动器传递本地服务生成的地址。
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(address)) throw new Error('工作台地址无效')
  if (process.platform === 'win32') {
    // 部分第三方浏览器的 HTTP 关联会卡住，优先直接启动 Edge。
    const folders = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    for (const folder of new Set(folders.filter(Boolean))) {
      const edge = join(folder, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      if (!existsSync(edge)) continue
      try {
        const browser = spawn(edge, [address], {detached: true, stdio: 'ignore'})
        await once(browser, 'spawn')
        browser.unref()
        return
      } catch {
        // 安装路径失效或程序无法启动时，继续尝试其他路径和系统默认浏览器。
      }
    }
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
