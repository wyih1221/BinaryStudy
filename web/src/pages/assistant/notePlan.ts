import { useAuth } from '../../stores/auth'
import { format, isMatch } from 'date-fns'
import { diaryApi, photoUrl, type DiaryEntryDto, type DiaryInput } from '../../api/diary'
import { clearDraft, preparePhoto, readDrafts, writeDraft, type Draft, type Paper, type Photo, type PhotoStyle } from '../diary/diaryStore'
import { ensurePhotos, photoSrc } from '../diary/photoDb'

export interface NotePlan {
  attached?: Draft
  scope: 'active' | 'deleted' | 'draft'
  action: 'list' | 'create' | 'edit' | 'delete' | 'restore' | 'purge' | 'publish'
  ids: number[]
  query: string
  match_date?: string
  title?: string
  body?: string
  append?: string
  date?: string
  time?: string
  paper?: Paper | `#${string}`
  mood?: string
  tags?: string[]
  add_tags?: string[]
  remove_tags?: string[]
  photo?: 'add' | 'remove' | 'replace' | 'style' | 'flip_horizontal' | 'flip_vertical' | 'crop'
  photo_index?: number
  after_text?: string
  width?: number
  ratio?: number
  shape?: PhotoStyle['shape']
  radius?: number
  borderWidth?: number
  borderColor?: string
  crop?: number[]
}

export type Target = Draft | DiaryEntryDto

export function draftContext(text: string, previous: string | undefined) {
  const followUp = previous?.includes('草稿') && /^(?:请|帮我|把|那|再|直接)*(?:清空|清除|删除|删掉|全删|全部删|第.{1,3}篇|它们|这篇|那篇)(?:它们|这些|全部|所有|掉|吧|了|的内容|写了什么|是什么|[？?。！!])*$/.test(text)
  if (!followUp && (!text.includes('草稿') || /(?:新建|创建|保存为|存为|写一篇|存个|存成|不要读取|不要查看).*草稿/.test(text))) return undefined
  const drafts = readDrafts()
  const items = []
  let remaining = 180000
  for (const draft of drafts) {
    const { title, body, date, tags, mood, time } = draft
    const excerpt = body.slice(0, 24000)
    const item = { title, date, tags, mood, time, body: excerpt, truncated: excerpt.length < body.length, photos: draft.photos?.length }
    const size = new TextEncoder().encode(JSON.stringify(item)).length
    if (size > remaining) break
    remaining -= size
    items.push(item)
  }
  return JSON.stringify({ source: 'local-drafts', count: drafts.length, items })
}

export async function targets(plan: NotePlan): Promise<Target[]> {
  if (plan.action === 'create') {
    return [{ ownerId: useAuth.getState().user?.id, id: crypto.randomUUID(), at: null, title: '', body: '', date: format(new Date(), 'yyyy-MM-dd'),
      paper: 'cream', photos: [], mood: '', tags: [], savedAt: Date.now() }]
  }
  if (plan.attached) return [plan.attached]
  const list = plan.scope === 'draft' ? readDrafts() : plan.ids.length
    ? await Promise.all([...new Set(plan.ids)].map(id => diaryApi.detail(id)))
    : (await diaryApi.list(plan.scope)).items
  const query = plan.query.trim().toLowerCase()
  return list.filter(item => {
    if ('deletedAt' in item && Boolean(item.deletedAt) !== (plan.scope === 'deleted')) return false
    if (plan.match_date && item.date !== plan.match_date) return false
    return !query || [item.title, item.body, ...item.tags].some(value => value.toLowerCase().includes(query))
  })
}

export function applyFields(item: Target, plan: NotePlan): DiaryInput {
  const tags = [...new Set([...(plan.tags ?? item.tags), ...(plan.add_tags ?? [])])]
    .filter(tag => !plan.remove_tags?.includes(tag))
  const date = plan.date ?? item.date
  if (!isMatch(date, 'yyyy-MM-dd')) throw new Error('日期无效')
  if (tags.length > 20 || tags.some(tag => !tag.trim() || [...tag].length > 30)) throw new Error('标签数量或长度超限')
  const body = plan.body ?? item.body
  return {
    title: plan.title ?? item.title,
    body: plan.append ? [body, plan.append].filter(Boolean).join('\n\n') : body,
    date, time: plan.time ?? item.time, mood: plan.mood ?? item.mood, tags,
    paper: (plan.paper && !plan.paper.startsWith('#') ? plan.paper : item.paper) as Paper,
    paperColor: plan.paper ? (plan.paper.startsWith('#') ? plan.paper : '') : (item.paperColor ?? ''),
    photos: item.photos.map(photo => ({ ...photo })),
  }
}

async function transform(photo: Photo, plan: NotePlan) {
  const image = new Image()
  const src = photoSrc(photo)
  if (!src) throw new Error('原图不可用')
  image.src = src
  await image.decode()
  const [x, y, w, h] = plan.photo === 'crop' ? (plan.crop ?? []) : [0, 0, 100, 100]
  if (![x,y,w,h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x+w > 100 || y+h > 100) {
    throw new Error('请指定裁剪区域的左、上、宽、高百分比')
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * w / 100))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * h / 100))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法处理图片')
  if (plan.photo === 'flip_horizontal') { ctx.translate(canvas.width, 0); ctx.scale(-1, 1) }
  if (plan.photo === 'flip_vertical') { ctx.translate(0, canvas.height); ctx.scale(1, -1) }
  ctx.drawImage(image, -image.naturalWidth * x / 100, -image.naturalHeight * y / 100)
  return canvas.toDataURL('image/webp', 0.9)
}

