import { App } from '@capacitor/app'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { Network } from '@capacitor/network'

export type Update = { versionCode: number; versionName: string; changelog: string }
type Entry = { key: string; part: string }
const native = registerPlugin<{
  get(input: Entry): Promise<{ value?: string }>
  set(input: Entry & { value: string }): Promise<void>
  remove(input: { key: string; keep?: string }): Promise<void>
  scan(): Promise<{ value?: string }>
  enableNotifications(): Promise<{ token: string }>
}>('Pica')
const updater = registerPlugin<{
  checkUpdate(): Promise<{ update?: Update }>
  installUpdate(input: { versionCode: number }): Promise<void>
}>('PicaUpdates')

export const platform = Capacitor.getPlatform()
if (platform !== 'android' && platform !== 'ios') throw new Error('请在 Pica 应用内打开')
export const appInfo = () => App.getInfo()
export const scan = async () => (await native.scan()).value ?? null
export const minimize = () => App.minimizeApp()
export const enableNotifications = async () => (await native.enableNotifications()).token

function cleanup(subscription: Promise<PluginListenerHandle>) {
  return () => { void subscription.then(handle => handle.remove()) }
}

export function onActive(listener: (active: boolean) => void) {
  return cleanup(App.addListener('appStateChange', ({ isActive }) => listener(isActive)))
}

export function onNetwork(listener: (connected: boolean) => void) {
  let initial = true
  const stop = cleanup(Network.addListener('networkStatusChange', ({ connected }) => {
    initial = false
    listener(connected)
  }))
  void Network.getStatus().then(({ connected }) => { if (initial) listener(connected) })
  return () => { initial = false; stop() }
}

export function onBack(listener: () => void) {
  return platform === 'android' ? cleanup(App.addListener('backButton', listener)) : () => {}
}

export async function checkUpdate(): Promise<Update | null> {
  return platform === 'android' ? (await updater.checkUpdate()).update ?? null : null
}
export const startupUpdate = checkUpdate().catch(() => null)
export const installUpdate = (versionCode: number) => updater.installUpdate({ versionCode })

// 只允许一个读写操作跨越分块边界。最后原子替换索引，断电时旧版仍可读取。
let pending = Promise.resolve()
function serial<T>(operation: () => Promise<T>) {
  const result = pending.then(operation)
  pending = result.then(() => {}, () => {})
  return result
}

const limit = 512 * 1024
export const storage = {
  get: (key: string) => serial(async () => {
    const { value } = await native.get({ key, part: 'index' })
    if (value == null) return null
    if (value.startsWith('=')) return value.slice(1)
    const { group, count } = JSON.parse(value) as { group: string; count: number }
    const parts: string[] = []
    for (let i = 0; i < count; i++) {
      const chunk = await native.get({ key, part: `${group}.${i}` })
      if (chunk.value == null) throw new Error('本机图片不完整，请重新同步')
      parts.push(chunk.value)
    }
    return parts.join('')
  }),
  set: (key: string, value: string) => serial(async () => {
    if (value.length <= limit) {
      await native.set({ key, part: 'index', value: '=' + value })
      return native.remove({ key, keep: 'index' })
    }
    const group = crypto.randomUUID()
    let count = 0
    for (let offset = 0; offset < value.length;) {
      let end = Math.min(offset + limit, value.length)
      // 不拆开 UTF-16 代理对。
      if (end < value.length && (value.charCodeAt(end - 1) & 0xfc00) === 0xd800) end--
      await native.set({ key, part: `${group}.${count++}`, value: value.slice(offset, end) })
      offset = end
    }
    await native.set({ key, part: 'index', value: JSON.stringify({ group, count }) })
    await native.remove({ key, keep: group })
  }),
  remove: (key: string) => serial(() => native.remove({ key })),
}
