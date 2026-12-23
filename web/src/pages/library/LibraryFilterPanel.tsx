import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import dropdownStyles from '../../components/DropdownSelect.module.css'
import { levelLabel } from '../../components/LevelTag'
import { Modal } from '../../components/Modal'
import { SearchInput } from '../../components/SearchInput'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import tagChipStyles from '../../components/TagChip.module.css'
import type { QuestionLevel } from '../../data/types'
import type { TagGroup } from './libraryTagOrder'
import styles from './LibraryFilterPanel.module.css'

type TagTabKey = 'topic' | 'year' | 'type'
type ChipTone = 'blue' | 'amber' | 'orange' | 'red' | undefined

export interface FilterDifficultyOption {
  value: string
  label: string
  color?: string
  tone?: ChipTone
}

interface LibraryFilterPanelProps {
  header?: ReactNode
  bare?: boolean
  subjects: string[]
  subject: string
  onSubjectChange: (subject: string) => void
  showFavorites?: boolean
  favoritesOnly?: boolean
  onToggleFavorites?: () => void
  difficulties?: QuestionLevel[]
  difficultyOptions?: FilterDifficultyOption[]
  selectedDifficulties: string[]
  onToggleDifficulty: (level: string) => void
  topicGroups: TagGroup[]
  selectedTopics: string[]
  onToggleTopic: (topic: string) => void
  years: number[]
  selectedYears: number[]
  onToggleYear: (year: number) => void
  questionTypes?: string[]
  selectedTypes: string[]
  onToggleType: (type: string) => void
  onApplyTags: (next: { topics: string[]; years: number[]; types: string[] }) => void
  keyword: string
  onKeywordChange: (keyword: string) => void
  searchPlaceholder?: string
  hasFilter: boolean
  onReset: () => void
  resultCount: number
  resultActions?: ReactNode
}

const QUESTION_TYPES = ['选择题', '综合题']

const DIFFICULTY_COLORS: Record<string, string> = {
  简单: 'var(--mint)',
  中等: 'var(--mango)',
  较难: 'var(--err)',
  未标注: 'var(--ink-faint)',
}

function difficultyTone(level: string): ChipTone {
  if (level === '较难') return 'red'
  if (level === '中等') return 'amber'
  return undefined
}

function tabTone(tab: TagTabKey): ChipTone {
  return tab === 'topic' ? 'blue' : 'orange'
}

