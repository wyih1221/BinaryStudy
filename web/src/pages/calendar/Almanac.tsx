import { SegmentedSlider } from '../../components/SegmentedSlider'
import { format } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { Solar } from 'lunar-typescript'
import type { CSSProperties } from 'react'
import { Modal } from '../../components/Modal'
import styles from './CalendarPage.module.css'

export type AlmanacTab = 'almanac' | 'day'

export interface DayAgendaItem {
  id: string
  kind: 'course' | 'diary'
  title: string
  date: string
  clock?: string
  at?: number
  accent?: string
  bg?: string
  paperStyle?: CSSProperties
}

interface AlmanacProps {
  date: Date
  tab: AlmanacTab
  onTab: (tab: AlmanacTab) => void
  agenda: DayAgendaItem[]
  onOpenItem: (item: DayAgendaItem) => void
  onClose: () => void
}

export function Almanac({ date, tab, onTab, agenda, onOpenItem, onClose }: AlmanacProps) {
  const lunar = Solar.fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate()).getLunar()
  const facts = [
    ['纳音五行', lunar.getDayNaYin()],
    ['值神', lunar.getDayTianShen()],
    ['冲煞', lunar.getDayShengXiao() + '日冲' + lunar.getDayChongShengXiao() + ' · 煞' + lunar.getDaySha()],
    ['胎神', lunar.getDayPositionTai()],
  ]
  const details = [
    ['吉神宜趋', lunar.getDayJiShen().join('、')],
    ['凶神宜忌', lunar.getDayXiongSha().join('、')],
    ['诸神方位', '喜神' + lunar.getDayPositionXiDesc() + ' · 财神' + lunar.getDayPositionCaiDesc() + ' · 福神' + lunar.getDayPositionFuDesc()],
    ['建除十二神', lunar.getZhiXing() + '日'],
    ['彭祖百忌', lunar.getPengZuGan() + ' · ' + lunar.getPengZuZhi()],
    ['二十八星宿', lunar.getXiu() + lunar.getZheng() + lunar.getAnimal()],
  ]
  return (
    <Modal
      open
      wide
      onClose={onClose}
      head={(
        <SegmentedSlider variant="indigo" className={styles.switch} role="tablist" aria-label="切换黄历与当日安排">
          <button type="button" role="tab" aria-selected={tab === 'almanac'} onClick={() => onTab('almanac')}>黄历</button>
          <button type="button" role="tab" aria-selected={tab === 'day'} onClick={() => onTab('day')}>详情</button>
        </SegmentedSlider>
      )}
    >
      {/* 黄历始终留在文档里：详情卡片跟它同宽同高，靠它占位 */}
      <div className={styles.almStack}>
        <div className={styles.almanac} data-hidden={tab === 'day' || undefined} aria-hidden={tab === 'day' || undefined}>
          <div className={styles.almanacTop}>
            <header className={styles.almanacDate}>
              <time dateTime={format(date, 'yyyy-MM-dd')}>{format(date, 'yyyy 年 M 月 d 日 · EEEE', { locale: zhCN })}</time>
              <h3>{lunar.getMonthInChinese()}月{lunar.getDayInChinese()}</h3>
              <p>{lunar.getYearInGanZhi()}年〔{lunar.getYearShengXiao()}〕{lunar.getMonthInGanZhi()}月 {lunar.getDayInGanZhi()}日</p>
            </header>
            <dl className={styles.almanacFacts}>
              {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          </div>
          <dl className={styles.almanacActivities}>
            <div><dt>宜</dt><dd>{lunar.getDayYi().join('、')}</dd></div>
            <div><dt>忌</dt><dd>{lunar.getDayJi().join('、')}</dd></div>
          </dl>
          <dl className={styles.almanacDetails}>
            {details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <section className={styles.almanacTimes}>
            <h4>时辰吉凶</h4>
            <div>{lunar.getTimes().slice(0, 12).map(hour => (
              <span key={hour.getGanZhi()}><b>{hour.getGanZhi()}</b><small data-luck={hour.getTianShenLuck()}>{hour.getTianShenLuck()}</small></span>
            ))}</div>
          </section>
        </div>
        <p className={styles.almanacNote} data-hidden={tab === 'day' || undefined} aria-hidden={tab === 'day' || undefined}>传统历法资料，仅作民俗参考。</p>

        {tab === 'day' && (
          <div className={`v3-card ${styles.almDay}`}>
            <header className={styles.almDayHead}>
              <time dateTime={format(date, 'yyyy-MM-dd')}>{format(date, 'yyyy 年 M 月 d 日 · EEEE', { locale: zhCN })}</time>
            </header>
            {agenda.length ? (
              <ul className={styles.almDayList}>
                {agenda.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={styles.almDayRow}
                      data-kind={item.kind}
                      style={item.kind === 'course' ? ({ '--row-accent': item.accent, '--row-bg': item.bg } as CSSProperties) : item.paperStyle}
                      onClick={() => onOpenItem(item)}
                      aria-label={item.kind === 'course' ? '课程 ' + (item.clock ?? '') + ' ' + item.title : '手账 ' + item.title}
                    >
                      {item.kind === 'course' ? (
                        <span className={styles.almDayClock}>{item.clock}</span>
                      ) : (
                        <svg className={styles.almDayPen} viewBox="0 0 12 12" aria-hidden="true">
                          <path d="M8.6 1.9a1.4 1.4 0 0 1 2 2L4.4 10.1 1.6 10.6l.5-2.8z" />
                        </svg>
                      )}
                      <span className={styles.almDayName}>{item.title}</span>
                      <span className={styles.almDayKind}>{item.kind === 'course' ? '课程' : '手账'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.almDayEmpty}>这天还没有安排，课程和手账会出现在这里。</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