async function upload(photo: Photo): Promise<Photo> {
  if (!photo.src?.startsWith('data:image/')) throw new Error('无法读取图片')
  const result = await diaryApi.uploadPhoto(await (await fetch(photo.src)).blob())
  const { src, ...rest } = photo
  return { ...rest, id: result.id, url: result.url }
}

function styled(photo: Photo, plan: NotePlan): Photo {
  const style = { ...photo.style }
  if (plan.shape) style.shape = plan.shape
  if (plan.radius !== undefined) style.radius = plan.radius
  if (plan.borderWidth !== undefined) style.borderWidth = plan.borderWidth
  if (plan.borderColor) style.borderColor = plan.borderColor
  return { ...photo, width: plan.width ?? photo.width, ratio: plan.ratio ?? photo.ratio, style }
}

async function updatePhotos(input: DiaryInput, item: Target, plan: NotePlan, files: File[], index: number) {
  if (!plan.photo && plan.action !== 'publish') return
  const photos: Photo[] = item.photos.map(p => 'savedAt' in item ? { ...p } : { ...p, url: photoUrl(p.id) })
  await ensurePhotos(photos)
  if (plan.photo === 'add') {
    if (!files.length || photos.length + files.length > 50) throw new Error('请选择图片，每篇最多 50 张')
    const anchor = plan.after_text
    const pos = anchor ? input.body.indexOf(anchor) : input.body.length
    if (anchor && (pos < 0 || input.body.indexOf(anchor, pos + 1) >= 0)) throw new Error('请指定唯一的插入位置')
    let offset = anchor ? pos + anchor.length : pos
    for (const file of files) {
      const photo = styled(await upload({ ...await preparePhoto(file), inline: true }), plan)
      photos.push(photo)
      const token = '\n\n![图片](photo:' + photo.id + ')\n\n'
      input.body = input.body.slice(0, offset) + token + input.body.slice(offset)
      offset += token.length
    }
  } else if (plan.photo) {
    const photo = photos[index]
    if (!photo) throw new Error('请选择要操作的图片')
    if (plan.photo === 'remove') {
      photos.splice(index, 1)
      input.body = input.body.replace(/!\[[^\]\n]*\]\(photo:([\w-]+)\)/g, (token, id) => id === photo.id ? '' : token)
    } else if (plan.photo === 'style') {
      photos[index] = styled(photo, plan)
    } else {
      const next = plan.photo === 'replace' ? await preparePhoto(files[0]) : { ...photo, src: await transform(photo, plan) }
      const saved = await upload({ ...photo, ...next, ratio: undefined })
      photos[index] = styled(saved, plan)
      input.body = input.body.replaceAll('(photo:' + photo.id + ')', '(photo:' + saved.id + ')')
    }
  }
  if (plan.action === 'publish') {
    for (const [i, photo] of photos.entries()) {
      if (photo.url) continue
      const saved = await upload({ ...photo, src: photoSrc(photo) })
      input.body = input.body.replaceAll('(photo:' + photo.id + ')', '(photo:' + saved.id + ')')
      photos[i] = saved
    }
  }
  input.photos = plan.scope === 'draft' && plan.action !== 'publish' ? photos
    : photos.map(({ id, name, width, ratio, inline, style }) => ({ id, name, width, ratio, inline, style }))
}

export async function executePlan(item: Target, plan: NotePlan, files: File[], index: number) {
  const draft = 'savedAt' in item
  const owner = useAuth.getState().user?.id
  const checkDraft = () => {
    if (owner === undefined || owner !== useAuth.getState().user?.id || (draft && plan.action !== 'create' && item.ownerId !== owner)) throw new Error('登录状态已变化')
    if (draft && plan.action !== 'create' && !readDrafts().some(d => d.id === item.id && d.savedAt === item.savedAt)) {
      throw new Error('草稿已变更，请重新发起')
    }
  }
  checkDraft()
  if (!draft) {
    const latest = await diaryApi.detail(item.id)
    if (latest.updatedAt !== item.updatedAt || latest.deletedAt !== item.deletedAt) throw new Error('笔记已变更，请重新发起')
    if (plan.action === 'delete') { await diaryApi.remove(item.id); return }
    if (plan.action === 'restore') { await diaryApi.restore(item.id); return '/notes/' + item.id }
    if (plan.action === 'purge') { await diaryApi.purge(item.id); return }
  } else if (plan.action === 'delete') {
    if (!clearDraft(item.id)) throw new Error('草稿删除失败')
    return
  }
  const input = applyFields(item, plan)
  if (!input.title.trim() && !input.body.trim() && !input.photos.length && plan.photo !== 'add') throw new Error('请提供标题或正文')
  if (plan.photo === 'replace' && !files.length) throw new Error('请选择替换图片')
  await updatePhotos(input, item, plan, files, index)
  checkDraft()
  if (plan.scope === 'draft' && draft && plan.action !== 'publish') {
    if (!writeDraft({ ...item, ...input, savedAt: Date.now() }, plan.action === 'create' ? undefined : { expectedSavedAt: item.savedAt })) throw new Error('本机草稿保存失败')
    return '/notes/drafts/' + encodeURIComponent(item.id)
  }
  const id = draft ? item.at : item.id
  const saved = id === null ? await diaryApi.create(input) : await diaryApi.update(id, input)
  if (draft && plan.action === 'publish' && readDrafts().some(d => d.id === item.id && d.savedAt === item.savedAt)) {
    if (!clearDraft(item.id)) throw new Error('笔记已发布，但本机草稿未清除，请勿重复发布')
  }
  return '/notes/' + saved.id
}