export function LibraryFilterPanel({
  header,
  bare = false,
  subjects,
  subject,
  onSubjectChange,
  showFavorites = true,
  favoritesOnly = false,
  onToggleFavorites,
  difficulties = [],
  difficultyOptions,
  selectedDifficulties,
  onToggleDifficulty,
  topicGroups,
  selectedTopics,
  onToggleTopic,
  years,
  selectedYears,
  onToggleYear,
  questionTypes = QUESTION_TYPES,
  selectedTypes,
  onToggleType,
  onApplyTags,
  keyword,
  onKeywordChange,
  searchPlaceholder = '搜索题号、题干或解析',
  hasFilter,
  onReset,
  resultCount,
  resultActions,
}: LibraryFilterPanelProps) {
  const [diffOpen, setDiffOpen] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [modalTab, setModalTab] = useState<TagTabKey>('topic')
  const [modalQuery, setModalQuery] = useState('')
  const [acOpen, setAcOpen] = useState(false)
  const [draftTopics, setDraftTopics] = useState<string[]>([])
  const [draftYears, setDraftYears] = useState<number[]>([])
  const [draftTypes, setDraftTypes] = useState<string[]>([])
  const comboRef = useRef<HTMLDivElement>(null)
  const acRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!diffOpen) return
    const handlePointer = (event: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(event.target as Node)) {
        setDiffOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDiffOpen(false)
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [diffOpen])

  useEffect(() => {
    if (!acOpen) return
    const handlePointer = (event: MouseEvent) => {
      if (acRef.current && !acRef.current.contains(event.target as Node)) {
        setAcOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointer)
    return () => document.removeEventListener('mousedown', handlePointer)
  }, [acOpen])

  const tabs = useMemo(() => {
    const list: { key: TagTabKey; label: string; values: string[]; groups?: TagGroup[]; selected: string[] }[] = []
    if (topicGroups.length > 0) {
      const values = [...new Set(topicGroups.flatMap((group) => group.values))]
      list.push({ key: 'topic', label: '知识点', values, groups: topicGroups, selected: draftTopics })
    }
    if (years.length > 0) {
      list.push({
        key: 'year',
        label: '年份',
        values: years.map(String),
        selected: draftYears.map(String),
      })
    }
    list.push({ key: 'type', label: '题型', values: questionTypes, selected: draftTypes })
    return list
  }, [topicGroups, draftTopics, years, draftYears, questionTypes, draftTypes])

  useEffect(() => {
    if (!tabs.some((tab) => tab.key === modalTab) && tabs[0]) {
      setModalTab(tabs[0].key)
    }
  }, [tabs, modalTab])

  const activeTab = tabs.find((tab) => tab.key === modalTab) ?? tabs[0]
  const draftTagCount = draftTopics.length + draftYears.length + draftTypes.length

  function toggleDraftTag(tab: TagTabKey, val: string) {
    if (tab === 'topic') {
      setDraftTopics((items) => (items.includes(val) ? items.filter((item) => item !== val) : [...items, val]))
    } else if (tab === 'year') {
      const num = Number(val)
      setDraftYears((items) => (items.includes(num) ? items.filter((item) => item !== num) : [...items, num]))
    } else {
      setDraftTypes((items) => (items.includes(val) ? items.filter((item) => item !== val) : [...items, val]))
    }
  }

  const acMatches = useMemo(() => {
    const q = modalQuery.trim().toLowerCase()
    if (!q) return []
    return tabs.flatMap((tab) =>
      tab.values
        .filter((val) => {
          const display = tab.key === 'year' ? `${val} 年` : val
          return display.toLowerCase().includes(q)
        })
        .map((val) => ({
          tab: tab.key,
          tabLabel: tab.label,
          val,
          display: tab.key === 'year' ? `${val} 年` : val,
          active: tab.selected.includes(val),
        })),
    ).slice(0, 20)
  }, [modalQuery, tabs])

  const resolvedDifficulties: FilterDifficultyOption[] = useMemo(
    () =>
      difficultyOptions ??
      difficulties.map((level) => ({
        value: level,
        label: levelLabel(level),
        color: DIFFICULTY_COLORS[level] ?? 'var(--ink)',
        tone: difficultyTone(level),
      })),
    [difficultyOptions, difficulties],
  )
  const difficultyMap = useMemo(
    () => new Map(resolvedDifficulties.map((item) => [item.value, item])),
    [resolvedDifficulties],
  )

  const selectedChips = [
    ...selectedDifficulties.map((level) => {
      const option = difficultyMap.get(level)
      return {
        key: `diff:${level}`,
        label: option?.label ?? levelLabel(level as QuestionLevel),
        tone: option?.tone ?? difficultyTone(level),
        onRemove: () => onToggleDifficulty(level),
      }
    }),
    ...selectedTopics.map((val) => ({
      key: `topic:${val}`,
      label: val,
      tone: tabTone('topic'),
      onRemove: () => onToggleTopic(val),
    })),
    ...selectedYears.map((val) => ({
      key: `year:${val}`,
      label: `${val} 年`,
      tone: tabTone('year'),
      onRemove: () => onToggleYear(val),
    })),
    ...selectedTypes.map((val) => ({
      key: `type:${val}`,
      label: val,
      tone: tabTone('type'),
      onRemove: () => onToggleType(val),
    })),
    ...(showFavorites && favoritesOnly && onToggleFavorites
      ? [{
          key: 'fav',
          label: '只看收藏',
          tone: 'amber' as ChipTone,
          onRemove: onToggleFavorites,
        }]
      : []),
  ]

  function openModal() {
    setDiffOpen(false)
    setDraftTopics(selectedTopics)
    setDraftYears(selectedYears)
    setDraftTypes(selectedTypes)
    setAcOpen(false)
    setModalOpen(true)
  }

  function closeModal() {
    setModalOpen(false)
    setModalQuery('')
    setAcOpen(false)
  }

  function confirmModal() {
    onApplyTags({ topics: draftTopics, years: draftYears, types: draftTypes })
    closeModal()
  }

  const rows = (
    <>
      {header && <div className={styles.cardHeader}>{header}</div>}
        <div className={styles.row}>
          <span className={styles.label}>科目</span>
          <div className={styles.block}>
            <SegmentedSlider variant="gray" className={styles.subjectSlider} role="radiogroup" aria-label="科目">
              {subjects.map((item) => {
                const on = item === subject
                return (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-pressed={on}
                    aria-checked={on}
                    onClick={() => onSubjectChange(item)}
                  >
                    {item}
                  </button>
                )
              })}
            </SegmentedSlider>
            {showFavorites && onToggleFavorites && (
              <button
                type="button"
                className={`${styles.favBtn}${favoritesOnly ? ` ${styles.favBtnOn}` : ''}`}
                aria-pressed={favoritesOnly}
                onClick={onToggleFavorites}
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill={favoritesOnly ? 'currentColor' : 'none'}
                  stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 17.3 6.2 21l1.6-6.6L2.5 9.6l6.8-.6L12 2.7l2.7 6.3 6.8.6-5.3 4.8L17.8 21z" />
                </svg>
                只看收藏
              </button>
            )}
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.label}>条件</span>
          <div className={styles.block}>
            <div className={styles.popAnchor} ref={comboRef}>
              <button
                type="button"
                className={`${dropdownStyles.comboBtn} ${styles.comboBtn}`}
                aria-expanded={diffOpen}
                aria-label="题目难度范围"
                onClick={() => setDiffOpen((open) => !open)}
              >
                {selectedDifficulties.length > 0 ? (
                  <span>{selectedDifficulties.map((d) => difficultyMap.get(d)?.label ?? levelLabel(d as QuestionLevel)).join(' ~ ')}</span>
                ) : (
                  <span className={dropdownStyles.comboPlaceholder}>题目难度范围</span>
                )}
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor"
                  strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {diffOpen && (
                <div className={`${dropdownStyles.comboMenu} ${styles.comboMenu}`} role="listbox" aria-label="选择题目难度">
                  {resolvedDifficulties.map((opt) => {
                    const selected = selectedDifficulties.includes(opt.value)
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={dropdownStyles.comboOpt}
                        style={{ color: opt.color ?? 'var(--ink)' }}
                        onClick={() => onToggleDifficulty(opt.value)}
                      >
                        <span>{opt.label}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              className={styles.tagBtn}
              onClick={openModal}
            >
              {years.length > 0 ? '知识点/年份/题型' : '知识点/题型'}
            </button>

            <span className={styles.inlineLabel}>关键词</span>
            <div className={styles.searchWrap}>
              <SearchInput
                className={styles.searchInput}
                type="search"
                placeholder={searchPlaceholder}
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value)}
                aria-label="搜索题目"
                onClear={() => onKeywordChange('')}
              />
            </div>
          </div>
        </div>

        <div className={styles.row}>
          <span className={styles.label}>已选</span>
          <div className={styles.block}>
            {selectedChips.length > 0 ? (
              selectedChips.map((chip) => (
                <span key={chip.key} className={`${tagChipStyles.chip} ${styles.removableChip}`} data-tone={chip.tone}>
                  {chip.label}
                  <button
                    type="button"
                    className={styles.chipClose}
                    aria-label={`移除 ${chip.label}`}
                    onClick={chip.onRemove}
                  >
                    ×
                  </button>
                </span>
              ))
            ) : (
              <span className={styles.emptyHint}>
                暂无已选择的标签，可在上方进行选择
              </span>
            )}
          </div>
        </div>

        <div className={`${styles.resultRow}${resultActions ? ` ${styles.resultRowWithActions}` : ''}`}>
          <div className={styles.count}>
            共计 <b>{resultCount}</b> 条结果
          </div>
          {(hasFilter || resultActions) && (
            <div className={styles.resultActions}>
              {hasFilter && (
                <button type="button" className={styles.clearLink} onClick={onReset}>
                  清除筛选
                </button>
              )}
              {resultActions}
            </div>
          )}
      </div>
    </>
  )

  return (
    <>
      {bare ? rows : <div className={styles.card}>{rows}</div>}

      <Modal
        open={modalOpen}
        title="选择标签"
        className={styles.tagModal}
        onClose={closeModal}
        footer={<button type="button" className="bh-btn bh-btn-grape" onClick={confirmModal}>确认</button>}
      >
        <div className={styles.modalBar}>
          <div className={styles.modalTabs} role="tablist" aria-label="标签分类">
            {tabs.map((tab) => {
              const on = activeTab?.key === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={`${styles.modalTab}${on ? ` ${styles.modalTabOn}` : ''}`}
                  onClick={() => setModalTab(tab.key)}
                >
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>
          <div className={styles.modalAc} ref={acRef}>
            <SearchInput
              className={styles.modalAcSearch}
              type="search"
              placeholder="搜索全部标签"
              value={modalQuery}
              onFocus={() => setAcOpen(true)}
              onClick={() => setAcOpen(true)}
              onChange={(event) => {
                setModalQuery(event.target.value)
                setAcOpen(true)
              }}
              onClear={() => setModalQuery('')}
              aria-label="搜索全部标签"
            />
            {acOpen && acMatches.length > 0 && (
              <div className={styles.acList}>
                {acMatches.map((match) => (
                  <button
                    key={`${match.tab}:${match.val}`}
                    type="button"
                    className={`${styles.acOpt}${match.active ? ` ${styles.acOptOn}` : ''}`}
                    onClick={() => toggleDraftTag(match.tab, match.val)}
                  >
                    <span>{match.display}</span>
                    <span>{match.tabLabel}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={styles.modalBody}>
          <div>
            <div className={styles.modalSectionTitle}>已选标签（{draftTagCount}）</div>
            <div className={`bh-chips ${styles.selectedWall}`}>
              {draftTagCount > 0 ? (
                tabs.flatMap((tab) =>
                  tab.selected.map((val) => (
                    <span
                      key={`${tab.key}:${val}`}
                      className={`${tagChipStyles.chip} ${styles.removableChip}`}
                      data-tone={tabTone(tab.key)}
                    >
                      {tab.key === 'year' ? `${val} 年` : val}
                      <button
                        type="button"
                        className={styles.chipClose}
                        aria-label={`移除 ${val}`}
                        onClick={() => toggleDraftTag(tab.key, val)}
                      >
                        ×
                      </button>
                    </span>
                  )),
                )
              ) : (
                <span className={styles.emptyHint}>暂未选择标签，点击下方标签即可加入</span>
              )}
            </div>
          </div>

          <hr className={styles.modalDivider} />

          {activeTab && (
            activeTab.groups ? (
              <div className={styles.groupList}>
                {activeTab.groups.map((group) => (
                  <div key={group.subject} className={styles.groupSection}>
                    <div className={styles.groupHead}>
                      <h3 className="bh-lib-head-title">{group.subject}</h3>
                      <span className="bh-lib-head-count">{group.values.length} 项</span>
                    </div>
                    <div className="bh-chips">
                      {group.values.map((val) => {
                        const selected = activeTab.selected.includes(val)
                        return (
                          <button
                            key={`${group.subject}:${val}`}
                            type="button"
                            className={`bh-chip${selected ? ' is-on' : ''}`}
                            aria-pressed={selected}
                            onClick={() => toggleDraftTag(activeTab.key, val)}
                          >
                            {val}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div>
                <div className={styles.groupHead}>
                  <h3 className="bh-lib-head-title">{activeTab.label}</h3>
                  <span className="bh-lib-head-count">{activeTab.values.length} 项</span>
                </div>
                <div className="bh-chips">
                  {activeTab.values.map((val) => {
                    const selected = activeTab.selected.includes(val)
                    return (
                      <button
                        key={val}
                        type="button"
                        className={`bh-chip${selected ? ' is-on' : ''}`}
                        aria-pressed={selected}
                        onClick={() => toggleDraftTag(activeTab.key, val)}
                      >
                        {activeTab.key === 'year' ? `${val} 年` : val}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          )}
        </div>
      </Modal>
    </>
  )
}
