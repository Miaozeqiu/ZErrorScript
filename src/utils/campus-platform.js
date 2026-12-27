// 标签接口不可用或尚未返回时，已支持的学习网站仍按来源筛选。
const sites = [
  { domain: 'chaoxing.com', name: '学习通', aliases: ['超星学习通', '超星'] },
  { domain: 'icourse163.org', name: '中国大学 MOOC', aliases: ['Mooc', '中国大学慕课'] },
  { domain: 'zyk.icve.com.cn', name: '智慧职教' },
]

function domainList(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return [] }
  }
  return Array.isArray(value) ? value : []
}

const normalize = name => String(name || '').replace(/\s/g, '').toLowerCase()
const tagId = tag => Number(tag?.id ?? tag?.ID)

export function campusPlatform(host, tags = []) {
  const matches = domain => {
    const suffix = String(domain || '').trim().toLowerCase()
    return suffix && (host === suffix || host.endsWith('.' + suffix))
  }
  const site = sites.find(item => matches(item.domain))
  const selected = tags.filter(tag => domainList(tag?.domains ?? tag?.Domains).some(matches))
  if (!site && !selected.length) return null

  const ids = new Set(selected.map(tagId).filter(id => id > 0))
  const labels = selected.map(tag => tag.name || tag.Name).filter(Boolean)
  const names = new Set([...labels, site?.name, ...(site?.aliases || [])].filter(Boolean).map(normalize))
  return {
    name: site?.name || labels.join('/') || '当前平台',
    tagId: ids.size === 1 ? [...ids][0] : null,
    accepts(folder) {
      const tag = folder.tag ?? folder.Tag
      const id = Number(folder.TagID ?? folder.tag_id ?? tagId(tag))
      if (ids.size && id > 0) return ids.has(id)
      const domains = domainList(tag?.domains ?? tag?.Domains)
      if (domains.length) return domains.some(matches)
      return names.has(normalize(folder.tag_name || tag?.name || tag?.Name))
    },
  }
}
