import { App } from '@capacitor/app'
import { Camera, MediaTypeSelection } from '@capacitor/camera'
import type { MediaResult, MediaResults } from '@capacitor/camera'
import { Capacitor } from '@capacitor/core'
import { shallowRef } from 'vue'
import type { ImageSlot } from './questionModel.ts'

export const onAndroid = Capacitor.getPlatform() === 'android'
export const maxImageBytes = 5 * 1024 * 1024
export const maxImageEdge = 3000
export const imageAccept = 'image/jpeg,image/png,image/webp'
const cameraKey = 'mistake-collection:camera-route'
export type CameraTarget = { route: string; slot: ImageSlot; owner: string }
export const restoredImage = shallowRef<{ target: CameraTarget; media: MediaResult }>()

if (onAndroid) {
  void App.addListener('appRestoredResult', (event) => {
    if (event.pluginId !== 'Camera') return
    const marker = localStorage.getItem(cameraKey)
    localStorage.removeItem(cameraKey)
    if (!marker || !event.success) return
    const media = event.methodName === 'takePhoto' ? event.data as MediaResult | undefined
      : event.methodName === 'chooseFromGallery' ? (event.data as MediaResults | undefined)?.results?.[0] : undefined
    if (media?.webPath) restoredImage.value = { target: JSON.parse(marker) as CameraTarget, media }
  })
}

export async function selectNativeImage(mode: 'camera' | 'gallery', target: CameraTarget) {
  localStorage.setItem(cameraKey, JSON.stringify(target))
  try {
    return mode === 'camera'
      ? await Camera.takePhoto({ quality: 95, correctOrientation: true })
      : (await Camera.chooseFromGallery({ mediaType: MediaTypeSelection.Photo, allowMultipleSelection: false })).results[0]
  } catch (error) {
    if (/cancel|no images picked/i.test(String(error))) return undefined
    throw error
  } finally {
    localStorage.removeItem(cameraKey)
  }
}

export async function mediaBlob(media: MediaResult) {
  if (!media.webPath) throw new Error('无法读取相机或相册中的图片。')
  const response = await fetch(media.webPath)
  if (!response.ok) throw new Error('无法读取相机或相册中的图片。')
  return response.blob()
}

export async function checkedImageUrl(blob: Blob) {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  const signature = String.fromCharCode(...bytes)
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const png = bytes[0] === 137 && signature.slice(1, 8) === 'PNG\r\n\x1a\n'
  const webp = signature.startsWith('RIFF') && signature.slice(8) === 'WEBP'
  if (!jpeg && !png && !webp) throw new Error('请选择 JPEG、PNG 或 WebP 图片。')
  if (blob.size > 28 * 1024 * 1024) throw new Error('原图超过 28 MiB，请先缩小图片。')

  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (image.naturalWidth * image.naturalHeight > 50_000_000) throw new Error('原图像素过多，请先缩小图片。')
    return { url, width: image.naturalWidth, height: image.naturalHeight }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error instanceof DOMException ? new Error('图片无法读取，请重新选择。') : error
  }
}
